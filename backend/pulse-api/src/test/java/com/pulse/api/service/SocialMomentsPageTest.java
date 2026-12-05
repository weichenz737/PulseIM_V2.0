package com.pulse.api.service;

import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import com.pulse.api.support.MomentPagination;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SocialMomentsPageTest {
    final SocialService service = mock(SocialService.class, CALLS_REAL_METHODS);
    final ImFriendMapper friends = mock(ImFriendMapper.class);
    final SysUserMapper users = mock(SysUserMapper.class);
    final ImUserBlockMapper blocks = mock(ImUserBlockMapper.class);
    final MomentPostMapper posts = mock(MomentPostMapper.class);
    final SysUser author = new SysUser();
    SocialMomentsPageTest() {
        author.setId(2L); author.setNickname("author"); author.setMomentsStrangerTen(true);
        ReflectionTestUtils.setField(service,"friendMapper",friends);
        ReflectionTestUtils.setField(service,"userMapper",users);
        ReflectionTestUtils.setField(service,"userBlockMapper",blocks);
        ReflectionTestUtils.setField(service,"momentPostMapper",posts);
        ReflectionTestUtils.setField(service,"momentLikeMapper",mock(MomentLikeMapper.class));
        ReflectionTestUtils.setField(service,"momentCommentMapper",mock(MomentCommentMapper.class));
        ReflectionTestUtils.setField(service,"favoriteMapper",mock(ImFavoriteMapper.class));
        ReflectionTestUtils.setField(service,"displayNameService",mock(DisplayNameService.class));
        when(users.selectById(any())).thenReturn(author);
    }
    List<MomentPost> rows(int visibility, String audience) {
        List<MomentPost> rows = new ArrayList<>();
        for (long id=15;id>0;id--) {
            MomentPost p=new MomentPost();p.setId(id);p.setUserId(2L);p.setCreatedAt(OffsetDateTime.now());
            p.setVisibility(visibility);p.setVisibleUserIds(audience); rows.add(p);
        }
        return rows;
    }
    @Test void strangersCannotUsePaginationToExceedTenPosts() {
        when(posts.selectList(any())).thenReturn(rows(0,null));
        var page=service.listMomentsPage(1L,2L,null,10);
        assertThat(page.list()).hasSize(10);assertThat(page.hasMore()).isFalse();assertThat(page.nextCursor()).isNull();
        clearInvocations(posts);
        var cursor=new MomentPagination.Cursor(OffsetDateTime.now(),5L).encode();
        assertThat(service.listMomentsPage(1L,2L,cursor,10).list()).isEmpty();verifyNoInteractions(posts);
    }
    @Test void selectedAudienceAndSelfOnlyRemainEnforced() {
        when(posts.selectList(any())).thenReturn(rows(2,"3"));
        assertThat(service.listMomentsPage(1L,2L,null,10).list()).isEmpty();
        when(posts.selectList(any())).thenReturn(rows(1,null));
        assertThat(service.listMomentsPage(1L,2L,null,10).list()).isEmpty();
        when(posts.selectList(any())).thenReturn(rows(2,"1"));
        assertThat(service.listMomentsPage(1L,2L,null,10).list()).hasSize(10);
    }
    @Test void blockingAndHiddenAuthorsNeverReachThePostQuery() {
        when(blocks.selectCount(any())).thenReturn(1L);
        assertThat(service.listMomentsPage(1L,2L,null,10).list()).isEmpty();verifyNoInteractions(posts);
        when(blocks.selectCount(any())).thenReturn(0L);
        var relation=new ImFriend();relation.setHideHisMoments(true);when(friends.selectOne(any())).thenReturn(relation);
        assertThat(service.listMomentsPage(1L,2L,null,10).list()).isEmpty();verifyNoInteractions(posts);
    }
}
