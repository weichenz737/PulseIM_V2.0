package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.common.constant.RedisKeys;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class WalletChangePublisherTest {
    @Test void sendsBothUsersOnlyAfterCommit() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        WalletChangePublisher publisher = new WalletChangePublisher(redis, new ObjectMapper());
        TransactionSynchronizationManager.initSynchronization();
        try {
            publisher.changed(1, 2, 1);
            verifyNoInteractions(redis);
            TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
            verify(redis).convertAndSend(eq(RedisKeys.IM_PUSH_CHANNEL), contains("\"toUserId\":1"));
            verify(redis).convertAndSend(eq(RedisKeys.IM_PUSH_CHANNEL), contains("\"toUserId\":2"));
            verifyNoMoreInteractions(redis);
        } finally { TransactionSynchronizationManager.clearSynchronization(); }
    }

    @Test void rolledBackTransferDoesNotPublishWalletChanges() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        WalletChangePublisher publisher = new WalletChangePublisher(redis, new ObjectMapper());
        TransactionSynchronizationManager.initSynchronization();
        try {
            publisher.changed(1, 2);
            TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
            verifyNoInteractions(redis);
        } finally { TransactionSynchronizationManager.clearSynchronization(); }
    }
}
