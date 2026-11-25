package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.mockito.ArgumentCaptor;
import java.util.List;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class MessageDeletionPushTest {
    @Test void deletionNotifiesBothUsersOnlyAfterCommitAndSelfDeletionOnlyNotifiesOwner() throws Exception {
        var social=mock(SocialService.class,CALLS_REAL_METHODS);var members=mock(ImConversationMemberMapper.class);
        var messages=mock(ImMessageMapper.class);var hides=mock(ImMessageHideMapper.class);var conversations=mock(ImConversationMapper.class);
        var redis=mock(StringRedisTemplate.class);
        ReflectionTestUtils.setField(social,"memberMapper",members);ReflectionTestUtils.setField(social,"messageMapper",messages);
        ReflectionTestUtils.setField(social,"messageHideMapper",hides);ReflectionTestUtils.setField(social,"conversationMapper",conversations);ReflectionTestUtils.setField(social,"redis",redis);
        when(members.selectCount(any())).thenReturn(1L);when(messages.selectCount(any())).thenReturn(1L);when(hides.selectCount(any())).thenReturn(0L);
        var conversation=new ImConversation();conversation.setType(1);when(conversations.selectById(10L)).thenReturn(conversation);
        var a=new ImConversationMember();a.setUserId(1L);var b=new ImConversationMember();b.setUserId(2L);
        when(members.selectList(any())).thenReturn(List.of(a,b));
        TransactionSynchronizationManager.initSynchronization();
        try {
            social.hideMessages(1L,10L,List.of("m1","m2"),true);verifyNoInteractions(redis);
            TransactionSynchronizationManager.getSynchronizations().forEach(s->s.afterCommit());
            var payload=ArgumentCaptor.forClass(String.class);verify(redis,times(2)).convertAndSend(anyString(),payload.capture());
            var json=new ObjectMapper();
            assertThat(payload.getAllValues()).allSatisfy(value->{try {var node=json.readTree(value);assertThat(node.path("event").asText()).isEqualTo("message_deleted");assertThat(node.path("msgIds").size()).isEqualTo(2);}catch(Exception e){throw new AssertionError(e);}});
            assertThat(payload.getAllValues()).extracting(value->{try{return json.readTree(value).path("toUserId").asLong();}catch(Exception e){throw new AssertionError(e);}}).containsExactly(1L,2L);
        } finally {TransactionSynchronizationManager.clearSynchronization();}
        reset(redis);social.hideMessages(1L,10L,List.of("m1"),false);
        verify(redis,times(1)).convertAndSend(anyString(),contains("\"toUserId\":1"));
        reset(redis);TransactionSynchronizationManager.initSynchronization();
        try {social.hideMessages(1L,10L,List.of("m1"),true);TransactionSynchronizationManager.getSynchronizations().forEach(s->s.afterCompletion(1));verifyNoInteractions(redis);}
        finally {TransactionSynchronizationManager.clearSynchronization();}
    }
}
