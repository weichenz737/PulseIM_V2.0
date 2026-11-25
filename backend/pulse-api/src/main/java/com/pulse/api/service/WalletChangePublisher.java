package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.common.constant.RedisKeys;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Arrays;
import java.util.Map;

@Service
@RequiredArgsConstructor
@Slf4j
public class WalletChangePublisher {
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public void changed(long... userIds) {
        long[] recipients = Arrays.stream(userIds).distinct().toArray();
        Runnable publish = () -> {
            for (long userId : recipients) {
                try {
                    redis.convertAndSend(RedisKeys.IM_PUSH_CHANNEL, objectMapper.writeValueAsString(Map.of(
                            "event", "wallet_changed", "cmd", "WALLET_CHANGED",
                            "toUserId", userId, "sendTime", System.currentTimeMillis())));
                } catch (Exception error) {
                    log.warn("Cannot publish wallet refresh for user {}", userId, error);
                }
            }
        };
        // Clients must not read a balance/ledger before the transfer commits.
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { publish.run(); }
            });
        } else publish.run();
    }
}
