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

/** REST fallback independent of WebView timers. Unread delivery is background-only; call cleanup also runs while visible. */
final class BackgroundMessagePoller {
    private static final AtomicBoolean polling = new AtomicBoolean();
    private static volatile BackgroundMessagePoller servicePoller;
    private volatile boolean stopped;
    private ScheduledFuture<?> nextPoll;
    private long nextUnreadAt;
    private final Context context;
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    BackgroundMessagePoller(Context context) { this.context = context; }
    void start() { servicePoller=this;scheduleNext(2); }
    private synchronized void scheduleNext(int seconds) {
        if(stopped) return;
        if(nextPoll!=null) nextPoll.cancel(false);
        nextPoll=worker.schedule(()->{try { poll(); } finally { scheduleNext(hasCallAlerts()?1:8); }},seconds,TimeUnit.SECONDS);
    }
    static void wakeForCalls() {
        BackgroundMessagePoller current=servicePoller;
        if(current!=null) current.scheduleNext(1);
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
    void stop() { stopped = true;if(servicePoller==this)servicePoller=null;worker.shutdownNow(); }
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
            if (connection.getResponseCode() != 200) throw new java.io.IOException("API unavailable");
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
        if (stopped || (!shouldPoll() && !hasCallAlerts()) || !polling.compareAndSet(false, true)) return;
        try { checkUnread(); }
        finally { polling.set(false); }
    }
    private void checkUnread() {
        var prefs = context.getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        String token = prefs.getString("token", ""), user = prefs.getString("userId", ""), origin = prefs.getString("origin", "");
        if (token.isEmpty() || user.isEmpty() || origin.isEmpty()) return;
        try {
            JSONObject claims = new JSONObject(new String(Base64.decode(token.split("\\.")[1], Base64.URL_SAFE), StandardCharsets.UTF_8));
            if (claims.optLong("exp") < System.currentTimeMillis() / 1000 + 300) {
                String refreshed = request(origin, "/api/v1/auth/refresh", token, true).getJSONObject("data").getString("token");
                synchronized (prefs) {
                    if (!sameSession(prefs, origin, user, token)) return;
                    prefs.edit().putString("token", refreshed).apply();
                    token = refreshed;
                }
            }
            if(hasCallAlerts()) {
                try { reconcileCallAlerts(origin,user,token,prefs); }
                catch(Exception ignored) { /* Native expiry still bounds the alert; unread delivery remains independent. */ }
            }
            if(!shouldPoll() || android.os.SystemClock.elapsedRealtime()<nextUnreadAt)return;
            nextUnreadAt=android.os.SystemClock.elapsedRealtime()+8000;
            String since = prefs.getString("since", "");
            boolean localMode = prefs.getBoolean("localMode", false);
            if (localMode && since.isEmpty()) return;
            String path = localMode ? "/api/v1/local-sync/notifications?since=" + java.net.URLEncoder.encode(since, StandardCharsets.UTF_8.name()) : "/api/v1/conversations";
            JSONArray rows = request(origin, path, token, false).getJSONArray("data");
            synchronized (prefs) {
                if (!shouldPoll() || !sameSession(prefs, origin, user, token)) return;
                publish(rows, prefs, user);
            }
        } catch (Exception ignored) { /* Retry on the next check; keep the previous unread state. */ }
    }

    /** Cancel an existing alert without relying on a running WebView. Never creates a new call notification. */
    private void reconcileCallAlerts(String origin,String user,String token,SharedPreferences prefs) throws Exception {
        JSONObject data=request(origin,"/api/v1/calls/pending",token,false).optJSONObject("data");
        if(data==null || !data.has("invitations"))return; // Older servers are bounded by the native alert timeout.
        JSONArray invitations=data.getJSONArray("invitations");
        java.util.Set<String> pendingCalls=new java.util.HashSet<>();
        for(int i=0;i<invitations.length();i++)pendingCalls.add(invitations.getJSONObject(i).optString("callId"));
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
                if(!owner || !pendingCalls.contains(call)) {
                    manager.cancel(alert.getTag(),alert.getId());
                    PulseNotificationsPlugin.callAlertEnded(call);
                }
            }
        }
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
                show(row, user, prefs.getBoolean("preview", true), prefs.getBoolean("sound", true), prefs.getBoolean("vibrate", true));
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

    private void show(JSONObject row, String user, boolean preview, boolean sound, boolean vibrate) {
        String channel = "pulse_native_messages_" + sound + "_" + vibrate;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(channel, "后台消息通知", NotificationManager.IMPORTANCE_HIGH);
            c.setShowBadge(true); c.enableVibration(vibrate);
            if (!sound) c.setSound(null, null);
            manager.createNotificationChannel(c);
        }
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return;
        String conversationId = row.optString("id");
        int id = notificationId(conversationId);
        try {
            JSONObject extra = new JSONObject().put("conversationId", conversationId).put("userId", user);
            if (row.optInt("type") == 2) extra.put("type", "group");
            if (!row.isNull("peerUserId")) extra.put("peerUserId", row.optString("peerUserId"));
            if (preview) extra.put("title", text(row, "title", "聊天"));
            launch.setAction(Intent.ACTION_MAIN).putExtra(LocalNotificationManager.NOTIFICATION_INTENT_KEY, id)
                .putExtra(LocalNotificationManager.NOTIFICATION_OBJ_INTENT_KEY, new JSONObject().put("id", id).put("extra", extra).toString());
        } catch (JSONException e) { return; }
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
        try { manager.notify(id, notification); } catch (SecurityException ignored) { /* Permission not granted. */ }
    }
}
