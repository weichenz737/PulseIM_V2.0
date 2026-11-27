package com.pulse.im;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.*;
import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.Assert.*;

/** Only silent synthetic invitations on device loopback; no phone calls, media, sound or vibration. */
@RunWith(AndroidJUnit4.class)
public class BackgroundIncomingCallTest {
    static class Fixture implements AutoCloseable {
        final Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        final String name="qa-background-call-"+UUID.randomUUID();
        final SharedPreferences prefs=context.getSharedPreferences(name,Context.MODE_PRIVATE);
        final NotificationManager manager=context.getSystemService(NotificationManager.class);
        final ServerSocket server=new ServerSocket(0);
        final ExecutorService responder=Executors.newSingleThreadExecutor();
        final BlockingQueue<JSONObject> responses=new LinkedBlockingQueue<>();
        final List<String> paths=Collections.synchronizedList(new ArrayList<>());
        final List<Integer> ids=new ArrayList<>();
        final boolean resumed=PulseKeepAliveService.activityResumed;
        final BackgroundMessagePoller poller;
        Fixture() throws Exception {
            String payload=Base64.encodeToString(("{\"exp\":"+(System.currentTimeMillis()/1000+3600)+"}").getBytes(StandardCharsets.UTF_8),Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
            prefs.edit().putString("userId",name).putString("token","header."+payload+".signature").putString("origin","http://127.0.0.1:"+server.getLocalPort())
                .putBoolean("localMode",true).putString("since","").putBoolean("callNotify",true).putBoolean("callQuick",true).commit();
            PulseKeepAliveService.activityResumed=false;
            poller=new BackgroundMessagePoller(context,prefs,data->{ids.add(data.getInt("id"));NativeCallNotifications.post(context,data,true);});
            responder.submit(()->{
                try {while(!server.isClosed())try(var socket=server.accept()) {
                    var reader=new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream()));String line=reader.readLine();paths.add(line);
                    while((line=reader.readLine())!=null && !line.isEmpty()){}
                    JSONObject response=responses.poll(10,TimeUnit.SECONDS);if(response==null)throw new AssertionError("No fixture response");
                    byte[] bytes=response.toString().getBytes(StandardCharsets.UTF_8);var out=socket.getOutputStream();
                    out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: "+bytes.length+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));out.write(bytes);out.flush();
                }}catch(Exception closed){if(!server.isClosed())throw new RuntimeException(closed);}
            });
        }
        JSONObject invitation(String call,boolean group,String media) throws Exception {
            return new JSONObject().put("callId",call).put("cmd",group?"CALL_GROUP_INVITE":"CALL_INVITE").put("mediaType",media).put("fromUserId","qa-caller")
                .put("fromNickname","QA 静默来电").put("serverNow","2030-01-01T00:00:00.123456Z").put("expiresAt","2030-01-01T00:00:10.123456Z");
        }
        void poll(JSONObject... invitations) throws Exception {
            responses.add(new JSONObject().put("code",0).put("data",new JSONObject().put("invitations",new JSONArray(Arrays.asList(invitations)))));poller.checkUnread();
        }
        android.service.notification.StatusBarNotification notice(int id) {
            for(var n:manager.getActiveNotifications())if(n.getId()==id)return n;return null;
        }
        android.service.notification.StatusBarNotification awaitNotice(int id,boolean visible) throws Exception {
            long end=System.currentTimeMillis()+2000;
            do {var value=notice(id);if((value!=null)==visible)return value;Thread.sleep(10);}while(System.currentTimeMillis()<end);
            return notice(id);
        }
        @Override public void close() throws Exception {
            poller.stop();server.close();responder.shutdownNow();for(int id:ids)NativeCallNotifications.cancel(context,id);
            manager.deleteNotificationChannel("pulse_qa_silent_incoming");
            prefs.edit().clear().commit();PulseKeepAliveService.activityResumed=resumed;
            var seen=context.getSharedPreferences("pulse_call_notices",Context.MODE_PRIVATE);var edit=seen.edit();for(String k:seen.getAll().keySet())if(k.startsWith(name+"|"))edit.remove(k);edit.commit();
        }
    }
    @Test public void discoversAudioVideoInvitesWithoutAnyMessageAndClearsCancellation() throws Exception {
        try(var f=new Fixture()) {
            for(boolean group:new boolean[]{false,true})for(String media:new String[]{"audio","video"}) {
                String call="qa-"+UUID.randomUUID();int id=NativeCallNotifications.id(call,group);
                JSONObject invite=f.invitation(call,group,media);f.poll(invite);
                var notice=f.awaitNotice(id,true);assertNotNull("Incoming alert must exist before any chat result",notice);
                Notification n=notice.getNotification();assertEquals(Notification.CATEGORY_CALL,n.category);assertEquals(2,n.actions.length);
                assertEquals(group,n.extras.getBoolean("pulseCallGroup"));assertEquals(f.name,n.extras.getString("pulseCallUser"));
                assertEquals(0,n.flags&Notification.FLAG_INSISTENT);assertTrue(n.extras.getLong("pulseCallDeadline")<=System.currentTimeMillis()+10000);
                long posted=notice.getPostTime();f.poll(invite);assertEquals("Polling must not repeat the alert",posted,f.notice(id).getPostTime());
                f.poll();assertNull("Cancellation must clear the alert without WebView",f.awaitNotice(id,false));
                f.poll(invite);assertNull("A stale invitation cannot resurrect a handled alert",f.notice(id));
            }
            assertEquals(16,f.paths.size());for(String path:f.paths)assertTrue("Only pending calls were queried; there are no unread messages",path.contains("/api/v1/calls/pending"));
        }
    }
    @Test public void disabledOrExpiredInvitationsNeverCreateAnAlert() throws Exception {
        try(var f=new Fixture()) {
            String call="qa-"+UUID.randomUUID();JSONObject invite=f.invitation(call,false,"audio");
            f.prefs.edit().putBoolean("callNotify",false).commit();f.poll(invite);assertNull(f.notice(NativeCallNotifications.id(call,false)));
            f.prefs.edit().putBoolean("callNotify",true).commit();invite.put("expiresAt","2029-12-31T23:59:59Z");f.poll(invite);assertEquals(0,f.ids.size());
        }
    }
    @Test public void accountChangeDuringTheRequestDiscardsTheOldInvitation() throws Exception {
        try(var f=new Fixture()) {
            var worker=Executors.newSingleThreadExecutor();
            try {
                Future<?> request=worker.submit(f.poller::checkUnread);long end=System.currentTimeMillis()+3000;
                while(f.paths.isEmpty() && System.currentTimeMillis()<end)Thread.sleep(10);assertFalse(f.paths.isEmpty());
                f.prefs.edit().putString("userId","another-account").commit();
                f.responses.add(new JSONObject().put("code",0).put("data",new JSONObject().put("invitations",new JSONArray().put(f.invitation("qa-changed",false,"video")))));
                request.get(5,TimeUnit.SECONDS);assertTrue(f.ids.isEmpty());
            } finally {worker.shutdownNow();}
        }
    }
    @Test public void cancellationDuringTheRequestCannotResurrectAnIncomingAlert() throws Exception {
        try(var f=new Fixture()) {
            var worker=Executors.newSingleThreadExecutor();String call="qa-cancel-"+UUID.randomUUID();
            try {
                Future<?> request=worker.submit(f.poller::checkUnread);long end=System.currentTimeMillis()+3000;
                while(f.paths.isEmpty() && System.currentTimeMillis()<end)Thread.sleep(10);assertFalse(f.paths.isEmpty());
                NativeCallNotifications.cancel(f.context,NativeCallNotifications.id(call,false));
                f.responses.add(new JSONObject().put("code",0).put("data",new JSONObject().put("invitations",new JSONArray().put(f.invitation(call,false,"audio")))));
                request.get(5,TimeUnit.SECONDS);assertTrue(f.ids.isEmpty());assertNull(f.notice(NativeCallNotifications.id(call,false)));
            } finally {worker.shutdownNow();}
        }
    }
}
