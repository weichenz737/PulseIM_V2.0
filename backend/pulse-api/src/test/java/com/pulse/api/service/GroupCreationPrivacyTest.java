package com.pulse.api.service;

import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import com.pulse.api.util.ConversationNames;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class GroupCreationPrivacyTest {
    @Test void legacyNicknameConfigurationCannotPermitMoreThanTwelveCharacters() {
        var jdbc = mock(org.springframework.jdbc.core.JdbcTemplate.class);
        var sensitive = mock(SensitiveWordService.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class))).thenReturn(64);
        var config = new NicknameConfigService(jdbc, sensitive);
        assertEquals("一二三四五六七八九十一二", config.normalizeUserNickname("一二三四五六七八九十一二"));
        assertThrows(RuntimeException.class, () -> config.normalizeUserNickname("一二三四五六七八九十一二三"));
        assertThrows(RuntimeException.class, () -> config.update(13,30));
    }
    private static class Setup {
        final ImConversationMapper conversations = mock(ImConversationMapper.class);
        final ImConversationMemberMapper members = mock(ImConversationMemberMapper.class);
        final ImGroupJoinRequestMapper requests = mock(ImGroupJoinRequestMapper.class);
        final SysUserMapper users = mock(SysUserMapper.class);
        final GroupAvatarService avatars = mock(GroupAvatarService.class);
        final ConversationService service;
        Setup(boolean requireConfirmation) throws Exception {
            Map<Class<?>, Object> dependencies = Map.of(
                    ImConversationMapper.class, conversations, ImConversationMemberMapper.class, members,
                    ImGroupJoinRequestMapper.class, requests, SysUserMapper.class, users, GroupAvatarService.class, avatars);
            var constructor = Arrays.stream(ConversationService.class.getConstructors()).max(Comparator.comparingInt(java.lang.reflect.Constructor::getParameterCount)).orElseThrow();
            Object[] args = Arrays.stream(constructor.getParameterTypes()).map(type -> dependencies.containsKey(type) ? dependencies.get(type) : mock(type)).toArray();
            service = spy((ConversationService) constructor.newInstance(args));
            doNothing().when(service).postGroupSystemTip(anyLong(), anyLong(), anyString());
            doAnswer(invocation -> { ((ImConversation) invocation.getArgument(0)).setId(21L); return 1; }).when(conversations).insert(any(ImConversation.class));
            doAnswer(invocation -> { ((ImGroupJoinRequest) invocation.getArgument(0)).setId(31L); return 1; }).when(requests).insert(any(ImGroupJoinRequest.class));
            SysUser owner = new SysUser();owner.setId(1L);owner.setNickname("群主");owner.setGroupInviteVerify(true);
            SysUser invited = new SysUser();invited.setId(2L);invited.setNickname("好友");invited.setGroupInviteVerify(requireConfirmation);
            when(users.selectById(1L)).thenReturn(owner);when(users.selectById(2L)).thenReturn(invited);
            when(avatars.generate(anyLong(), anyList())).thenReturn("/api/v1/auth/avatars/groups/21");
        }
    }
    @Test void verifiedInviteeIsPendingAndCannotReceiveGroupMessagesBeforeConsent() throws Exception {
        Setup s = new Setup(true);
        s.service.createGroup(1L, "测试群", List.of(2L));
        var members = ArgumentCaptor.forClass(ImConversationMember.class);
        verify(s.members).insert(members.capture());assertEquals(1L, members.getValue().getUserId());
        var request = ArgumentCaptor.forClass(ImGroupJoinRequest.class);
        verify(s.requests).insert(request.capture());
        assertEquals(2L, request.getValue().getApplicantId());assertEquals("invitee", request.getValue().getConfirmBy());assertEquals(0, request.getValue().getStatus());
        verify(s.avatars).generate(21L, List.of(1L));
    }
    @Test void unverifiedInviteeJoinsImmediatelyAndAppearsInFoundingAvatar() throws Exception {
        Setup s = new Setup(false);
        s.service.createGroup(1L, "测试群", List.of(2L));
        verify(s.members, times(2)).insert(any(ImConversationMember.class));
        verify(s.requests, never()).insert(any(ImGroupJoinRequest.class));
        verify(s.avatars).generate(21L, List.of(1L, 2L));
    }
    @Test void rejectsLongManualGroupNameAndBoundsGeneratedNameIncludingSuffix() throws Exception {
        Setup s = new Setup(false);
        assertThrows(RuntimeException.class, () -> s.service.createGroup(1L, "一二三四五六七八九十一二三", List.of(2L)));
        verify(s.conversations, never()).insert(any(ImConversation.class));
        assertEquals("一二三四五六七八九...", ConversationNames.defaultGroupName("一二三四五六七八九十一二三"));
        assertEquals("一二三四五六七八九十一二", ConversationNames.requireName("一二三四五六七八九十一二", "群名称"));
    }
    @Test void initialAvatarIsSilentAndDoesNotOverwriteExistingAvatar() throws Exception {
        Setup s = new Setup(false);
        ImConversation group = new ImConversation();group.setId(21L);group.setType(2);group.setOwnerId(1L);
        when(s.conversations.selectById(21L)).thenReturn(group);
        ImConversationMember member = new ImConversationMember();member.setUserId(1L);member.setRole("owner");member.setConversationId(21L);
        when(s.members.selectOne(any())).thenReturn(member);
        s.service.updateGroupAvatar(1L,21L,"data:image/png;base64,initial",true);
        verify(s.service,never()).postGroupSystemTip(anyLong(),anyLong(),anyString());
        assertEquals("data:image/png;base64,initial",group.getAvatarUrl());
        s.service.updateGroupAvatar(1L,21L,"data:image/png;base64,retry",true);
        assertEquals("data:image/png;base64,initial",group.getAvatarUrl());
    }
    @Test void neitherAnotherUserNorGroupOwnerCanConfirmOnBehalfOfInvitee() throws Exception {
        Setup s = new Setup(true);
        ImConversation group = new ImConversation(); group.setId(21L); group.setType(2); group.setOwnerId(1L);
        when(s.conversations.selectById(21L)).thenReturn(group);
        ImConversationMember owner = new ImConversationMember(); owner.setUserId(1L); owner.setRole("owner"); owner.setConversationId(21L);
        when(s.members.selectOne(any())).thenReturn(owner);
        ImGroupJoinRequest request = new ImGroupJoinRequest(); request.setId(31L); request.setConversationId(21L);
        request.setApplicantId(2L); request.setStatus(0); request.setConfirmBy("invitee");
        when(s.requests.selectById(31L)).thenReturn(request);
        assertThrows(RuntimeException.class, () -> s.service.acceptGroupInvite(3L,31L));
        assertThrows(RuntimeException.class, () -> s.service.approveJoinRequest(1L,21L,31L));
        verify(s.members,never()).insert(any(ImConversationMember.class));
    }
}
