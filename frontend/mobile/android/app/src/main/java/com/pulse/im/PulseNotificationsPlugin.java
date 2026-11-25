package com.pulse.im;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Bundle;
import java.lang.ref.WeakReference;
import java.util.concurrent.ConcurrentHashMap;
import android.system.Os;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.IOException;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PulseNotifications")
public class PulseNotificationsPlugin extends Plugin {
    private static final String CALL_CHANNEL = "pulse_calls";
    private static WeakReference<PulseNotificationsPlugin> active = new WeakReference<>(null);
    @Override public void load() { super.load();active=new WeakReference<>(this); }
    static void callAlertEnded(String callId) {
        PulseNotificationsPlugin plugin=active.get();
        if(plugin!=null) plugin.notifyListeners("callAlertEnded",new JSObject().put("callId",callId),true);
    }
    private static final long MAX_CALL_ALERT_MS = 45_000L;
    private final Handler callAlertHandler = new Handler(Looper.getMainLooper());
    private final ConcurrentHashMap<Integer,Runnable> callAlertTimeouts = new ConcurrentHashMap<>();

    private void cancelCallAlert(int id) {
        Runnable timeout=callAlertTimeouts.remove(id);
        if(timeout!=null) callAlertHandler.removeCallbacks(timeout);
        getContext().getSystemService(NotificationManager.class).cancel(id);
    }

    private void expireCallAlert(int id,long remaining) {
        Runnable timeout=new Runnable() {
            @Override public void run() {
                if(callAlertTimeouts.remove(id,this)) getContext().getSystemService(NotificationManager.class).cancel(id);
            }
        };
        Runnable previous=callAlertTimeouts.put(id,timeout);
        if(previous!=null) callAlertHandler.removeCallbacks(previous);
        callAlertHandler.postDelayed(timeout,remaining);
    }

    @PluginMethod public void clearCall(PluginCall call) {
        Integer id=call.getInt("id");
        if(id!=null) cancelCallAlert(id);
        call.resolve();
    }

    private static final String LEGACY_INCOMING_CHANNEL = "pulse_incoming_calls";
    private static final String INCOMING_CHANNEL = "pulse_personal_calls";

    private Uri incomingSound() {
        return Uri.parse("android.resource://" + getContext().getPackageName() + "/raw/pulse_incoming_call");
    }

    // Android fixes a channel's sound URI at creation. Keep that URI stable while
    // atomically changing the file it points to before the incoming notification.
    private String activeKey;
    private Uri selectTone(String key) throws Exception {
        File files = getContext().getFilesDir();
        File dir = new File(files, "incoming-channel");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create ringtone directory");
        File source = key != null && key.matches("[a-f0-9]{64}")
            ? new File(new File(files, "incoming-ringtones"), key) : null;
        boolean configured = source != null && source.length() > 0;
        String nextKey = configured ? key : "default";
        File active = new File(dir, "selected.mp3");
        if (!nextKey.equals(activeKey) || active.length() == 0) {
            File temp = File.createTempFile("tone", ".part", dir);
            try {
                try (InputStream in = configured ? new FileInputStream(source)
                        : getContext().getResources().openRawResource(R.raw.pulse_incoming_call);
                     FileOutputStream out = new FileOutputStream(temp)) {
                    byte[] buffer = new byte[32768];
                    int count;
                    while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
                }
                Os.rename(temp.getPath(), active.getPath());
                activeKey = nextKey;
            } finally { temp.delete(); }
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", active);
        getContext().grantUriPermission("com.android.systemui", uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return uri;
    }

    private String incomingChannel(NotificationManager manager, Uri sound) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return INCOMING_CHANNEL;
        if (manager.getNotificationChannel(INCOMING_CHANNEL) != null) return INCOMING_CHANNEL;
        NotificationChannel previous = manager.getNotificationChannel(LEGACY_INCOMING_CHANNEL);
        if (previous == null) previous = manager.getNotificationChannel(CALL_CHANNEL);
        // An existing channel's sound is immutable. Keep an explicit mute or custom
        // sound on upgrade, and give the generic notification tone a call cadence.
        if (previous != null && ((!Settings.System.DEFAULT_NOTIFICATION_URI.equals(previous.getSound()) && !incomingSound().equals(previous.getSound()))
                || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && previous.hasUserSetSound()))) {
            sound = previous.getSound();
        }
        NotificationChannel channel = new NotificationChannel(INCOMING_CHANNEL, "语音与视频来电",
            previous == null ? NotificationManager.IMPORTANCE_HIGH : previous.getImportance());
        channel.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        if (previous != null) {
            channel.setVibrationPattern(previous.getVibrationPattern());
            channel.setLightColor(previous.getLightColor());
            channel.setShowBadge(previous.canShowBadge());
            channel.setLockscreenVisibility(previous.getLockscreenVisibility());
            channel.setGroup(previous.getGroup());
        }
        channel.enableVibration(previous == null || previous.shouldVibrate());
        channel.enableLights(previous == null || previous.shouldShowLights());
        manager.createNotificationChannel(channel);
        return INCOMING_CHANNEL;
    }

    @PluginMethod public void notificationStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        android.os.PowerManager power = getContext().getSystemService(android.os.PowerManager.class);
        result.put("batteryExempt", power.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        result.put("backgroundRestricted", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            && getContext().getSystemService(android.app.ActivityManager.class).isBackgroundRestricted());
        call.resolve(result);
    }
    @PluginMethod public void openBackgroundSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(intent);
        call.resolve();
    }
    @PluginMethod public void openSettings(PluginCall call) {
        android.content.Intent intent = new android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        getActivity().startActivity(intent);
        call.resolve();
    }
    @PluginMethod public void postCall(PluginCall call) {
        Integer id = call.getInt("id");
        if (id == null) { call.reject("Missing call notification ID"); return; }
        boolean incoming = Boolean.TRUE.equals(call.getBoolean("incoming"));
        long remaining=Math.max(0L,Math.min(MAX_CALL_ALERT_MS,call.getLong("timeoutMs",MAX_CALL_ALERT_MS)));
        if(incoming && remaining==0L) { cancelCallAlert(id);call.resolve();return; }
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        Uri sound = Settings.System.DEFAULT_NOTIFICATION_URI;
        String channel = CALL_CHANNEL;
        if (incoming) {
            try {
                sound = selectTone(call.getString("ringtoneKey"));
                channel = incomingChannel(manager, sound);
            } catch (Exception error) {
                // Storage can become unavailable. Still deliver the system notification.
                android.util.Log.w("PulseNotifications", "Cannot prepare configured ringtone", error);
                sound = Settings.System.DEFAULT_NOTIFICATION_URI;
            }
        }
        Bundle callMetadata=new Bundle();
        JSObject extra=call.getObject("extra");
        if(extra!=null) {
            callMetadata.putString("pulseCallId",extra.optString("callId"));
            callMetadata.putString("pulseCallUser",extra.optString("userId"));
            callMetadata.putString("pulseCallServer",extra.optString("server"));
        }
        NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), channel)
            .setSmallIcon(R.drawable.ic_stat_pulse).setContentTitle(call.getString("title"))
            .setContentText(call.getString("body")).setAutoCancel(true)
            .setCategory(incoming ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_MISSED_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setSound(sound, AudioManager.STREAM_NOTIFICATION)
            .addExtras(callMetadata).setOnlyAlertOnce(true)
            .setTimeoutAfter(incoming ? remaining : 0L)
            .setContentIntent(callAction(call, id, "tap"));
        if (incoming && call.getString("actionTypeId") != null) {
            builder.addAction(0, "接听", callAction(call, id, "answer"));
            builder.addAction(0, "拒绝", callAction(call, id, "reject"));
        }
        Notification alert = builder.build();
        // FLAG_INSISTENT makes Android repeat the vibration indefinitely on some OEM systems.
        // Keep a finite alert and independently bound notification lifetime in native code.
        try {
            // Stop the looping incoming alert before replacing it on the missed-call channel.
            if (!incoming) cancelCallAlert(id);
            manager.notify(id, alert);
            if(incoming) { expireCallAlert(id,remaining);BackgroundMessagePoller.wakeForCalls(); }
            call.resolve();
        } catch (SecurityException e) { call.reject("Notification permission unavailable", e); }
    }

    private PendingIntent callAction(PluginCall call, int id, String action) {
        Intent intent = new Intent(getContext(), MainActivity.class)
            .setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(LocalNotificationManager.NOTIFICATION_INTENT_KEY, id)
            .putExtra(LocalNotificationManager.ACTION_INTENT_KEY, action)
            .putExtra(LocalNotificationManager.NOTIFICATION_OBJ_INTENT_KEY, call.getData().toString())
            .putExtra(LocalNotificationManager.NOTIFICATION_IS_REMOVABLE_KEY, true);
        return PendingIntent.getActivity(getContext(), id + action.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @PluginMethod public void configure(PluginCall call) {
        var prefs = getContext().getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        String user = call.getString("userId", "");
        String token = call.getString("token", "");
        String origin = call.getString("origin", "");
        synchronized (prefs) {
            String existing = prefs.getString("token", "");
            boolean sameAccount = user.equals(prefs.getString("userId", "")) && origin.equals(prefs.getString("origin", ""));
            if (sameAccount && !token.isEmpty() && expires(existing) > expires(token)) token = existing;
            var edit = prefs.edit();
            if (!sameAccount) edit.clear();
            String since = call.getString("since", "");
            if (sameAccount && since.isEmpty()) since = prefs.getString("since", "");
            edit.putString("userId", user).putString("token", user.isEmpty() ? "" : token)
                .putString("origin", origin).putString("since", since)
                .putBoolean("localMode", call.getBoolean("localMode", false))
                .putBoolean("preview", call.getBoolean("preview", true))
                .putBoolean("sound", call.getBoolean("sound", true))
                .putBoolean("vibrate", call.getBoolean("vibrate", true)).apply();
        }
        PulseKeepAliveService.configure(getContext(), PulseKeepAliveService.activityResumed);
        call.resolve();
    }
    private long expires(String token) {
        try {
            return new org.json.JSONObject(new String(android.util.Base64.decode(token.split("\\.")[1], android.util.Base64.URL_SAFE), java.nio.charset.StandardCharsets.UTF_8)).optLong("exp");
        } catch (Exception ignored) { return 0; }
    }
    @PluginMethod public void session(PluginCall call) {
        var prefs = getContext().getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        result.put("userId", prefs.getString("userId", ""));
        result.put("token", prefs.getString("token", ""));
        call.resolve(result);
    }
}
