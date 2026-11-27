package com.pulse.api.service;

import com.pulse.api.vo.ConversationVO;
import com.pulse.api.vo.MessageVO;
import com.pulse.common.exception.BizException;
import java.time.OffsetDateTime;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
@RequiredArgsConstructor
public class LocalMessageSyncService {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final SocialService social;
    private final ConversationService conversations;
    private final FileTransferAssistantService fileTransferAssistant;
    public record Start(String cursor, String since) {}
    public record Change(String seq, String kind, String conversationId, String msgId, MessageVO message, boolean historical) {}
    public record Batch(String cursor, boolean hasMore, List<Change> changes, List<ConversationVO> conversations,
                        List<String> removedConversations, Map<String, String> readThrough) {}

    /** Publish committed outbox rows only. A single short transaction assigns stream order,
     * so concurrent message transactions cannot create a late-commit hole in device cursors. */
    private volatile boolean applicationReady;
    @org.springframework.context.event.EventListener(org.springframework.boot.context.event.ApplicationReadyEvent.class)
    public void ready() { applicationReady=true; }
    @Scheduled(fixedDelay = 1000)
    public void publishScheduled() { if (applicationReady) publishPending(); }
    public void publishPending() {
        transactions.executeWithoutResult(status -> {
            Boolean locked = jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(7041155021)", Boolean.class);
            if (!Boolean.TRUE.equals(locked)) return;
            jdbc.update("""
                WITH picked AS (
                    SELECT * FROM im_local_sync_outbox ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED
                ), published AS (
                    INSERT INTO im_local_sync_event(kind,conversation_id,msg_id,audience,recorded_at)
                    SELECT kind,conversation_id,msg_id,audience,recorded_at FROM picked ORDER BY id RETURNING id
                ) DELETE FROM im_local_sync_outbox WHERE id IN (SELECT id FROM picked)
                """);
        });
    }

    public Start start() {
        publishPending();
        return jdbc.queryForObject("SELECT COALESCE(MAX(id),0) cursor, clock_timestamp() since FROM im_local_sync_event",
                (rs, row) -> new Start(rs.getString("cursor"), rs.getObject("since", OffsetDateTime.class).toString()));
    }

    public record Onboarding(List<ConversationVO> conversations, List<MessageVO> messages,
                             Map<String, String> readThrough) {}

    /** Only built-in onboarding content predates device activation automatically.
     * Ordinary history still requires an explicit restore. */
    public Onboarding onboarding(Long userId) {
        fileTransferAssistant.ensureForUser(userId);
        List<Map<String, Object>> greetings = jdbc.queryForList("""
            SELECT x.conversation_id, x.msg_id
            FROM im_conversation_member m JOIN im_message x ON x.conversation_id=m.conversation_id
            WHERE m.user_id=? AND NOT COALESCE(m.hidden,false)
              AND x.client_msg_id='default_friend_greeting_' || x.from_user_id || '_' || m.user_id
            """, userId);
        Set<Long> ids = new LinkedHashSet<>(jdbc.query("""
            SELECT m.conversation_id FROM im_conversation_member m
            JOIN sys_user peer ON peer.id=m.peer_user_id AND peer.file_transfer_assistant=TRUE
            WHERE m.user_id=? AND NOT COALESCE(m.hidden,false)
            """, (rs, n) -> rs.getLong(1), userId));
        Map<Long, List<String>> byConversation = new LinkedHashMap<>();
        greetings.forEach(row -> byConversation.computeIfAbsent(((Number) row.get("conversation_id")).longValue(),
                ignored -> new ArrayList<>()).add(String.valueOf(row.get("msg_id"))));
        List<MessageVO> messages = new ArrayList<>();
        byConversation.forEach((cid, mids) -> {
            try {
                var visible = social.getMessages(userId, cid, mids).values();
                if (!visible.isEmpty()) { ids.add(cid); messages.addAll(visible); }
            } catch (BizException unavailable) { /* removed memberships cannot restore content */ }
        });
        List<ConversationVO> metadata = conversations.listLocalSync(userId, new ArrayList<>(ids));
        Set<Long> visibleIds = new HashSet<>();
        metadata.forEach(item -> visibleIds.add(item.getId()));
        messages.removeIf(message -> !visibleIds.contains(message.getConversationId()));
        Map<String, String> readThrough = new HashMap<>();
        if (!ids.isEmpty()) {
            String placeholders = String.join(",", Collections.nCopies(ids.size(), "?"));
            List<Object> params = new ArrayList<>(); params.add(userId); params.addAll(ids);
            jdbc.query("SELECT m.conversation_id,GREATEST(m.last_read_at,r.send_time) FROM im_conversation_member m "
                    + "LEFT JOIN im_message r ON r.conversation_id=m.conversation_id AND r.msg_id=m.last_read_msg_id "
                    + "WHERE m.user_id=? AND m.conversation_id IN (" + placeholders + ")", rs -> {
                var at = rs.getObject(2, OffsetDateTime.class);
                if (at != null) readThrough.put(rs.getString(1), at.toString());
            }, params.toArray());
        }
        return new Onboarding(metadata, messages, readThrough);
    }

    private record Row(long id, String kind, long cid, String mid) {}
    public Batch batch(Long userId, long cursor, OffsetDateTime since, int limit) {
        if (cursor < 0 || since == null || since.isAfter(OffsetDateTime.now().plusMinutes(1))) throw new BizException("无效的同步位置");
        publishPending();
        int size = Math.min(200, Math.max(1, limit));
        long high = jdbc.queryForObject("SELECT COALESCE(MAX(id),0) FROM im_local_sync_event", Long.class);
        List<Row> rows = jdbc.query("""
            SELECT id,kind,conversation_id,msg_id FROM im_local_sync_event
            WHERE id>? AND id<=? AND recorded_at>=? AND audience @> ARRAY[?]::bigint[]
            ORDER BY id LIMIT ?
            """, (rs, n) -> new Row(rs.getLong(1),rs.getString(2),rs.getLong(3),rs.getString(4)),cursor,high,since,userId,size);
        List<Change> changes = new ArrayList<>();
        Set<Long> ids = new LinkedHashSet<>();
        Map<String,MessageVO> resolved=new HashMap<>();
        Map<Long,Set<String>> byConversation=new LinkedHashMap<>();
        for(Row row:rows) if("message".equals(row.kind()) && row.mid()!=null) byConversation.computeIfAbsent(row.cid(),ignored->new LinkedHashSet<>()).add(row.mid());
        byConversation.forEach((cid,mids)->{
            try { social.getMessages(userId,cid,mids).forEach((mid,message)->resolved.put(cid+":"+mid,message)); }
            catch(BizException unavailable) { /* removed memberships never restore messages */ }
        });
        for (Row row : rows) {
            ids.add(row.cid());
            MessageVO message = null;
            String kind = row.kind();
            if ("message".equals(kind) && row.mid()!=null) {
                String key = row.cid()+":"+row.mid();
                message=resolved.get(key);
                if (message==null) kind="delete";
            }
            changes.add(new Change(Long.toString(row.id()),kind,Long.toString(row.cid()),row.mid(),message,
                    message!=null && message.getCreatedAt()!=null && message.getCreatedAt().isBefore(since)));
        }
        List<ConversationVO> metadata = conversations.listLocalSync(userId,new ArrayList<>(ids));
        Set<Long> present = new HashSet<>();
        metadata.forEach(item -> present.add(item.getId()));
        List<String> removed = ids.stream().filter(id -> !present.contains(id)).map(Object::toString).toList();
        Map<String,String> readThrough = new HashMap<>();
        if (!ids.isEmpty()) {
            String placeholders=String.join(",",Collections.nCopies(ids.size(),"?"));
            List<Object> params=new ArrayList<>(); params.add(userId); params.addAll(ids);
            jdbc.query("SELECT m.conversation_id,r.send_time FROM im_conversation_member m LEFT JOIN im_message r ON r.conversation_id=m.conversation_id AND r.msg_id=m.last_read_msg_id WHERE m.user_id=? AND m.conversation_id IN ("+placeholders+")",
                    rs -> { var at=rs.getObject(2,OffsetDateTime.class); if(at!=null) readThrough.put(rs.getString(1),at.toString()); },params.toArray());
        }
        boolean pending=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM im_local_sync_outbox WHERE recorded_at>=? AND audience @> ARRAY[?]::bigint[])",Boolean.class,since,userId));
        long next = rows.size()==size ? rows.get(rows.size()-1).id() : Math.max(cursor,high);
        return new Batch(Long.toString(next),rows.size()==size || pending,changes,metadata,removed,readThrough);
    }

    public List<ConversationVO> metadata(Long userId, Long cid) {
        return conversations.listLocalSync(userId,List.of(cid));
    }

    public record History(List<MessageVO> messages, String cursor, boolean hasMore) {}
    public History history(Long userId, Long cid, OffsetDateTime since, Long before, int limit) {
        // getMessage below also applies member, group-history, hidden and expiration policies.
        Integer member=jdbc.queryForObject("SELECT count(*) FROM im_conversation_member WHERE user_id=? AND conversation_id=?",Integer.class,userId,cid);
        if (member==null || member==0) throw new BizException("无法查看该会话");
        int size=Math.min(100,Math.max(1,limit));
        List<Map<String,Object>> rows=jdbc.queryForList("SELECT id,msg_id FROM im_message WHERE conversation_id=? AND send_time<? AND id<? ORDER BY id DESC LIMIT ?",cid,since,before==null?Long.MAX_VALUE:before,size);
        var resolved=social.getMessages(userId,cid,rows.stream().map(row->String.valueOf(row.get("msg_id"))).toList());
        List<MessageVO> messages=rows.stream().map(row->resolved.get(String.valueOf(row.get("msg_id")))).filter(Objects::nonNull).toList();
        String next=rows.isEmpty()?String.valueOf(before==null?Long.MAX_VALUE:before):String.valueOf(rows.get(rows.size()-1).get("id"));
        return new History(messages,next,rows.size()==size);
    }

    /** Background notifications share the device's activation boundary, excluding old unread history. */
    public List<ConversationVO> notifications(Long userId, OffsetDateTime since) {
        List<Map<String,Object>> rows=jdbc.queryForList("""
            SELECT m.conversation_id,count(*) unread FROM im_conversation_member m
            JOIN im_conversation c ON c.id=m.conversation_id
            JOIN im_message x ON x.conversation_id=m.conversation_id
            WHERE m.user_id=? AND NOT COALESCE(m.hidden,false) AND x.from_user_id<>m.user_id
              AND x.send_time>=? AND x.send_time>COALESCE(m.last_read_at,'-infinity'::timestamptz)
              AND (c.type<>2 OR m.joined_at IS NULL OR x.send_time>=m.joined_at)
              AND NOT COALESCE(x.recalled,false)
              AND (x.burn_expires_at IS NULL OR x.burn_expires_at>NOW())
              AND (x.auto_delete_expires_at IS NULL OR x.auto_delete_expires_at>NOW())
              AND NOT EXISTS(SELECT 1 FROM im_message_hide h WHERE h.user_id=m.user_id AND h.msg_id=x.msg_id)
            GROUP BY m.conversation_id ORDER BY m.conversation_id LIMIT 200
            """,userId,since);
        Map<Long,Integer> counts=new HashMap<>();
        rows.forEach(row -> counts.put(((Number)row.get("conversation_id")).longValue(),((Number)row.get("unread")).intValue()));
        List<ConversationVO> result=conversations.listLocalSync(userId,new ArrayList<>(counts.keySet()));
        result.forEach(item -> item.setUnreadCount(counts.getOrDefault(item.getId(),0)));
        return result;
    }
}
