package com.pulse.api.service;

import com.pulse.api.entity.SysUser;
import com.pulse.api.mapper.SysUserMapper;
import com.pulse.api.support.UserIdentityAllocator;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import java.util.Map;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ProfileBalanceTest {
    @Test void editingAvatarNeverWritesTheBalanceReadBeforeAConcurrentRecharge() {
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(new org.apache.ibatis.builder.MapperBuilderAssistant(new com.baomidou.mybatisplus.core.MybatisConfiguration(), "test"), SysUser.class);
        var social=mock(SocialService.class,CALLS_REAL_METHODS);var users=mock(SysUserMapper.class);
        var old=new SysUser();old.setId(1L);old.setNickname("Old");old.setWalletBalance(100L);
        when(users.selectById(1L)).thenReturn(old);
        ReflectionTestUtils.setField(social,"userMapper",users);ReflectionTestUtils.setField(social,"identityAllocator",mock(UserIdentityAllocator.class));
        when(users.update(isNull(),any())).thenAnswer(call->{
            LambdaUpdateWrapper<SysUser> update=call.getArgument(1);
            assertThat(update.getSqlSet()).contains("avatar_url").doesNotContain("wallet_balance","payment_password_hash","nickname");return 1;
        });
        social.updateProfile(1L,Map.of("avatarUrl","/new-avatar.png"));
        verify(users).update(isNull(),any());verify(users,never()).updateById(any(SysUser.class));
    }
}
