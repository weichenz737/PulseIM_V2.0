package com.pulse.api.service;

import com.pulse.api.support.UserIdentityAllocator;
import com.pulse.api.vo.ConversationVO;
import com.pulse.api.vo.MessageVO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.OffsetDateTime;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL", matches=".+")
class OnboardingDatabaseTest {
    static class Fixture implements AutoCloseable {
        final String schema="onboarding_test_"+UUID.randomUUID().toString().replace("-","");
        final java.sql.Connection c=CallStateDatabaseTest.connection(null);
        final org.springframework.jdbc.core.JdbcTemplate db=CallStateDatabaseTest.jdbc(c);
        final SocialService social=mock(SocialService.class);
        final ConversationService conversations=mock(ConversationService.class);
        final FileTransferAssistantService assistant=new FileTransferAssistantService(db,
                mock(UserIdentityAllocator.class),mock(PasswordEncoder.class));
        final LocalMessageSyncService sync=new LocalMessageSyncService(db,mock(TransactionTemplate.class),social,conversations,assistant);
        Fixture() throws Exception {
            db.execute("CREATE SCHEMA "+schema);c.setSchema(schema);
            db.execute("CREATE TABLE sys_user(id BIGINT PRIMARY KEY,file_transfer_assistant BOOLEAN DEFAULT FALSE)");
            db.execute("INSERT INTO sys_user VALUES(1,FALSE),(2,FALSE),(3,TRUE),(4,FALSE)");
            db.execute("CREATE TABLE im_friend(user_id BIGINT,friend_id BIGINT,remark TEXT,created_at TIMESTAMPTZ,UNIQUE(user_id,friend_id))");
            db.execute("CREATE TABLE im_conversation(id BIGSERIAL PRIMARY KEY,type INT,title TEXT,last_msg_preview TEXT,last_msg_time TIMESTAMPTZ,created_at TIMESTAMPTZ,updated_at TIMESTAMPTZ)");
            db.execute("CREATE TABLE im_conversation_member(conversation_id BIGINT,user_id BIGINT,unread_count INT,mute BOOLEAN,archived BOOLEAN,pinned BOOLEAN,hidden BOOLEAN,peer_user_id BIGINT,role TEXT,joined_at TIMESTAMPTZ,last_read_at TIMESTAMPTZ,last_read_msg_id TEXT,UNIQUE(conversation_id,user_id))");
            db.execute("CREATE TABLE im_message(msg_id TEXT,conversation_id BIGINT,from_user_id BIGINT,client_msg_id TEXT,send_time TIMESTAMPTZ)");
            when(conversations.listLocalSync(eq(1L),anyList())).thenAnswer(invocation -> {
                List<Long> ids=invocation.getArgument(1);
                return ids.stream().map(id->{var vo=new ConversationVO();vo.setId(id);return vo;}).toList();
            });
        }
        public void close() throws Exception {db.execute("DROP SCHEMA "+schema+" CASCADE");c.close();}
    }
    @Test void createsEmptyAssistantOnceAndNeverUnhidesDeletedAssistant() throws Exception {
        try(var f=new Fixture()) {
            var first=f.sync.onboarding(1L);
            assertThat(first.conversations()).hasSize(1);
            assertThat(first.messages()).isEmpty();
            f.sync.onboarding(1L);
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_conversation",Integer.class)).isEqualTo(1);
            f.db.update("UPDATE im_conversation_member SET hidden=TRUE WHERE user_id=1");
            assertThat(f.sync.onboarding(1L).conversations()).isEmpty();
            assertThat(f.db.queryForObject("SELECT hidden FROM im_conversation_member WHERE user_id=1",Boolean.class)).isTrue();
        }
    }
    @Test void includesOnlyRecipientsGreetingAndCarriesReadWatermark() throws Exception {
        try(var f=new Fixture()) {
            f.assistant.ensureForUser(1L);
            f.db.update("INSERT INTO im_conversation(id,type) VALUES(10,1)");
            f.db.update("INSERT INTO im_conversation_member(conversation_id,user_id,hidden,peer_user_id,last_read_at) VALUES(10,1,FALSE,2,?),(10,2,FALSE,1,NULL)",OffsetDateTime.parse("2026-11-27T01:00:00Z"));
            f.db.update("INSERT INTO im_message VALUES('greeting',10,2,'default_friend_greeting_2_1',NOW()),('other-recipient',10,2,'default_friend_greeting_2_4',NOW()),('ordinary',10,2,'regular-message',NOW())");
            var message=MessageVO.builder().id("greeting").conversationId(10L).build();
            when(f.social.getMessages(1L,10L,List.of("greeting"))).thenReturn(Map.of("greeting",message));
            var result=f.sync.onboarding(1L);
            assertThat(result.messages()).containsExactly(message);
            assertThat(OffsetDateTime.parse(result.readThrough().get("10")).toInstant()).isEqualTo(OffsetDateTime.parse("2026-11-27T01:00:00Z").toInstant());
            verify(f.social).getMessages(1L,10L,List.of("greeting"));
            f.db.update("UPDATE im_conversation_member SET hidden=TRUE WHERE conversation_id=10 AND user_id=1");
            assertThat(f.sync.onboarding(1L).messages()).isEmpty();
        }
    }
}
