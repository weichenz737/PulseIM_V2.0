package com.pulse.im.service;

import com.pulse.im.config.ImProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.StreamOperations;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class ImMessageReplayDatabaseTest {
    static class Fixture implements AutoCloseable {
        final Connection c=DriverManager.getConnection(System.getenv("PULSE_WALLET_TEST_URL"),System.getenv("PULSE_WALLET_TEST_USER"),System.getenv("PULSE_WALLET_TEST_PASSWORD"));
        final String schema="stream_test_"+UUID.randomUUID().toString().replace("-","");
        final SingleConnectionDataSource source=new SingleConnectionDataSource(c,true);
        final JdbcTemplate jdbc=new JdbcTemplate(source);
        final StringRedisTemplate redis=mock(StringRedisTemplate.class);
        final StreamOperations streams=mock(StreamOperations.class);
        final ImMessageBatchConsumer consumer;
        Fixture() throws Exception {
            jdbc.execute("CREATE SCHEMA "+schema);c.setSchema(schema);
            jdbc.execute("CREATE TABLE im_message(msg_id TEXT UNIQUE,conversation_id BIGINT,from_user_id BIGINT,msg_type INT,content TEXT,file_id TEXT,client_msg_id TEXT,reply_to_msg_id TEXT,mention_user_ids TEXT,at_all BOOLEAN,burn_after_read BOOLEAN,burn_seconds INT,auto_delete_expires_at TIMESTAMPTZ,send_time TIMESTAMPTZ,UNIQUE(conversation_id,from_user_id,client_msg_id))");
            jdbc.execute("CREATE TABLE im_conversation(id BIGINT PRIMARY KEY,last_msg_preview TEXT,last_msg_time TIMESTAMPTZ,last_msg_order TEXT,updated_at TIMESTAMPTZ); INSERT INTO im_conversation(id) VALUES(1)");
            jdbc.execute("CREATE TABLE im_conversation_member(conversation_id BIGINT,user_id BIGINT,unread_count INT DEFAULT 0,hidden BOOLEAN);INSERT INTO im_conversation_member(conversation_id,user_id) VALUES(1,1),(1,2)");
            when(redis.opsForStream()).thenReturn(streams);
            consumer=new ImMessageBatchConsumer(redis,jdbc,new TransactionTemplate(new DataSourceTransactionManager(source)),new ImProperties());
        }
        Object entry(String msg,String client,long at) {
            Map<Object,Object> fields=new HashMap<>();fields.put("msgId",msg);fields.put("clientMsgId",client);fields.put("conversationId","1");fields.put("fromUserId","1");fields.put("content",msg);fields.put("sendTime",Long.toString(at));
            return ReflectionTestUtils.invokeMethod(consumer,"toEntry",RecordId.of(at+"-0"),fields);
        }
        void persist(Object...entries) { ReflectionTestUtils.invokeMethod(consumer,"processEntries",Arrays.asList(entries)); }
        public void close() throws Exception {jdbc.execute("DROP SCHEMA "+schema+" CASCADE");c.close();}
    }
    @Test void replayAfterCommitBeforeAckNeverDuplicatesUnreadOrRewindsPreview() throws Exception {
        try(var f=new Fixture()) {
            long at=Instant.now().toEpochMilli();Object newer=f.entry("new","client-new",at),older=f.entry("old","client-old",at-1000);
            f.persist(newer);f.persist(newer);f.persist(older);f.persist(older,newer);
            assertThat(f.jdbc.queryForObject("SELECT count(*) FROM im_message",Integer.class)).isEqualTo(2);
            assertThat(f.jdbc.queryForObject("SELECT unread_count FROM im_conversation_member WHERE user_id=2",Integer.class)).isEqualTo(2);
            assertThat(f.jdbc.queryForObject("SELECT last_msg_preview FROM im_conversation",String.class)).isEqualTo("new");
            assertThat(f.jdbc.queryForObject("SELECT unread_count FROM im_conversation_member WHERE user_id=1",Integer.class)).isZero();
        }
    }
    @Test void failedDatabaseWriteKeepsPendingAndSucceedsOnRetryWithoutRestart() throws Exception {
        try(var f=new Fixture()) {
            long at=Instant.now().toEpochMilli();Object entry=f.entry("retry","retry-id",at);
            f.jdbc.execute("ALTER TABLE im_message ADD CONSTRAINT simulate_outage CHECK(content<>'retry')");
            f.persist(entry);verifyNoInteractions(f.streams);
            f.jdbc.execute("ALTER TABLE im_message DROP CONSTRAINT simulate_outage");
            f.persist(entry);assertThat(f.jdbc.queryForObject("SELECT count(*) FROM im_message",Integer.class)).isEqualTo(1);
            verify(f.streams).acknowledge(anyString(),anyString(),any(RecordId[].class));
        }
    }
}
