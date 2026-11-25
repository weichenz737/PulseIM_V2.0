package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.api.entity.ImConversation;
import com.pulse.api.mapper.ImConversationMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.data.redis.core.StringRedisTemplate;
import java.time.OffsetDateTime;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class BurnAttachmentDatabaseTest {
    static class Fixture implements AutoCloseable {
        final String schema="burn_test_"+UUID.randomUUID().toString().replace("-","");
        final java.sql.Connection c=CallStateDatabaseTest.connection(null);
        final org.springframework.jdbc.core.JdbcTemplate db=CallStateDatabaseTest.jdbc(c);
        final BurnAfterReadService burns;
        Fixture() throws Exception {
            db.execute("CREATE SCHEMA "+schema);c.setSchema(schema);
            db.execute("CREATE TABLE im_conversation(id BIGINT PRIMARY KEY,type INT,last_msg_preview TEXT,last_msg_time TIMESTAMPTZ,updated_at TIMESTAMPTZ)");
            db.execute("CREATE TABLE im_conversation_member(conversation_id BIGINT,user_id BIGINT)");
            db.execute("CREATE TABLE im_file(file_id TEXT PRIMARY KEY,content_type TEXT)");
            db.execute("CREATE TABLE im_message(id BIGSERIAL PRIMARY KEY,msg_id TEXT,conversation_id BIGINT,from_user_id BIGINT,msg_type INT,content TEXT,file_id TEXT,send_time TIMESTAMPTZ DEFAULT NOW(),burn_after_read BOOLEAN DEFAULT TRUE,burn_seconds INT DEFAULT 5,burn_read_at TIMESTAMPTZ,burn_expires_at TIMESTAMPTZ,burn_expired_notified BOOLEAN DEFAULT FALSE,auto_delete_expires_at TIMESTAMPTZ,recalled BOOLEAN DEFAULT FALSE)");
            db.execute("INSERT INTO im_conversation(id,type) VALUES(1,1);INSERT INTO im_conversation_member VALUES(1,1),(1,2)");
            db.execute("INSERT INTO im_file VALUES('image','image/png'),('video','video/mp4'),('document','application/pdf')");
            for(var entry:Map.of("image",1,"video",2,"document",2).entrySet())
                db.update("INSERT INTO im_message(msg_id,conversation_id,from_user_id,msg_type,content,file_id) VALUES(?,1,1,?,?,?)",entry.getKey(),entry.getValue(),"file:"+entry.getKey(),entry.getKey());
            var conversations=mock(ImConversationMapper.class);var conversation=new ImConversation();conversation.setId(1L);conversation.setType(1);
            when(conversations.selectById(1L)).thenReturn(conversation);
            burns=new BurnAfterReadService(db,conversations,mock(StringRedisTemplate.class),new ObjectMapper().findAndRegisterModules());
        }
        public void close() throws Exception {db.execute("DROP SCHEMA "+schema+" CASCADE");c.close();}
    }
    @Test void canonicalVideoAndImageStartOnlyWhenOpenedWhileFilesUseReadWatermark() throws Exception {
        try(var f=new Fixture()) {
            var started=f.burns.startCountdowns(2L,1L,"document");
            assertThat(started).extracting(row->row.get("msg_id")).containsExactly("document");
            for(String id:List.of("image","video")) {
                assertThat(f.db.queryForObject("SELECT burn_expires_at FROM im_message WHERE msg_id=?",OffsetDateTime.class,id)).isNull();
                var opened=f.burns.viewMedia(2L,1L,id);
                assertThat(opened.get("burnExpiresAt")).isNotNull();
                assertThat(f.burns.viewMedia(2L,1L,id).get("burnExpiresAt")).isEqualTo(opened.get("burnExpiresAt"));
            }
            assertThatThrownBy(()->f.burns.viewMedia(1L,1L,"image")).hasMessageContaining("收到");
            f.db.update("UPDATE im_message SET burn_expires_at=clock_timestamp()-interval '1 second'");
            f.burns.publishNewExpirations();
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_message WHERE burn_expired_notified",Integer.class)).isEqualTo(3);
            assertThat(f.db.query("SELECT burn_expires_at FROM im_message", (rs, n) -> rs.getObject(1, OffsetDateTime.class))).allSatisfy(at->assertThat(f.burns.isExpired(at)).isTrue());
        }
    }
    @Test void legacyJsonVideosAndZeroSecondImagesRemainSupported() throws Exception {
        try(var f=new Fixture()) {
            f.db.update("UPDATE im_message SET file_id=NULL,content=? WHERE msg_id='video'","{\"contentType\":\"video/mp4\"}");
            assertThat(f.burns.viewMedia(2L,1L,"video").get("burnExpiresAt")).isNotNull();
            f.db.update("UPDATE im_message SET burn_seconds=0 WHERE msg_id='image'");
            var opened=f.burns.viewMedia(2L,1L,"image");
            assertThat(f.burns.isExpired((OffsetDateTime)opened.get("burnExpiresAt"))).isTrue();
            assertThat(f.db.queryForObject("SELECT burn_expired_notified FROM im_message WHERE msg_id='image'",Boolean.class)).isTrue();
        }
    }
}
