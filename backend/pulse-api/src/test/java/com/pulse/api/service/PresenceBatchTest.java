package com.pulse.api.service;

import com.pulse.api.entity.*;
import com.pulse.api.mapper.*;
import com.pulse.common.exception.BizException;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PresenceBatchTest {
    final SocialService service=mock(SocialService.class,CALLS_REAL_METHODS);
    final SysUserMapper users=mock(SysUserMapper.class);
    final ImUserBlockMapper blocks=mock(ImUserBlockMapper.class);
    final StringRedisTemplate redis=mock(StringRedisTemplate.class);
    @SuppressWarnings("unchecked") final ValueOperations<String,String> values=mock(ValueOperations.class);
    PresenceBatchTest(){
        var assistant=new org.apache.ibatis.builder.MapperBuilderAssistant(new com.baomidou.mybatisplus.core.MybatisConfiguration(),"presence-test");
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(assistant,SysUser.class);
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(assistant,ImUserBlock.class);
        ReflectionTestUtils.setField(service,"userMapper",users);ReflectionTestUtils.setField(service,"userBlockMapper",blocks);
        ReflectionTestUtils.setField(service,"redis",redis);when(redis.opsForValue()).thenReturn(values);
    }
    SysUser user(long id,boolean hidden){SysUser user=new SysUser();user.setId(id);user.setHideOnlineStatus(hidden);return user;}
    @Test void statusBatchRespectsHiddenAndBlockedPeersWithoutPerUserQueries(){
        when(users.selectList(any())).thenReturn(List.of(user(1,false),user(2,false),user(3,true),user(4,false)));
        ImUserBlock block=new ImUserBlock();block.setUserId(4L);when(blocks.selectList(any())).thenReturn(List.of(block));
        when(values.multiGet(anyCollection())).thenReturn(Arrays.asList("connected","connected","connected",null));
        var result=service.listUsersOnline(1L,List.of(2L,3L,4L,5L));
        assertThat(result.get("2")).containsEntry("online",true).containsEntry("onlineHidden",false);
        assertThat(result.get("3")).containsEntry("online",false).containsEntry("onlineHidden",true);
        assertThat(result.get("4")).containsEntry("online",false).containsEntry("onlineHidden",false);
        assertThat(result.get("5")).containsEntry("online",false);
        verify(users,times(1)).selectList(any());verify(blocks,times(1)).selectList(any());verify(values,times(1)).multiGet(anyCollection());
    }
    @Test void viewerPrivacyAppliesToPeersButNotToOwnStatus(){
        when(users.selectList(any())).thenReturn(List.of(user(1,true),user(2,false)));
        when(values.multiGet(anyCollection())).thenReturn(List.of("active","active"));
        var result=service.listUsersOnline(1L,List.of(1L,2L));
        assertThat(result.get("1")).containsEntry("online",true).containsEntry("onlineHidden",false);
        assertThat(result.get("2")).containsEntry("online",false).containsEntry("onlineHidden",true);
    }
    @Test void boundsAndDeduplicationPreventUnboundedWork(){
        assertThatThrownBy(()->service.listUsersOnline(1L,Collections.nCopies(101,2L))).isInstanceOf(BizException.class);
        assertThat(service.listUsersOnline(1L,List.of(-1L,0L))).isEmpty();verifyNoInteractions(users,blocks,values);
        when(values.multiGet(anyCollection())).thenReturn(List.of("active"));
        assertThat(service.listUsersOnline(1L,List.of(2L,2L))).hasSize(1);
    }
}
