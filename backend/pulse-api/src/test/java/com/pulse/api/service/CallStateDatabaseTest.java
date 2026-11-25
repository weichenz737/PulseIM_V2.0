package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pulse.common.call.CallStateService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class CallStateDatabaseTest {
    static Connection connection(String schema) throws Exception {
        var c=DriverManager.getConnection(System.getenv("PULSE_WALLET_TEST_URL"),System.getenv("PULSE_WALLET_TEST_USER"),System.getenv("PULSE_WALLET_TEST_PASSWORD"));
        if(schema!=null)c.setSchema(schema); return c;
    }
    static JdbcTemplate jdbc(Connection c) { return new JdbcTemplate(new SingleConnectionDataSource(c,true)); }
    static ObjectNode signal(String cmd,String call,long to) {
        var n=new ObjectMapper().createObjectNode();n.put("cmd",cmd);n.put("callId",call);n.put("toUserId",Long.toString(to));n.put("recoveryCapable",true);return n;
    }
    static class Fixture implements AutoCloseable {
        final String schema="call_test_"+UUID.randomUUID().toString().replace("-","");
        final Connection c=connection(null); final JdbcTemplate db=jdbc(c); final CallStateService calls=new CallStateService(db);
        Fixture() throws Exception {
            db.execute("CREATE SCHEMA "+schema);c.setSchema(schema);
            db.execute("CREATE TABLE sys_user(id BIGINT PRIMARY KEY,nickname TEXT,avatar_url TEXT)");
            db.execute("CREATE TABLE im_conversation(id BIGSERIAL PRIMARY KEY,type INT,last_msg_time TIMESTAMPTZ)");
            db.execute("CREATE TABLE im_conversation_member(conversation_id BIGINT,user_id BIGINT,peer_user_id BIGINT)");
            db.execute("CREATE TABLE im_message(id BIGSERIAL PRIMARY KEY,conversation_id BIGINT,from_user_id BIGINT,client_msg_id TEXT)");
            db.execute("CREATE TABLE im_friend(user_id BIGINT,friend_id BIGINT); CREATE TABLE im_user_block(user_id BIGINT,blocked_user_id BIGINT)");
            db.execute("INSERT INTO sys_user VALUES(1,'Caller','a'),(2,'Callee','b'),(3,'Third','c');INSERT INTO im_friend VALUES(1,2),(2,1),(1,3)");
            db.execute(new org.springframework.core.io.ClassPathResource("db/call-recovery.sql").getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
            c.setAutoCommit(false);
        }
        boolean send(long from,String device,ObjectNode n) throws Exception { try { boolean ok=calls.signal(from,device,n);c.commit();return ok; }catch(Exception e){c.rollback();throw e;} }
        public void close() throws Exception {c.rollback();c.setAutoCommit(true);db.execute("DROP SCHEMA "+schema+" CASCADE");c.close();}
    }
    @Test void repeatedInviteKeepsDeadlineAndRingingCanRecoverTheSameCall() throws Exception {
        try(var f=new Fixture()) {
            assertThat(f.send(1,"a",signal("CALL_INVITE","same",2))).isTrue();
            var first=f.db.queryForMap("SELECT * FROM im_call_participant WHERE call_id='same'");
            f.send(2,"b",signal("CALL_RINGING","same",1));
            f.send(1,"a",signal("CALL_INVITE","same",2));
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_call_session",Integer.class)).isEqualTo(1);
            assertThat(f.db.queryForMap("SELECT * FROM im_call_participant WHERE call_id='same'").get("expires_at")).isEqualTo(first.get("expires_at"));
            var pending=(List<ObjectNode>)f.calls.pending(2).get("invitations");f.c.commit();
            assertThat(pending).hasSize(1);assertThat(pending.get(0).path("conversationId").asLong()).isPositive();
            assertThat(pending.get(0).path("fromNickname").asText()).isEqualTo("Caller");
        }
    }
    @Test void cancellationWinsAgainstLateInvitesAndRecovery() throws Exception {
        try(var f=new Fixture()) {
            f.send(1,"a",signal("CALL_INVITE","cancel",2));
            f.send(1,"a",signal("CALL_HANGUP","cancel",2));
            assertThat(f.send(1,"a",signal("CALL_INVITE","cancel",2))).isFalse();
            assertThat((List<?>)f.calls.pending(2).get("invitations")).isEmpty();f.c.commit();
            assertThat(f.send(2,"b",signal("CALL_ACCEPT","cancel",1))).isFalse();
        }
    }
    @Test void expiredInviteCannotBeAcceptedOrRestored() throws Exception {
        try(var f=new Fixture()) {
            f.send(1,"a",signal("CALL_INVITE","expired",2));
            f.db.update("UPDATE im_call_session SET expires_at=clock_timestamp()-interval '1 second'");f.c.commit();
            assertThat(f.send(2,"b",signal("CALL_ACCEPT","expired",1))).isFalse();
            assertThat((List<?>)f.calls.pending(2).get("invitations")).isEmpty();f.c.commit();
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isEqualTo("ended");
        }
    }
    @Test void lateValidAcceptanceHasIndependentNegotiationDeadlineAndMediaConfirmation() throws Exception {
        try(var f=new Fixture()) {
            f.send(1,"a",signal("CALL_INVITE","late",2));
            f.db.update("UPDATE im_call_session SET expires_at=clock_timestamp()+interval '1 second'");f.c.commit();
            f.send(2,"b",signal("CALL_ACCEPT","late",1));
            f.db.update("UPDATE im_call_session SET expires_at=clock_timestamp()-interval '1 second'");f.c.commit();
            f.calls.expirePending();f.c.commit();
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isEqualTo("accepted");
            assertThat(f.db.queryForObject("SELECT connected_at FROM im_call_session",Timestamp.class)).isNull();
            f.send(2,"b",signal("CALL_CONNECTED","late",1));
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isEqualTo("connected");
        }
    }
    @Test void twoDevicesRaceButOnlyWinnerCanNegotiateAndRepeatAcceptanceIsIdempotent() throws Exception {
        try(var f=new Fixture();var pool=Executors.newFixedThreadPool(2)) {
            f.send(1,"a",signal("CALL_INVITE","race",2));
            var start=new CountDownLatch(1);
            List<Future<Boolean>> outcomes=new ArrayList<>();
            for(String device:List.of("b1","b2"))outcomes.add(pool.submit(()->{
                try(var c=connection(f.schema)){c.setAutoCommit(false);start.await();boolean ok=new CallStateService(jdbc(c)).signal(2,device,signal("CALL_ACCEPT","race",1));c.commit();return ok;}
            }));
            start.countDown();int winners=0;for(var result:outcomes)if(result.get(5,TimeUnit.SECONDS))winners++;
            assertThat(winners).isEqualTo(1);
            String winner=f.db.queryForObject("SELECT device_id FROM im_call_participant WHERE user_id=2",String.class);
            assertThat(f.send(2,winner,signal("CALL_ACCEPT","race",1))).isTrue();
            String loser=winner.equals("b1")?"b2":"b1";
            assertThat(f.send(2,loser,signal("CALL_ANSWER","race",1))).isFalse();
            f.send(1,"a",signal("CALL_OFFER","race",2));
            assertThat(f.db.queryForObject("SELECT device_id FROM im_call_event WHERE payload LIKE '%CALL_OFFER%' ORDER BY id DESC LIMIT 1",String.class)).isEqualTo(winner);
        }
    }
    @Test void groupMemberExpiryDoesNotEndRoomAndRecoveryUsesTransferredHost() throws Exception {
        try(var f=new Fixture()) {
            f.db.execute("INSERT INTO im_conversation(id,type) VALUES(99,2);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(99,1),(99,2),(99,3)");f.c.commit();
            var invite=signal("CALL_GROUP_INVITE","group",2);invite.put("conversationId","99");f.send(1,"a",invite);
            var third=signal("CALL_GROUP_INVITE","group",3);third.put("conversationId","99");f.send(1,"a",third);
            f.send(3,"c",signal("CALL_GROUP_JOIN","group",1));
            f.send(1,"a",signal("CALL_GROUP_LEAVE","group",3));
            var pending=(List<ObjectNode>)f.calls.pending(2).get("invitations");f.c.commit();
            assertThat(pending).hasSize(1);assertThat(pending.get(0).path("fromUserId").asText()).isEqualTo("3");
            f.db.update("UPDATE im_call_participant SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=2");f.c.commit();
            f.calls.expirePending();f.c.commit();
            assertThat((List<?>)f.calls.pending(2).get("invitations")).isEmpty();f.c.commit();
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isNotEqualTo("ended");
            f.send(3,"c",signal("CALL_GROUP_END","group",2));
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isEqualTo("ended");
        }
    }
    @Test void unauthorizedGroupInvitationRollsBackEntireRegistration() throws Exception {
        try(var f=new Fixture()) {
            var invite=signal("CALL_GROUP_INVITE","forbidden",2);invite.put("conversationId","999");
            assertThatThrownBy(()->f.send(1,"a",invite)).hasMessageContaining("会话");
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_call_session",Integer.class)).isZero();
        }
    }
    @Test void removedGroupMemberCannotRestoreAnEarlierValidInvitation() throws Exception {
        try(var f=new Fixture()) {
            f.db.execute("INSERT INTO im_conversation(id,type) VALUES(99,2);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(99,1),(99,2)");f.c.commit();
            var invite=signal("CALL_GROUP_INVITE","removed",2);invite.put("conversationId","99");f.send(1,"a",invite);
            f.db.update("DELETE FROM im_conversation_member WHERE conversation_id=99 AND user_id=2");f.c.commit();
            assertThat((List<?>)f.calls.pending(2).get("invitations")).isEmpty();f.c.commit();
            assertThat(f.db.queryForObject("SELECT state FROM im_call_participant WHERE user_id=2",String.class)).isEqualTo("left");
        }
    }

    @Test void groupHostCanEndTheRoomEvenIfTheAddressedPeerHasLeftTheGroup() throws Exception {
        try(var f=new Fixture()) {
            f.db.execute("INSERT INTO im_conversation(id,type) VALUES(99,2);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(99,1),(99,2)");f.c.commit();
            var invite=signal("CALL_GROUP_INVITE","end-after-removal",2);invite.put("conversationId","99");f.send(1,"a",invite);
            f.db.update("DELETE FROM im_conversation_member WHERE conversation_id=99 AND user_id=2");f.c.commit();
            assertThat(f.send(1,"a",signal("CALL_GROUP_END","end-after-removal",2))).isTrue();
            assertThat(f.db.queryForObject("SELECT state FROM im_call_session",String.class)).isEqualTo("ended");
        }
    }
    @Test void removedHostCanLeaveButTransfersOnlyToACurrentGroupMember() throws Exception {
        try(var f=new Fixture()) {
            f.db.execute("INSERT INTO im_conversation(id,type) VALUES(99,2);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(99,1),(99,2),(99,3)");f.c.commit();
            for(long user:List.of(2L,3L)){var invite=signal("CALL_GROUP_INVITE","transfer-after-removal",user);invite.put("conversationId","99");f.send(1,"a",invite);f.send(user,"d"+user,signal("CALL_GROUP_JOIN","transfer-after-removal",1));}
            f.db.update("DELETE FROM im_conversation_member WHERE conversation_id=99 AND user_id IN (1,2)");f.c.commit();
            f.send(1,"a",signal("CALL_GROUP_LEAVE","transfer-after-removal",2));
            assertThat(f.db.queryForObject("SELECT host_id FROM im_call_session",Long.class)).isEqualTo(3L);
        }
    }
    @Test void retryCannotChangeAnExistingInvitationsMediaType() throws Exception {
        try(var f=new Fixture()) {
            var first=signal("CALL_INVITE","same-media",2);first.put("mediaType","video");f.send(1,"a",first);
            var retry=signal("CALL_INVITE","same-media",2);retry.put("mediaType","audio");f.send(1,"a",retry);
            assertThat(f.db.queryForObject("SELECT payload FROM im_call_event WHERE payload LIKE '%CALL_INVITE%' ORDER BY id DESC LIMIT 1",String.class)).contains("\"mediaType\":\"video\"");
        }
    }

    @Test void recoveryRepairsHostRemovalWithoutWaitingForTheRemovedDeviceToSignal() throws Exception {
        try(var f=new Fixture()) {
            f.db.execute("INSERT INTO im_conversation(id,type) VALUES(99,2);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(99,1),(99,2),(99,3)");f.c.commit();
            for(long user:List.of(2L,3L)){var invite=signal("CALL_GROUP_INVITE","orphan-host",user);invite.put("conversationId","99");f.send(1,"a",invite);}
            f.send(3,"c",signal("CALL_GROUP_JOIN","orphan-host",1));
            f.db.update("DELETE FROM im_conversation_member WHERE conversation_id=99 AND user_id=1");f.c.commit();
            var pending=(List<ObjectNode>)f.calls.pending(2).get("invitations");f.c.commit();
            assertThat(pending).hasSize(1);assertThat(pending.get(0).path("fromUserId").asText()).isEqualTo("3");
            assertThat(f.send(2,"b",signal("CALL_GROUP_JOIN","orphan-host",3))).isTrue();
        }
    }

}
