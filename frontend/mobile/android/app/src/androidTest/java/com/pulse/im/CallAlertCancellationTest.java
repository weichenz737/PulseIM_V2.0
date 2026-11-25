package com.pulse.im;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Bundle;
import androidx.core.app.NotificationCompat;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import static org.junit.Assert.*;

/** Uses a silent QA-only notification and an already-ended call ID; never starts a call or vibrates. */
@RunWith(AndroidJUnit4.class)
public class CallAlertCancellationTest {
    @Test public void cancelledCallAlertIsClearedWithoutAnyWebViewCallback() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        var prefs=context.getSharedPreferences("pulse_messaging",Context.MODE_PRIVATE);
        String user=prefs.getString("userId",""),origin=prefs.getString("origin",""),token=prefs.getString("token","");
        assertFalse("Sign in an isolated QA account first",user.isEmpty() || origin.isEmpty() || token.isEmpty());
        String previousSince=prefs.getString("since","");boolean localMode=prefs.getBoolean("localMode",false);
        boolean resumed=PulseKeepAliveService.activityResumed;
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        NotificationChannel channel=new NotificationChannel("pulse_qa_silent_cancel","Pulse QA silent check",NotificationManager.IMPORTANCE_LOW);
        channel.setSound(null,null);channel.enableVibration(false);manager.createNotificationChannel(channel);
        int id=320987654;
        try {
            // Keep this test from publishing any unread-message alerts after checking the call state.
            prefs.edit().putBoolean("localMode",true).putString("since","").commit();
            for(boolean visible:new boolean[]{false,true}) {
                PulseKeepAliveService.activityResumed=visible;
                Bundle metadata=new Bundle();metadata.putString("pulseCallId","qa-already-ended-call");
                metadata.putString("pulseCallUser",user);metadata.putString("pulseCallServer",origin);
                manager.notify(id,new NotificationCompat.Builder(context,channel.getId()).setSmallIcon(R.drawable.ic_stat_pulse)
                    .setContentTitle("Pulse QA silent cancellation check").setCategory(Notification.CATEGORY_CALL)
                    .addExtras(metadata).setSilent(true).setTimeoutAfter(10000).build());
                boolean posted=false;for(var n:manager.getActiveNotifications())if(n.getId()==id)posted=true;
                assertTrue("Silent fixture must be present before reconciliation",posted);
                var done=new CountDownLatch(1);var poller=new BackgroundMessagePoller(context);
                try {poller.once(done::countDown);assertTrue("Call state lookup timed out",done.await(8,TimeUnit.SECONDS));}
                finally {poller.stop();}
                for(var n:manager.getActiveNotifications())assertNotEquals("Ended call alert remained",id,n.getId());
            }
        } finally {
            manager.cancel(id);manager.deleteNotificationChannel(channel.getId());PulseKeepAliveService.activityResumed=resumed;
            prefs.edit().putBoolean("localMode",localMode).putString("since",previousSince).commit();
        }
    }
}
