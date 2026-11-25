package com.pulse.api.service;

import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import java.util.List;
import java.util.Map;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SocialCallResultTest {
    @Test void onlyServerEndedCallsCanUseHistoricalResultPathEvenAfterFriendshipWasRemoved() {
        var service=mock(SocialService.class,CALLS_REAL_METHODS);var jdbc=mock(JdbcTemplate.class);
        var conversations=mock(ImConversationMapper.class);var users=mock(SysUserMapper.class);var messages=mock(ImMessageMapper.class);
        var friends=mock(ImFriendMapper.class);var blocks=mock(ImUserBlockMapper.class);var names=mock(DisplayNameService.class);
        ReflectionTestUtils.setField(service,"sensitiveWordService",mock(SensitiveWordService.class));
        ReflectionTestUtils.setField(service,"jdbc",jdbc);ReflectionTestUtils.setField(service,"conversationMapper",conversations);
        ReflectionTestUtils.setField(service,"userMapper",users);ReflectionTestUtils.setField(service,"messageMapper",messages);
        ReflectionTestUtils.setField(service,"friendMapper",friends);ReflectionTestUtils.setField(service,"userBlockMapper",blocks);ReflectionTestUtils.setField(service,"displayNameService",names);
        when(jdbc.queryForList(anyString(),eq("ended"))).thenReturn(List.of(Map.of("caller_id",1L,"conversation_id",10L,"callee_id",2L)));
        when(jdbc.queryForList(anyString(),eq("pending"))).thenReturn(List.of());
        var conv=new ImConversation();conv.setId(10L);conv.setType(1);when(conversations.selectById(10L)).thenReturn(conv);
        var user=new SysUser();user.setId(1L);user.setNickname("Caller");when(users.selectById(1L)).thenReturn(user);
        var existing=new ImMessage();existing.setMsgId("already-recorded");existing.setConversationId(10L);existing.setFromUserId(1L);existing.setMsgType(9);existing.setContent("ended");
        when(messages.selectOne(any())).thenReturn(existing);
        assertThat(service.recordCallResult("ended","ended").getId()).isEqualTo("already-recorded");
        verifyNoInteractions(friends,blocks);
        assertThatThrownBy(()->service.recordCallResult("pending","fake")).hasMessageContaining("尚未结束");
        when(friends.selectCount(any())).thenReturn(0L);
        assertThatThrownBy(()->service.sendMessage(1L,10L,2L,"ordinary","client-id",null,0)).hasMessageContaining("不是你好友");
    }
}
