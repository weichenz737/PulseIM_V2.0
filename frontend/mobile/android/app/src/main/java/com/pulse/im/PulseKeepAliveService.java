package com.pulse.im;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.app.PendingIntent;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

/** A user-visible service that checks calls and unread messages independently of WebView timers. */
public class PulseKeepAliveService extends Service {

    private static final String CHANNEL_ID = "pulse_keepalive";
    private static final int NOTIFICATION_ID = 0x50A0D6F;
    private BackgroundMessagePoller messagePoller;

    // A restarted service-only process has no resumed activity.
    static volatile boolean activityResumed;
    private static volatile boolean running;

    static boolean isVisible(Context context) {
        return activityResumed && context.getSystemService(PowerManager.class).isInteractive()
            && !context.getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    static boolean hasAccount(Context context) {
        var prefs = context.getSharedPreferences("pulse_messaging", MODE_PRIVATE);
        return !prefs.getString("userId", "").isEmpty() && !prefs.getString("token", "").isEmpty()
            && !prefs.getString("origin", "").isEmpty();
    }

    static void configure(Context context, boolean canStart) {
        boolean enabled = hasAccount(context);
        MessageRecoveryJob.configure(context, enabled);
        Intent service = new Intent(context, PulseKeepAliveService.class);
        if (!enabled) {
            context.stopService(service);
        } else if (canStart && !running) {
            try {
                ContextCompat.startForegroundService(context, service);
            } catch (IllegalStateException | SecurityException e) {
                android.util.Log.w("PulseMessaging", "Foreground start restricted; scheduled message check remains available");
            }
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        try {
            startForeground(NOTIFICATION_ID, buildNotification());
        } catch (IllegalStateException | SecurityException e) {
            android.util.Log.w("PulseMessaging", "Cannot promote message service; using scheduled checks");
            stopSelf();
            return;
        }
        running = true;
        messagePoller = new BackgroundMessagePoller(this);
        messagePoller.start();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!running || !hasAccount(this)) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public void onDestroy() {
        running = false;
        if (messagePoller != null) messagePoller.stop();
        super.onDestroy();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager =
                (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "消息连接服务",
                NotificationManager.IMPORTANCE_MIN);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Pulse 后台消息接收")
                .setContentText("已开启后台消息与来电检查，点按打开 Pulse")
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
                    .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true).setSilent(true).setShowWhen(false)
                .setSmallIcon(R.drawable.ic_stat_pulse)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .build();
    }
}
