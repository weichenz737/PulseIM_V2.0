package com.pulse.im;

import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

/** Silent loopback fixtures only. Never reads or changes the signed-in user's session. */
@RunWith(AndroidJUnit4.class)
public class BackgroundMessageLatencyTest {
    static class Fixture implements AutoCloseable {
        final Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        final String name="qa-message-latency-"+UUID.randomUUID();
        final String conversation=UUID.randomUUID().toString();
        final int notificationId=300000000+Math.floorMod(conversation.hashCode(),10000000);
        final SharedPreferences prefs=context.getSharedPreferences(name,Context.MODE_PRIVATE);
        final NotificationManager manager=context.getSystemService(NotificationManager.class);
        final ServerSocket server=new ServerSocket(0);
        final ExecutorService connections=Executors.newCachedThreadPool();
        final CountDownLatch firstMessages=new CountDownLatch(1), callStarted=new CountDownLatch(1), releaseCalls=new CountDownLatch(1);
        final CountDownLatch releaseFirstMessage=new CountDownLatch(1);
        volatile boolean holdFirstMessage;
        final AtomicInteger unread=new AtomicInteger(), messageRequests=new AtomicInteger();
        final boolean resumed=PulseKeepAliveService.activityResumed;
        final BackgroundMessagePoller poller;
        Fixture() throws Exception {
            String payload=Base64.encodeToString(("{\"exp\":"+(System.currentTimeMillis()/1000+3600)+"}").getBytes(StandardCharsets.UTF_8),Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
            prefs.edit().putString("userId",name).putString("token","header."+payload+".signature")
                .putString("origin","http://127.0.0.1:"+server.getLocalPort())
                .putBoolean("localMode",true).putString("since","2030-01-01T00:00:00Z")
                .putBoolean("sound",false).putBoolean("vibrate",false).commit();
            PulseKeepAliveService.activityResumed=false;
            poller=new BackgroundMessagePoller(context,prefs,data->{});
            connections.submit(()->{
                while(!server.isClosed())try {
                    var socket=server.accept();connections.submit(()->{
                        try(socket) {
                            var reader=new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream()));
                            String path=reader.readLine(),line;
                            while((line=reader.readLine())!=null&&!line.isEmpty()){}
                            String json;
                            if(path.contains("/calls/pending")) {
                                callStarted.countDown();releaseCalls.await(8,TimeUnit.SECONDS);
                                json="{\"code\":0,\"data\":{\"invitations\":[]}}";
                            } else {
                                int count=unread.get(),request=messageRequests.incrementAndGet();
                                json="{\"code\":0,\"data\":[{\"id\":\""+conversation+"\",\"title\":\"后台延迟静默测试\",\"lastMsgTime\":\""+count+"\",\"unreadCount\":"+count+"}]}";
                                firstMessages.countDown();
                                if(holdFirstMessage&&request==1)releaseFirstMessage.await(3,TimeUnit.SECONDS);
                            }
                            byte[] body=json.getBytes(StandardCharsets.UTF_8);
                            var out=socket.getOutputStream();
                            out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: "+body.length+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                            out.write(body);out.flush();
                        }catch(Exception closed){/* Fixture cleanup closes any in-flight connections. */}
                    });
                }catch(Exception closed){break;}
            });
        }
        long postedTime() {
            for(var notice:manager.getActiveNotifications())if(notice.getId()==notificationId)return notice.getPostTime();
            return 0;
        }
        long awaitMessage(long started,long timeout) throws Exception {
            while(SystemClock.elapsedRealtime()-started<timeout) {
                if(postedTime()>0)return SystemClock.elapsedRealtime()-started;
                Thread.sleep(10);
            }
            fail("Message notification did not arrive within "+timeout+" ms");return -1;
        }
        @Override public void close() throws Exception {
            poller.stop();releaseCalls.countDown();releaseFirstMessage.countDown();server.close();connections.shutdownNow();
            connections.awaitTermination(2,TimeUnit.SECONDS);
            manager.cancel(notificationId);context.deleteSharedPreferences(name);
            PulseKeepAliveService.activityResumed=resumed;
        }
    }

    @Test public void slowCallLookupDoesNotDelayMessagePolling() throws Exception {
        try(var fixture=new Fixture()) {
            fixture.poller.start();
            assertTrue(fixture.firstMessages.await(3,TimeUnit.SECONDS));
            assertTrue(fixture.callStarted.await(3,TimeUnit.SECONDS));
            long started=SystemClock.elapsedRealtime();fixture.unread.set(1);
            long delay=fixture.awaitMessage(started,3500);
            assertEquals("Message must arrive while call lookup is still blocked",1,fixture.releaseCalls.getCount());
            assertTrue(fixture.messageRequests.get()>=2);
            android.util.Log.i("PulseMessagingTest","slow-call message delay="+delay+"ms");
        }
    }

    @Test public void backgroundWakeDoesNotWaitForTheNextScheduledCheck() throws Exception {
        try(var fixture=new Fixture()) {
            fixture.prefs.edit().putBoolean("callNotify",false).commit();
            fixture.holdFirstMessage=true;
            fixture.poller.start();
            assertTrue(fixture.firstMessages.await(3,TimeUnit.SECONDS));
            // A background wake while a request is in flight must survive that request's rescheduling.
            long started=SystemClock.elapsedRealtime();fixture.unread.set(1);
            BackgroundMessagePoller.wakeForMessages();
            fixture.releaseFirstMessage.countDown();
            long delay=fixture.awaitMessage(started,1000);
            android.util.Log.i("PulseMessagingTest","background-wake message delay="+delay+"ms");
        }
    }
}
