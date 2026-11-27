package com.pulse.im;

import android.app.*;
import android.content.*;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.system.Os;
import androidx.core.app.NotificationCompat;
import androidx.core.content.FileProvider;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import org.json.JSONObject;
import java.io.*;
import java.util.concurrent.ConcurrentHashMap;

/** Incoming alerts shared by WebView and the native service, with one finite lifetime per call. */
final class NativeCallNotifications {
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static final ConcurrentHashMap<Integer,Runnable> timeouts = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<Integer,Long> cancelledAt = new ConcurrentHashMap<>();
    private static final String INCOMING = "pulse_personal_calls";

    static int id(String call, boolean group) {
        return 320000000 + (int)(Math.abs((long)((group ? "g:" : "") + call).hashCode()) % 1000000);
    }
    private static String key(JSONObject extra) {
        return extra.optString("userId") + "|" + extra.optString("server") + "|"
            + extra.optBoolean("group") + "|" + extra.optString("callId");
    }
    static boolean wasAlerted(Context context, JSONObject extra) {
        return context.getSharedPreferences("pulse_call_notices",Context.MODE_PRIVATE).getLong(key(extra),0)>System.currentTimeMillis();
    }
    static boolean cancelledSince(int id,long requestStarted) {
        return cancelledAt.getOrDefault(id,-1L)>=requestStarted;
    }
    static synchronized void cancel(Context context, int id) {
        long now=android.os.SystemClock.elapsedRealtime();
        cancelledAt.entrySet().removeIf(entry->entry.getValue()<now-120000);
        if(cancelledAt.size()>128)cancelledAt.entrySet().stream().sorted(java.util.Map.Entry.comparingByValue()).limit(cancelledAt.size()-128).forEach(entry->cancelledAt.remove(entry.getKey()));
        cancelledAt.put(id,now);
        Runnable previous = timeouts.remove(id);
        if (previous != null) handler.removeCallbacks(previous);
        context.getSystemService(NotificationManager.class).cancel(id);
    }
    static void clearOtherAccounts(Context context, String user, String origin) {
        for (var alert:context.getSystemService(NotificationManager.class).getActiveNotifications()) {
            var n=alert.getNotification();
            if (Notification.CATEGORY_CALL.equals(n.category) &&
                (!user.equals(n.extras.getString("pulseCallUser","")) || !origin.equals(n.extras.getString("pulseCallServer","")))) cancel(context,alert.getId());
        }
    }
    private static Uri tone(Context context, String key) throws Exception {
        File files=context.getFilesDir(),dir=new File(files,"incoming-channel");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create ringtone directory");
        File source=key.matches("[a-f0-9]{64}") ? new File(new File(files,"incoming-ringtones"),key) : null;
        File active=new File(dir,"selected.mp3"),temp=File.createTempFile("tone",".part",dir);
        try {
            try(InputStream in=source!=null && source.length()>0 ? new FileInputStream(source) : context.getResources().openRawResource(R.raw.pulse_incoming_call);
                FileOutputStream out=new FileOutputStream(temp)) {
                byte[] buffer=new byte[32768];int count;
                while((count=in.read(buffer))!=-1)out.write(buffer,0,count);
            }
            Os.rename(temp.getPath(),active.getPath());
        } finally {temp.delete();}
        Uri uri=FileProvider.getUriForFile(context,context.getPackageName()+".fileprovider",active);
        context.grantUriPermission("com.android.systemui",uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return uri;
    }
    private static String channel(Context context, NotificationManager manager, Uri sound) {
        if(Build.VERSION.SDK_INT<26 || manager.getNotificationChannel(INCOMING)!=null)return INCOMING;
        var previous=manager.getNotificationChannel("pulse_incoming_calls");
        if(previous==null)previous=manager.getNotificationChannel("pulse_calls");
        Uri bundled=Uri.parse("android.resource://"+context.getPackageName()+"/raw/pulse_incoming_call");
        if(previous!=null && ((!Settings.System.DEFAULT_NOTIFICATION_URI.equals(previous.getSound()) && !bundled.equals(previous.getSound()))
            || (Build.VERSION.SDK_INT>=30 && previous.hasUserSetSound()))) sound=previous.getSound();
        var channel=new NotificationChannel(INCOMING,"语音与视频来电",previous==null?NotificationManager.IMPORTANCE_HIGH:previous.getImportance());
        channel.setSound(sound,new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        channel.enableVibration(previous==null || previous.shouldVibrate());
        channel.enableLights(previous==null || previous.shouldShowLights());
        if(previous!=null) {
            channel.setVibrationPattern(previous.getVibrationPattern());channel.setLightColor(previous.getLightColor());
            channel.setShowBadge(previous.canShowBadge());channel.setLockscreenVisibility(previous.getLockscreenVisibility());channel.setGroup(previous.getGroup());
        }
        manager.createNotificationChannel(channel);return INCOMING;
    }
    private static PendingIntent action(Context context, JSONObject data, int id, String action) {
        Intent intent=new Intent(context,MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(LocalNotificationManager.NOTIFICATION_INTENT_KEY,id)
            .putExtra(LocalNotificationManager.ACTION_INTENT_KEY,action)
            .putExtra(LocalNotificationManager.NOTIFICATION_OBJ_INTENT_KEY,data.toString())
            .putExtra(LocalNotificationManager.NOTIFICATION_IS_REMOVABLE_KEY,true);
        return PendingIntent.getActivity(context,id+action.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    static synchronized boolean post(Context context, JSONObject data, boolean silent) throws Exception {
        if(!androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled())return false;
        int id=data.getInt("id");boolean incoming=data.optBoolean("incoming");
        if(incoming && data.has("checkedAt") && cancelledSince(id,data.getLong("checkedAt")))return false;
        JSONObject extra=data.optJSONObject("extra");if(extra==null)extra=new JSONObject();
        long now=System.currentTimeMillis(),started=android.os.SystemClock.elapsedRealtime();
        long remaining=Math.max(0,Math.min(45000,data.optLong("timeoutMs",45000)));
        var manager=context.getSystemService(NotificationManager.class);
        Notification existing=null;
        for(var active:manager.getActiveNotifications())if(active.getId()==id)existing=active.getNotification();
        if(incoming && wasAlerted(context,extra) && existing==null)return false;
        if(incoming && existing!=null && extra.optString("callId").equals(existing.extras.getString("pulseCallId")))
            remaining=Math.min(remaining,Math.max(0,existing.extras.getLong("pulseCallDeadline",now+remaining)-now));
        if(incoming && remaining==0){cancel(context,id);return false;}
        String channel="pulse_calls";Uri sound=Settings.System.DEFAULT_NOTIFICATION_URI;
        if(silent) {
            channel="pulse_qa_silent_incoming";
            if(Build.VERSION.SDK_INT>=26){var c=new NotificationChannel(channel,"Pulse QA silent call checks",NotificationManager.IMPORTANCE_LOW);c.setSound(null,null);c.enableVibration(false);manager.createNotificationChannel(c);}
        } else if(incoming) {
            try{sound=tone(context,data.optString("ringtoneKey"));channel=channel(context,manager,sound);}
            catch(Exception unavailable){channel=channel(context,manager,sound);}
        } else if(Build.VERSION.SDK_INT>=26 && manager.getNotificationChannel(channel)==null) {
            manager.createNotificationChannel(new NotificationChannel(channel,"通话通知",NotificationManager.IMPORTANCE_HIGH));
        }
        remaining=Math.max(0,remaining-(android.os.SystemClock.elapsedRealtime()-started));
        if(incoming && remaining==0){cancel(context,id);return false;}
        Bundle metadata=new Bundle();metadata.putString("pulseCallId",extra.optString("callId"));
        metadata.putString("pulseCallUser",extra.optString("userId"));metadata.putString("pulseCallServer",extra.optString("server"));
        metadata.putBoolean("pulseCallGroup",extra.optBoolean("group"));metadata.putLong("pulseCallDeadline",now+remaining);
        var builder=new NotificationCompat.Builder(context,channel).setSmallIcon(R.drawable.ic_stat_pulse)
            .setContentTitle(data.optString("title","Pulse")).setContentText(data.optString("body"))
            .setCategory(incoming?NotificationCompat.CATEGORY_CALL:NotificationCompat.CATEGORY_MISSED_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .addExtras(metadata).setOnlyAlertOnce(true).setAutoCancel(true).setTimeoutAfter(incoming?remaining:0)
            .setContentIntent(action(context,data,id,"tap"));
        if(silent)builder.setSilent(true);else builder.setSound(sound,AudioManager.STREAM_NOTIFICATION);
        if(incoming && !data.optString("actionTypeId").isEmpty()) {
            builder.addAction(0,"接听",action(context,data,id,"answer"));builder.addAction(0,"拒绝",action(context,data,id,"reject"));
        }
        if(!incoming)cancel(context,id);
        manager.notify(id,builder.build());
        if(incoming) {
            var seen=context.getSharedPreferences("pulse_call_notices",Context.MODE_PRIVATE);var edit=seen.edit();
            var entries=seen.getAll();
            for(var e:entries.entrySet())if(e.getValue() instanceof Long && (Long)e.getValue()<=now)edit.remove(e.getKey());
            if(entries.size()>128)entries.entrySet().stream().sorted(java.util.Comparator.comparingLong(e->(Long)e.getValue())).limit(entries.size()-128).forEach(e->edit.remove(e.getKey()));
            edit.putLong(key(extra),now+remaining+120000).apply();
            final String callId=extra.optString("callId");
            Runnable timeout=new Runnable(){@Override public void run(){if(timeouts.remove(id,this)){manager.cancel(id);PulseNotificationsPlugin.callAlertEnded(callId);}}};
            Runnable previous=timeouts.put(id,timeout);if(previous!=null)handler.removeCallbacks(previous);handler.postDelayed(timeout,remaining);
            BackgroundMessagePoller.wakeForCalls();
        }
        return true;
    }
}
