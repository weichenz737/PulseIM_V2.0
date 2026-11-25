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

/** Survives caller process exits and retries failures without creating duplicate chat records. */
@Service
@Slf4j
@RequiredArgsConstructor
public class CallResultReconciler {
    private final JdbcTemplate jdbc;
    private final SocialService social;
    private final TransactionTemplate transactions;
    private final ObjectMapper json=new ObjectMapper();
    private OffsetDateTime time(Object value) { return value instanceof OffsetDateTime at?at:((java.sql.Timestamp)value).toInstant().atOffset(java.time.ZoneOffset.UTC); }
    @Scheduled(fixedDelay=1000)
    public void reconcile() {
        try {
            transactions.executeWithoutResult(tx->{
                var rows=jdbc.queryForList("SELECT * FROM im_call_session WHERE state='ended' AND NOT record_done AND kind='private' AND ended_at<clock_timestamp()-interval '2 seconds' ORDER BY ended_at LIMIT 50 FOR UPDATE SKIP LOCKED");
                for(var row:rows) {
                    String call=(String)row.get("call_id"); long caller=((Number)row.get("caller_id")).longValue(), cid=((Number)row.get("conversation_id")).longValue();
                    Long callee=jdbc.queryForObject("SELECT user_id FROM im_call_participant WHERE call_id=? LIMIT 1",Long.class,call);
                    if (!Boolean.TRUE.equals(row.get("recovery_capable"))) {
                        Integer existing=jdbc.queryForObject("SELECT count(*) FROM im_call_log WHERE call_id=?",Integer.class,call);
                        if(existing!=null && existing>0) { jdbc.update("UPDATE im_call_session SET record_done=TRUE WHERE call_id=?",call); continue; }
                    }
                    boolean connected=row.get("connected_at")!=null;
                    int duration=connected?(int)Math.max(0,java.time.Duration.between(time(row.get("connected_at")),time(row.get("ended_at"))).getSeconds()):0;
                    String reason=String.valueOf(row.get("reason"));
                    String text=connected?String.format("通话时长 %02d:%02d",duration/60,duration%60):"timeout".equals(reason)?"对方无应答":"rejected".equals(reason)?"对方已拒绝":"busy".equals(reason)?"对方忙线中":"通话已取消";
                    String content;
                    try { content=json.writeValueAsString(Map.of("kind","video".equals(row.get("media_type"))?"video_call":"voice_call","callId",call,"text",text,"reason",reason,"role","caller","connected",connected,"durationSec",duration,"peerUserId",callee)); }
                    catch(Exception e) { throw new IllegalStateException(e); }
                    social.sendMessage(caller,cid,callee,content,"callrec_"+call,null,9);
                    jdbc.update("UPDATE im_call_log SET connected=?,duration_sec=?,reason=?,result_text=? WHERE call_id=?",connected,duration,reason,text,call);
                    jdbc.update("UPDATE im_call_session SET record_done=TRUE WHERE call_id=?",call);
                }
            });
        } catch(Exception e) { log.debug("Call result reconciliation will retry: {}",e.getMessage()); }
    }
}
