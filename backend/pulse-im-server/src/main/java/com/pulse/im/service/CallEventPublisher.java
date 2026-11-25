package com.pulse.im.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.common.call.CallStateService;
import com.pulse.common.constant.RedisKeys;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.LinkedHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class CallEventPublisher {
    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final TransactionTemplate transactions;
    private final CallStateService calls;
    private final ObjectMapper json = new ObjectMapper();
    @Scheduled(fixedDelay=100)
    public void publish() {
        try {
            transactions.executeWithoutResult(tx -> {
                var rows=jdbc.queryForList("SELECT * FROM im_call_event ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED");
                for(var row:rows) {
                    var event=new LinkedHashMap<String,Object>();
                    event.put("event","call"); event.put("toUserId",row.get("user_id"));
                    event.put("deviceId",row.get("device_id")); event.put("capabilityOnly",row.get("capability_only")); event.put("signal",row.get("payload"));
                    try { redis.convertAndSend(RedisKeys.IM_PUSH_CHANNEL,json.writeValueAsString(event)); }
                    catch(Exception e) { throw new IllegalStateException(e); }
                    jdbc.update("DELETE FROM im_call_event WHERE id=?",row.get("id"));
                }
            });
        } catch(Exception e) { log.debug("Call notification retry: {}",e.getMessage()); }
    }
    @Scheduled(fixedDelay=1000)
    public void expire() {
        try { calls.expirePending(); } catch(Exception e) { log.debug("Call expiry retry: {}",e.getMessage()); }
    }
}
