package com.pulse.api.service;

import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import java.time.OffsetDateTime;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LocalMessageBatchTest {
    @Test void hundredMessagesResolveMembershipHiddenListProfilesAndNamesOnce() {
        SocialService social=mock(SocialService.class,CALLS_REAL_METHODS);
        ImConversationMemberMapper members=mock(ImConversationMemberMapper.class);
        ImConversationMapper conversations=mock(ImConversationMapper.class);
        ImMessageMapper messages=mock(ImMessageMapper.class);
        ImMessageHideMapper hidden=mock(ImMessageHideMapper.class);
        SysUserMapper users=mock(SysUserMapper.class);
        DisplayNameService names=mock(DisplayNameService.class);
        ReflectionTestUtils.setField(social,"memberMapper",members);ReflectionTestUtils.setField(social,"conversationMapper",conversations);
        ReflectionTestUtils.setField(social,"messageMapper",messages);ReflectionTestUtils.setField(social,"messageHideMapper",hidden);
        ReflectionTestUtils.setField(social,"userMapper",users);ReflectionTestUtils.setField(social,"displayNameService",names);
        ReflectionTestUtils.setField(social,"burnAfterReadService",mock(BurnAfterReadService.class));
        when(members.selectCount(any())).thenReturn(1L);when(hidden.selectList(any())).thenReturn(List.of());
        var conversation=new ImConversation();conversation.setId(1L);conversation.setType(2);when(conversations.selectById(1L)).thenReturn(conversation);
        var member=new ImConversationMember();member.setJoinedAt(OffsetDateTime.now().minusDays(1));when(members.selectOne(any())).thenReturn(member);
        List<ImMessage> rows=new ArrayList<>();for(int i=0;i<100;i++){var m=new ImMessage();m.setMsgId("m"+i);m.setConversationId(1L);m.setFromUserId(2L);m.setMsgType(0);m.setContent("hello");rows.add(m);}
        when(messages.selectList(any())).thenReturn(rows);var user=new SysUser();user.setId(2L);user.setNickname("Friend");when(users.selectBatchIds(anyCollection())).thenReturn(List.of(user));
        when(names.displayNames(eq(1L),anyCollection())).thenReturn(Map.of(2L,"Remark"));
        // The previous per-message resolver still exists for individual requests: measure the same 100 items first.
        when(messages.selectOne(any())).thenReturn(rows.get(0));when(users.selectById(2L)).thenReturn(user);
        for(var row:rows) social.getMessage(1L,1L,row.getMsgId());
        verify(members,times(100)).selectCount(any());verify(members,times(100)).selectOne(any());
        verify(hidden,times(100)).selectList(any());verify(messages,times(100)).selectOne(any());
        clearInvocations(members,conversations,hidden,messages,users,names);
        var result=social.getMessages(1L,1L,rows.stream().map(ImMessage::getMsgId).toList());
        assertThat(result).hasSize(100);assertThat(result.get("m0").getFromNickname()).isEqualTo("Remark");
        verify(members,times(1)).selectCount(any());verify(members,times(1)).selectOne(any());verify(hidden,times(1)).selectList(any());
        verify(messages,times(1)).selectList(any());verify(users,times(1)).selectBatchIds(anyCollection());verify(users,never()).selectById(any());
        verify(names,times(1)).displayNames(eq(1L),anyCollection());verify(names,never()).displayName(any(),any(),any());
    }
}
