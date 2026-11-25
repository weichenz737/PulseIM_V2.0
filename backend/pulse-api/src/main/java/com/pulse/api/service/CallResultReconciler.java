package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.OffsetDateTime;
import java.util.Map;

/** A failed historical result must never roll back or starve other ended calls. */
@Service
@Slf4j
@RequiredArgsConstructor
public class CallResultReconciler {
    private final JdbcTemplate jdbc;
    private final SocialService social;
    private final TransactionTemplate transactions;
    private final ObjectMapper json=new ObjectMapper();

    private OffsetDateTime time(Object value) {
        return value instanceof OffsetDateTime at?at:((java.sql.Timestamp)value).toInstant().atOffset(java.time.ZoneOffset.UTC);
    }

    @Scheduled(fixedDelay=1000)
    public void reconcile() {
        try {
            var candidates=jdbc.queryForList("""
                    SELECT call_id FROM im_call_session
                    WHERE state='ended' AND NOT record_done AND kind='private'
                      AND ended_at<clock_timestamp()-interval '2 seconds' AND record_retry_at<=clock_timestamp()
                    ORDER BY record_retry_at,ended_at LIMIT 50
                    """,String.class);
            for(String call:candidates) reconcileOne(call);
        } catch(Exception e) { log.debug("Call result scan will retry: {}",e.getClass().getSimpleName()); }
    }

    private void reconcileOne(String call) {
        try {
            transactions.executeWithoutResult(tx->{
                var rows=jdbc.queryForList("""
                        SELECT * FROM im_call_session WHERE call_id=? AND state='ended' AND NOT record_done
                          AND record_retry_at<=clock_timestamp() FOR UPDATE SKIP LOCKED
                        """,call);
                if(rows.isEmpty()) return;
                var row=rows.get(0);
                if(!Boolean.TRUE.equals(row.get("recovery_capable"))) {
                    Integer existing=jdbc.queryForObject("SELECT count(*) FROM im_call_log WHERE call_id=?",Integer.class,call);
                    if(existing!=null && existing>0) { complete(call); return; }
                }
                Long callee=jdbc.queryForObject("SELECT user_id FROM im_call_participant WHERE call_id=? LIMIT 1",Long.class,call);
                boolean connected=row.get("connected_at")!=null;
                int duration=connected?(int)Math.max(0,java.time.Duration.between(time(row.get("connected_at")),time(row.get("ended_at"))).getSeconds()):0;
                String reason=String.valueOf(row.get("reason"));
                String text=connected?String.format("通话时长 %02d:%02d",duration/60,duration%60):"timeout".equals(reason)?"对方无应答":"rejected".equals(reason)?"对方已拒绝":"busy".equals(reason)?"对方忙线中":"通话已取消";
                String content;
                try { content=json.writeValueAsString(Map.of("kind","video".equals(row.get("media_type"))?"video_call":"voice_call","callId",call,"text",text,"reason",reason,"role","caller","connected",connected,"durationSec",duration,"peerUserId",callee)); }
                catch(Exception e) { throw new IllegalStateException(e); }
                social.recordCallResult(call,content);
                jdbc.update("UPDATE im_call_log SET connected=?,duration_sec=?,reason=?,result_text=? WHERE call_id=?",connected,duration,reason,text,call);
                complete(call);
            });
        } catch(Exception e) {
            try {
                jdbc.update("""
                        UPDATE im_call_session SET record_attempts=record_attempts+1,
                          record_retry_at=clock_timestamp()+interval '5 seconds'*LEAST(12,record_attempts+1),record_last_error=?
                        WHERE call_id=? AND NOT record_done
                        """,e.getClass().getSimpleName(),call);
            } catch(Exception retryError) { log.debug("Call result retry scheduling failed callId={}",call); }
            log.warn("Call result deferred callId={} error={}",call,e.getClass().getSimpleName());
        }
    }

    private void complete(String call) {
        jdbc.update("UPDATE im_call_session SET record_done=TRUE,record_last_error=NULL WHERE call_id=?",call);
    }
}
