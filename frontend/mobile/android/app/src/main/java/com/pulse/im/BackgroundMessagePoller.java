package com.pulse.im;

import android.app.*;
import android.content.*;
import android.os.Build;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

/** REST fallback independent of WebView timers. Finds background invitations before any chat result exists. */
final class BackgroundMessagePoller {
    private static final AtomicBoolean messagePolling = new AtomicBoolean();
    private static final AtomicBoolean callPolling = new AtomicBoolean();
    private static final Object refreshLock = new Object();
    private static final int MESSAGE_INTERVAL_SECONDS = 2;
    private static volatile BackgroundMessagePoller servicePoller;
    private volatile boolean stopped;
    private ScheduledFuture<?> nextPoll;
    private ScheduledFuture<?> nextCallPoll;
    private long messageScheduleVersion, callScheduleVersion;
    private long lastMessageFailureLog;
    private final Context context;
    private final SharedPreferences prefs;
    interface CallPublisher { void post(JSONObject data) throws Exception; }
    private final CallPublisher callPublisher;
    // A slow call lookup must never hold unread-message delivery behind its timeout.
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private final ScheduledExecutorService callWorker = Executors.newSingleThreadScheduledExecutor();
    BackgroundMessagePoller(Context context) {
        this(context,context.getSharedPreferences("pulse_messaging",Context.MODE_PRIVATE),data->NativeCallNotifications.post(context,data,false));
    }
    BackgroundMessagePoller(Context context, SharedPreferences prefs, CallPublisher callPublisher) {
        this.context=context;this.prefs=prefs;this.callPublisher=callPublisher;
    }
    void start() { servicePoller=this;scheduleNext(0);scheduleCalls(0); }
    private synchronized void scheduleNext(int seconds) {
        if(stopped) return;
        if(nextPoll!=null) nextPoll.cancel(false);
        long version=++messageScheduleVersion;
        nextPoll=worker.schedule(()->{try { pollMessages(); } finally { finishMessages(version); }},seconds,TimeUnit.SECONDS);
    }
    private synchronized void finishMessages(long version) {
        // An immediate background wake queued during a request takes precedence over its normal retry.
        if(version==messageScheduleVersion)scheduleNext(MESSAGE_INTERVAL_SECONDS);
    }
    private synchronized void scheduleCalls(int seconds) {
        if(stopped) return;
        if(nextCallPoll!=null) nextCallPoll.cancel(false);
        long version=++callScheduleVersion;
        nextCallPoll=callWorker.schedule(()->{try { pollCalls(); } finally { finishCalls(version); }},seconds,TimeUnit.SECONDS);
    }
    private synchronized void finishCalls(long version) {
        if(version==callScheduleVersion)scheduleCalls(hasCallAlerts()?1:3);
    }
    static void wakeForMessages() {
        BackgroundMessagePoller current=servicePoller;
        if(current!=null) current.scheduleNext(0);
    }
    static void wakeForCalls() {
        BackgroundMessagePoller current=servicePoller;
        if(current!=null) current.scheduleCalls(1);
    }
    private boolean hasCallAlerts() {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager==null)return false;
        for(var active:manager.getActiveNotifications()) {
            if(Notification.CATEGORY_CALL.equals(active.getNotification().category))return true;
        }
        return false;
    }
    void once(Runnable finished) {
        worker.execute(() -> { try { poll(); } finally { finished.run(); } });
    }
    synchronized void stop() { stopped = true;if(servicePoller==this)servicePoller=null;worker.shutdownNow();callWorker.shutdownNow(); }
    private boolean shouldPoll() { return !stopped && !PulseKeepAliveService.isVisible(context); }
    private JSONObject request(String origin, String path, String token, boolean post) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(origin + path).openConnection();
        try {
            connection.setConnectTimeout(8000); connection.setReadTimeout(8000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            if (post) {
                connection.setRequestMethod("POST"); connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (var out = connection.getOutputStream()) { out.write("{}".getBytes(StandardCharsets.UTF_8)); }
            }
            int status = connection.getResponseCode();
            if (status != 200) throw new java.io.IOException("API HTTP " + status);
            try (var in = connection.getInputStream()) {
                var bytes = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) bytes.write(buffer, 0, read);
                JSONObject result = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                if (result.optInt("code", -1) != 0) throw new java.io.IOException("API rejected request");
                return result;
            }
        } finally { connection.disconnect(); }
    }
    private void poll() {
        // Recovery jobs run both checks once; the live service schedules each lane independently.
        pollMessages();
        pollCalls();
    }
    void checkUnread() { poll(); }

    private static final class Session {
        final String origin, user, token;
        Session(String origin, String user, String token) { this.origin=origin;this.user=user;this.token=token; }
    }
    private Session session() throws Exception {
        String token = prefs.getString("token", ""), user = prefs.getString("userId", ""), origin = prefs.getString("origin", "");
        if (token.isEmpty() || user.isEmpty() || origin.isEmpty()) return null;
        synchronized(refreshLock) {
            if (!sameSession(prefs, origin, user, token)) return null;
            JSONObject claims = new JSONObject(new String(Base64.decode(token.split("\\.")[1], Base64.URL_SAFE), StandardCharsets.UTF_8));
            if (claims.optLong("exp") < System.currentTimeMillis() / 1000 + 300) {
                String refreshed = request(origin, "/api/v1/auth/refresh", token, true).getJSONObject("data").getString("token");
                synchronized (prefs) {
                    if (!sameSession(prefs, origin, user, token)) return null;
                    prefs.edit().putString("token", refreshed).apply();
                    token = refreshed;
                }
            }
        }
        return new Session(origin,user,token);
    }

    private void pollMessages() {
        if (!shouldPoll() || !messagePolling.compareAndSet(false,true)) return;
        try {
            Session session=session();
            if(session==null || !shouldPoll())return;
            String since = prefs.getString("since", "");
            boolean localMode = prefs.getBoolean("localMode", false);
            if (localMode && since.isEmpty()) return;
            String path = localMode ? "/api/v1/local-sync/notifications?since=" + java.net.URLEncoder.encode(since, StandardCharsets.UTF_8.name()) : "/api/v1/conversations";
            JSONArray rows = request(session.origin, path, session.token, false).getJSONArray("data");
            synchronized (prefs) {
                if (!shouldPoll() || !sameSession(prefs, session.origin, session.user, session.token)) return;
                publish(rows, prefs, session.user);
            }
        } catch (Exception error) {
            // Rate-limited diagnostics, without account IDs, tokens or message contents.
            long now = android.os.SystemClock.elapsedRealtime();
            if (lastMessageFailureLog == 0 || now - lastMessageFailureLog >= 60000) {
                lastMessageFailureLog = now;
                android.util.Log.w("PulseMessaging", "Unread check failed: " + error.getClass().getSimpleName()
                    + (error instanceof java.io.IOException ? " (" + error.getMessage() + ")" : ""));
            }
        }
        finally { messagePolling.set(false); }
    }

    private void pollCalls() {
        if (stopped || ((!shouldPoll() || !prefs.getBoolean("callNotify",true)) && !hasCallAlerts()) || !callPolling.compareAndSet(false,true)) return;
        try {
            Session session=session();
            if(session!=null)reconcileCallAlerts(session.origin,session.user,session.token,prefs);
        } catch(Exception ignored) { /* Native expiry still bounds a call alert; message delivery has its own worker. */ }
        finally { callPolling.set(false); }
    }

    /** An invitation is independent of unread message counts; cancellation is authoritative as well. */
    private void reconcileCallAlerts(String origin,String user,String token,SharedPreferences prefs) throws Exception {
        long started=android.os.SystemClock.elapsedRealtime();
        JSONObject data=request(origin,"/api/v1/calls/pending",token,false).optJSONObject("data");
        if(data==null || !data.has("invitations"))return; // Older servers are bounded by the native alert timeout.
        JSONArray invitations=data.getJSONArray("invitations");
        java.util.Set<String> pendingCalls=new java.util.HashSet<>();
        for(int i=0;i<invitations.length();i++) {
            JSONObject invite=invitations.getJSONObject(i);
            if(invitationRemaining(invite,data.optString("serverNow"),android.os.SystemClock.elapsedRealtime()-started)>0)pendingCalls.add(invite.optString("callId"));
        }
        synchronized(prefs) {
            if(stopped || !sameSession(prefs,origin,user,token))return;
            NotificationManager manager=context.getSystemService(NotificationManager.class);
            for(var alert:manager.getActiveNotifications()) {
                Notification notification=alert.getNotification();
                if(!Notification.CATEGORY_CALL.equals(notification.category))continue;
                String call=notification.extras.getString("pulseCallId","");
                if(call.isEmpty())continue;
                boolean owner=user.equals(notification.extras.getString("pulseCallUser",""))
                    && origin.equals(notification.extras.getString("pulseCallServer",""));
                if(!owner || !pendingCalls.contains(call) || !prefs.getBoolean("callNotify",true)) {
                    NativeCallNotifications.cancel(context,alert.getId());
                    PulseNotificationsPlugin.callAlertEnded(call);
                }
            }
            if(!shouldPoll() || !prefs.getBoolean("callNotify",true))return;
            for(int i=0;i<invitations.length();i++) {
                JSONObject invite=invitations.getJSONObject(i);String call=invite.optString("callId");
                if(call.isEmpty() || !pendingCalls.contains(call) || user.equals(invite.optString("fromUserId")))continue;
                boolean group=invite.optBoolean("group") || "CALL_GROUP_INVITE".equals(invite.optString("cmd"));
                JSONObject extra=new JSONObject().put("userId",user).put("server",origin).put("callId",call)
                    .put("mediaType",invite.optString("mediaType","audio")).put("group",group);
                if(NativeCallNotifications.wasAlerted(context,extra))continue;
                int notificationId=NativeCallNotifications.id(call,group);
                // A response captured before a WebView/native cancellation must not resurrect its alert.
                if(NativeCallNotifications.cancelledSince(notificationId,started))continue;
                long remaining=invitationRemaining(invite,data.optString("serverNow"),android.os.SystemClock.elapsedRealtime()-started);
                if(remaining<=0)continue;
                String kind=(group?"群":"")+("video".equals(invite.optString("mediaType"))?"视频":"语音");
                String nickname=invite.optString("fromNickname","用户");
                JSONObject notice=new JSONObject().put("id",notificationId).put("incoming",true).put("checkedAt",started)
                    .put("title",group?invite.optString("groupTitle","群通话"):nickname)
                    .put("body",group?nickname+"邀请你加入"+kind:"邀请你"+kind+"通话")
                    .put("timeoutMs",remaining).put("extra",extra).put("ringtoneKey",prefs.getString("ringtoneKey",""));
                if(prefs.getBoolean("callQuick",true))notice.put("actionTypeId","pulse_call_actions");
                callPublisher.post(notice);
            }
        }
    }

    static long invitationRemaining(JSONObject invite,String serverNow,long elapsed) {
        try {
            String now=invite.optString("serverNow",serverNow),end=invite.getString("expiresAt");
            return Math.max(0,Math.min(45000,parseTime(end)-parseTime(now))-elapsed);
        } catch(Exception invalid){return 0;}
    }
    private static long parseTime(String value) throws Exception {
        var fraction=java.util.regex.Pattern.compile("\\.(\\d+)(?=Z|[+-]\\d\\d:\\d\\d$)").matcher(value);
        boolean hasFraction=fraction.find();
        if(hasFraction)value=fraction.replaceFirst("."+(fraction.group(1)+"000").substring(0,3));
        var format=new java.text.SimpleDateFormat(hasFraction?"yyyy-MM-dd'T'HH:mm:ss.SSSXXX":"yyyy-MM-dd'T'HH:mm:ssXXX",java.util.Locale.US);
        format.setLenient(false);return format.parse(value).getTime();
    }

    private boolean sameSession(SharedPreferences prefs, String origin, String user, String token) {
        return origin.equals(prefs.getString("origin", "")) && user.equals(prefs.getString("userId", ""))
            && token.equals(prefs.getString("token", ""));
    }

    private void publish(JSONArray rows, SharedPreferences prefs, String user) throws JSONException {
        JSONObject previous = new JSONObject(prefs.getString("snapshot", "{}")), next = new JSONObject();
        int total = 0;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = row.optString("id");
            if (id.isEmpty() || "null".equals(id) || row.optBoolean("mute") || row.optBoolean("hidden")) continue;
            int unread = Math.max(0, row.optInt("unreadCount"));
            String stamp = row.optString("lastMsgTime");
            if (unread == 0) continue;
            next.put(id, new JSONObject().put("unread", unread).put("stamp", stamp));
            total += unread;
            JSONObject old = previous.optJSONObject(id);
            if (old == null || unread > old.optInt("unread") || !stamp.equals(old.optString("stamp"))) {
                if (!show(row, user, prefs.getBoolean("preview", true), prefs.getBoolean("sound", true), prefs.getBoolean("vibrate", true))) {
                    // A permission/channel failure is not successful delivery. Retry after
                    // access is restored instead of permanently recording the message as shown.
                    if (old == null) next.remove(id); else next.put(id, old);
                }
            }
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (var it = previous.keys(); it.hasNext();) {
            String id = it.next();
            if (!next.has(id)) manager.cancel(notificationId(id));
        }
        String snapshot = next.toString();
        if (!snapshot.equals(prefs.getString("snapshot", "{}"))) prefs.edit().putString("snapshot", snapshot).apply();
        PulseBadge.setBackgroundCount(context, total);
    }

    static int notificationId(String conversationId) {
        return 300000000 + Math.floorMod(conversationId.hashCode(), 10000000);
    }

    private static String text(JSONObject row, String key, String fallback) {
        if (row.isNull(key)) return fallback;
        String value = row.optString(key).trim();
        return value.isEmpty() ? fallback : value;
    }

    private boolean show(JSONObject row, String user, boolean preview, boolean sound, boolean vibrate) {
        String channel = "pulse_native_messages_" + sound + "_" + vibrate;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(channel, "后台消息通知", NotificationManager.IMPORTANCE_HIGH);
            c.setShowBadge(true); c.enableVibration(vibrate);
            if (!sound) c.setSound(null, null);
            manager.createNotificationChannel(c);
            if (manager.getNotificationChannel(channel).getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return false;
        String conversationId = row.optString("id");
        int id = notificationId(conversationId);
        try {
            JSONObject extra = new JSONObject().put("conversationId", conversationId).put("userId", user);
            if (row.optInt("type") == 2) extra.put("type", "group");
            if (!row.isNull("peerUserId")) extra.put("peerUserId", row.optString("peerUserId"));
            if (preview) extra.put("title", text(row, "title", "聊天"));
            launch.setAction(Intent.ACTION_MAIN).putExtra(LocalNotificationManager.NOTIFICATION_INTENT_KEY, id)
                .putExtra(LocalNotificationManager.NOTIFICATION_OBJ_INTENT_KEY, new JSONObject().put("id", id).put("extra", extra).toString());
        } catch (JSONException e) { return false; }
        PendingIntent pending = PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String body = preview ? text(row, "lastMsgPreview", "你收到一条新消息") : "你收到了 " + row.optInt("unreadCount") + " 条消息";
        // Avoid exposing internal structured message payloads in the notification shade.
        if (body.startsWith("{") || body.startsWith("[{") || body.length() > 200) body = "你收到一条新消息";
        Notification notification = new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_pulse).setContentTitle(preview ? text(row, "title", "Pulse") : "Pulse")
            .setContentText(body).setContentIntent(pending).setAutoCancel(true)
            .setGroup(PulseBadge.UNREAD_GROUP).setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setNumber(row.optInt("unreadCount")).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults((sound ? Notification.DEFAULT_SOUND : 0) | (vibrate ? Notification.DEFAULT_VIBRATE : 0)).build();
        try { manager.notify(id, notification); return true; }
        catch (SecurityException ignored) { return false; }
    }
}
