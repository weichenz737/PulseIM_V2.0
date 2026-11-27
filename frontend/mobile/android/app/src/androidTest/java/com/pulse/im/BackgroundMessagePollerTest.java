package com.pulse.im;

import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.*;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class BackgroundMessagePollerTest {
    @Test public void receivesInBackgroundWithoutWebViewAndDoesNotRepeatSameSnapshot() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        var prefs = context.getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        Map<String, ?> original = prefs.getAll();
        boolean resumed=PulseKeepAliveService.activityResumed;
        PulseKeepAliveService.activityResumed=false;
        var manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        int notificationId = 300000000 + Math.floorMod("77719081".hashCode(), 10000000);
        ExecutorService worker = Executors.newSingleThreadExecutor();
        BackgroundMessagePoller poller = new BackgroundMessagePoller(context);
        try (ServerSocket server = new ServerSocket(0)) {
            String payload = Base64.encodeToString(("{\"exp\":" + (System.currentTimeMillis()/1000+3600) + "}").getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            prefs.edit().clear().putString("userId", "test-native-notifications")
                .putString("token", "header." + payload + ".signature")
                .putString("origin", "http://127.0.0.1:" + server.getLocalPort())
                // Older installs can retain a foreground flag after the process dies.
                .putBoolean("active", true).putBoolean("sound", false).putBoolean("vibrate", false).commit();
            Future<?> responder = worker.submit(() -> {
                try {
                    int unreadChecks=0;
                    for (int i=0; i<6; i++) try (var socket=server.accept()) {
                        var reader = new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream()));
                        String path=reader.readLine();String line; do { line=reader.readLine(); } while(line!=null && !line.isEmpty());
                        boolean calls=path.contains("/api/v1/calls/pending");
                        int unread = unreadChecks == 0 ? 0 : 1;if(!calls)unreadChecks++;
                        String json = "{\"code\":0,\"data\":[{\"id\":\"77719081\",\"title\":\"Pulse 后台通知测试\",\"lastMsgPreview\":\"原生消息接收验证\",\"lastMsgTime\":\"" + unread + "\",\"unreadCount\":" + unread + ",\"mute\":false}]}";
                        if(calls)json="{\"code\":0,\"data\":{\"invitations\":[]}}";
                        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
                        var out=socket.getOutputStream();
                        out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));out.write(bytes);out.flush();
                    }
                } catch(Exception e) { throw new RuntimeException(e); }
            });
            var poll = BackgroundMessagePoller.class.getDeclaredMethod("poll"); poll.setAccessible(true);
            var next=BackgroundMessagePoller.class.getDeclaredField("nextUnreadAt");next.setAccessible(true);
            poll.invoke(poller);
            assertFalse(hasNotification(manager, notificationId));
            next.setLong(poller,0);
            poll.invoke(poller);
            assertTrue("Background message must post a native notification", hasNotification(manager, notificationId));
            long posted = postedTime(manager, notificationId);
            next.setLong(poller,0);
            poll.invoke(poller);
            assertEquals("Unchanged snapshot must not post a duplicate", posted, postedTime(manager, notificationId));
            responder.get(10, TimeUnit.SECONDS);
        } finally {
            poller.stop();worker.shutdownNow();manager.cancel(notificationId);
            SharedPreferences.Editor edit=prefs.edit().clear();
            original.forEach((key,value) -> {
                if(value instanceof String) edit.putString(key,(String)value);
                else if(value instanceof Boolean) edit.putBoolean(key,(Boolean)value);
                else if(value instanceof Integer) edit.putInt(key,(Integer)value);
                else if(value instanceof Long) edit.putLong(key,(Long)value);
            });edit.commit();
            PulseKeepAliveService.activityResumed=resumed;
        }
    }
    private boolean hasNotification(NotificationManager manager,int id) { return postedTime(manager,id)>0; }
    private long postedTime(NotificationManager manager,int id) {
        for(var notification:manager.getActiveNotifications()) if(notification.getId()==id)return notification.getPostTime();
        return 0;
    }
}
