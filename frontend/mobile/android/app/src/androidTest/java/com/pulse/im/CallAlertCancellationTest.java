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
        try(var fixture=new BackgroundIncomingCallTest.Fixture()) {
            Context context=fixture.context;
            var manager=fixture.manager;
            NotificationChannel channel=new NotificationChannel("pulse_qa_silent_cancel","Pulse QA silent check",NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null,null);channel.enableVibration(false);manager.createNotificationChannel(channel);
            int id=320987654;
            try {
                for(boolean visible:new boolean[]{false,true}) {
                    PulseKeepAliveService.activityResumed=visible;
                    Bundle metadata=new Bundle();metadata.putString("pulseCallId","qa-already-ended-call");
                    metadata.putString("pulseCallUser",fixture.name);metadata.putString("pulseCallServer",fixture.prefs.getString("origin",""));
                    manager.notify(id,new NotificationCompat.Builder(context,channel.getId()).setSmallIcon(R.drawable.ic_stat_pulse)
                        .setContentTitle("Pulse QA silent cancellation check").setCategory(Notification.CATEGORY_CALL)
                        .addExtras(metadata).setSilent(true).setTimeoutAfter(10000).build());
                    assertNotNull("Silent fixture must be present before reconciliation",fixture.awaitNotice(id,true));
                    fixture.poll();
                    assertNull("Ended call alert remained",fixture.awaitNotice(id,false));
                }
            } finally {manager.cancel(id);manager.deleteNotificationChannel(channel.getId());}
        }
    }
}
