package com.pulse.common.call;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pulse.common.exception.BizException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import java.time.OffsetDateTime;
import java.util.*;

/** PostgreSQL is the authority. Every transition and notification is committed together. */
public class CallStateService {
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(CallStateService.class);
    private final JdbcTemplate jdbc;
    private final ObjectMapper json = new ObjectMapper();
    public CallStateService(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    private long id(ObjectNode n,String key) { try { return Long.parseLong(n.path(key).asText("0")); } catch(Exception e) { return 0; } }
    private long number(Map<String,Object> r,String k) { return ((Number)r.get(k)).longValue(); }
    private String text(Map<String,Object> r,String k) { return Objects.toString(r.get(k),""); }
    private OffsetDateTime time(Map<String,Object> row,String key) {
        Object value=row.get(key);
        return value instanceof OffsetDateTime at?at:((java.sql.Timestamp)value).toInstant().atOffset(java.time.ZoneOffset.UTC);
    }
    private OffsetDateTime now() { return jdbc.queryForObject("SELECT clock_timestamp()",OffsetDateTime.class); }
    private ObjectNode parse(String s) { try { return (ObjectNode)json.readTree(s); } catch(Exception e) { throw new IllegalStateException(e); } }
    private void lock(String call) { jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,7041155030))",Object.class,call); }
    private Map<String,Object> room(String call) {
        var rows=jdbc.queryForList("SELECT * FROM im_call_session WHERE call_id=? FOR UPDATE",call);
        return rows.isEmpty()?null:rows.get(0);
    }
    private Map<String,Object> member(String call,long uid) {
        var rows=jdbc.queryForList("SELECT * FROM im_call_participant WHERE call_id=? AND user_id=?",call,uid);
        return rows.isEmpty()?null:rows.get(0);
    }
    private void requireMember(long cid,long uid) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM im_conversation_member WHERE conversation_id=? AND user_id=?)",Boolean.class,cid,uid))) throw new BizException("不属于该会话");
    }
    private long conversation(ObjectNode n,long from,long to,boolean group) {
        long cid=id(n,"conversationId");
        if (!group && cid==0) {
            // Same pair lock is shared with HTTP private conversation creation.
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,7041155031))",Object.class,Math.min(from,to)+":"+Math.max(from,to));
            var existing=jdbc.queryForList("SELECT c.id FROM im_conversation c JOIN im_conversation_member a ON a.conversation_id=c.id AND a.user_id=? JOIN im_conversation_member b ON b.conversation_id=c.id AND b.user_id=? WHERE c.type=1 ORDER BY c.id LIMIT 1",from,to);
            if (!existing.isEmpty()) cid=number(existing.get(0),"id");
            else {
                cid=jdbc.queryForObject("INSERT INTO im_conversation(type) VALUES(1) RETURNING id",Long.class);
                jdbc.update("INSERT INTO im_conversation_member(conversation_id,user_id,peer_user_id) VALUES(?,?,?),(?,?,?)",cid,from,to,cid,to,from);
            }
        }
        if (!group && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM im_friend WHERE user_id=? AND friend_id=?)",Boolean.class,from,to))) throw new BizException("对方不是你好友");
        if (!group && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM im_user_block WHERE (user_id=? AND blocked_user_id=?) OR (user_id=? AND blocked_user_id=?))",Boolean.class,from,to,to,from))) throw new BizException("无法呼叫该用户");
        requireMember(cid,from); requireMember(cid,to);
        Integer type=jdbc.queryForObject("SELECT type FROM im_conversation WHERE id=?",Integer.class,cid);
        if (!Objects.equals(type,group?2:1)) throw new BizException("通话会话类型错误");
        return cid;
    }
    private void enqueue(long user,String device,boolean capability,ObjectNode signal) {
        ObjectNode out=signal.deepCopy(); out.put("toUserId",Long.toString(user));
        jdbc.update("INSERT INTO im_call_event(user_id,device_id,capability_only,payload) VALUES(?,?,?,?)",user,device,capability,out.toString());
    }
    private ObjectNode state(Map<String,Object> r, long user) {
        var p=member(text(r,"call_id"),user);
        ObjectNode n=json.createObjectNode(); n.put("cmd","CALL_STATE"); n.put("callId",text(r,"call_id"));
        n.put("fromUserId",text(r,"caller_id")); n.put("version",number(r,"version"));
        n.put("state",p==null?text(r,"state"):"ended".equals(text(r,"state"))?"ended":text(p,"state"));
        n.put("deviceId",p==null?text(r,"caller_device"):text(p,"device_id")); n.put("group","group".equals(text(r,"kind")));
        n.put("serverNow",now().toString()); n.put("reason",text(r,"reason")); return n;
    }
    private void changed(String call) {
        jdbc.update("UPDATE im_call_session SET version=version+1 WHERE call_id=?",call);
        var r=room(call);
        var users=new HashSet<Long>(); users.add(number(r,"caller_id"));
        jdbc.queryForList("SELECT user_id FROM im_call_participant WHERE call_id=?",call).forEach(p->users.add(number(p,"user_id")));
        for(long user:users) enqueue(user,null,true,state(r,user));
    }
    private void finish(String call,String reason) {
        jdbc.update("UPDATE im_call_session SET state='ended',ended_at=clock_timestamp(),reason=? WHERE call_id=? AND state<>'ended'",reason,call);
        jdbc.update("UPDATE im_call_participant SET state='ended' WHERE call_id=?",call);
        changed(call);
        var r=room(call);
        log.info("CALL ended callId={} version={} reason={}",call,number(r,"version"),reason);
        ObjectNode end=json.createObjectNode(); end.put("cmd","group".equals(text(r,"kind"))?"CALL_GROUP_END":"CALL_HANGUP");
        end.put("callId",call); end.put("fromUserId",text(r,"caller_id")); end.put("version",number(r,"version")); end.put("reason",reason);
        enqueue(number(r,"caller_id"),null,false,end);
        for(var p:jdbc.queryForList("SELECT user_id FROM im_call_participant WHERE call_id=?",call)) enqueue(number(p,"user_id"),null,false,end);
    }
    private void repairGroupMembership(String call,Map<String,Object> r) {
        long cid=number(r,"conversation_id"),oldHost=number(r,"host_id");
        var removed=jdbc.queryForList("""
                UPDATE im_call_participant p SET state='left'
                WHERE p.call_id=? AND p.state IN ('invited','accepted')
                  AND NOT EXISTS(SELECT 1 FROM im_conversation_member m WHERE m.conversation_id=? AND m.user_id=p.user_id)
                RETURNING user_id
                """,call,cid);
        if(removed.isEmpty()) return;
        var active=jdbc.queryForList("""
                SELECT p.user_id FROM im_call_participant p JOIN im_conversation_member m
                  ON m.conversation_id=? AND m.user_id=p.user_id
                WHERE p.call_id=? AND p.state='accepted' ORDER BY p.user_id
                """,cid,call);
        if(active.isEmpty()) { finish(call,"hangup"); return; }
        boolean hostRemoved=removed.stream().anyMatch(row->number(row,"user_id")==oldHost);
        long host=hostRemoved?number(active.get(0),"user_id"):oldHost;
        if(hostRemoved) jdbc.update("UPDATE im_call_session SET host_id=? WHERE call_id=?",host,call);
        changed(call);var current=room(call);
        var recipients=jdbc.queryForList("SELECT user_id FROM im_call_participant WHERE call_id=?",call);
        for(var removedMember:removed) {
            long user=number(removedMember,"user_id");
            var left=json.createObjectNode();left.put("cmd","CALL_GROUP_LEAVE");left.put("callId",call);
            left.put("fromUserId",Long.toString(user));left.put("newHostId",Long.toString(host));
            left.put("wasHost",user==oldHost);left.put("version",number(current,"version"));left.put("reason","membership_removed");
            for(var recipient:recipients) if(number(recipient,"user_id")!=user) enqueue(number(recipient,"user_id"),null,false,left);
        }
    }

    private void expire(String call) {
        var r=room(call); if(r==null || "ended".equals(text(r,"state"))) return;
        OffsetDateTime time=now();
        if (!"group".equals(text(r,"kind"))) {
            String st=text(r,"state");
            if (("pending".equals(st) && !time.isBefore(time(r,"expires_at"))) ||
                ("accepted".equals(st) && Boolean.TRUE.equals(r.get("recovery_capable")) && !time.isBefore(time(r,"negotiation_expires_at")))) finish(call,"timeout");
        } else {
            repairGroupMembership(call,r);
            if ("ended".equals(text(room(call),"state"))) return;
            var expired=jdbc.queryForList("UPDATE im_call_participant SET state='expired' WHERE call_id=? AND state='invited' AND expires_at<=clock_timestamp() RETURNING user_id",call);
            if(!expired.isEmpty()) changed(call);
        }
    }
    /** Returns false when this transition was rejected. SDP is never accepted from a losing device. */
    @Transactional
    public boolean signal(long from,String device,ObjectNode n) {
        String call=n.path("callId").asText(""); String cmd=n.path("cmd").asText(""); long to=id(n,"toUserId");
        if(call.isBlank() || call.length()>64 || device==null || device.isBlank()) throw new BizException("无效通话标识");
        lock(call); expire(call); var r=room(call);
        boolean invite=cmd.equals("CALL_INVITE") || cmd.equals("CALL_GROUP_INVITE");
        boolean group=cmd.startsWith("CALL_GROUP_");
        Set<String> allowed=Set.of("CALL_INVITE","CALL_RINGING","CALL_ACCEPT","CALL_REJECT","CALL_BUSY","CALL_OFFER","CALL_ANSWER","CALL_ICE","CALL_HANGUP","CALL_CONNECTED","CALL_GROUP_INVITE","CALL_GROUP_RINGING","CALL_GROUP_JOIN","CALL_GROUP_MEMBER_JOINED","CALL_GROUP_OFFER","CALL_GROUP_ANSWER","CALL_GROUP_ICE","CALL_GROUP_LEAVE","CALL_GROUP_END");
        if(!allowed.contains(cmd)) return false;
        if(invite) {
            long cid=conversation(n,from,to,group);
            if(r==null) {
                jdbc.update("INSERT INTO im_call_session(call_id,conversation_id,kind,caller_id,host_id,caller_device,media_type,expires_at) VALUES(?,?,?,?,?,?,?,clock_timestamp()+interval '45 seconds')",call,cid,group?"group":"private",from,from,device,"video".equals(n.path("mediaType").asText())?"video":"audio");
                jdbc.update("UPDATE im_call_session SET recovery_capable=? WHERE call_id=?",n.path("recoveryCapable").asBoolean(false),call);
                r=room(call);
                if(group) jdbc.update("INSERT INTO im_call_participant(call_id,user_id,inviter_id,state,device_id,expires_at,payload) VALUES(?,?,?,'accepted',?,clock_timestamp(),'{}')",call,from,from,device);
            }
            if(number(r,"conversation_id")!=cid || !text(r,"kind").equals(group?"group":"private")) throw new BizException("通话标识已使用");
            if("ended".equals(text(r,"state"))) { enqueue(from,device,true,state(r,from)); return false; }
            if(group) {
                var host=member(call,from);
                if(host==null || !"accepted".equals(text(host,"state")) || !device.equals(text(host,"device_id"))) throw new BizException("尚未加入群通话");
            } else if(number(r,"caller_id")!=from || !device.equals(text(r,"caller_device")) || !"pending".equals(text(r,"state"))) return false;
            var profiles=jdbc.queryForList("SELECT nickname,avatar_url FROM sys_user WHERE id=?",from);
            if(!profiles.isEmpty()) { n.put("fromNickname",text(profiles.get(0),"nickname")); n.put("fromAvatarUrl",text(profiles.get(0),"avatar_url")); }
            n.put("mediaType",text(r,"media_type"));
            n.put("conversationId",Long.toString(cid));
            jdbc.update("INSERT INTO im_call_participant(call_id,user_id,inviter_id,expires_at,payload) VALUES(?,?,?,CASE WHEN ? THEN clock_timestamp()+interval '45 seconds' ELSE ? END,?) ON CONFLICT(call_id,user_id) DO NOTHING",call,to,from,group,r.get("expires_at"),n.toString());
            var p=member(call,to);
            if(!"invited".equals(text(p,"state"))) return false;
            n.put("expiresAt",time(p,"expires_at").toString());
        } else {
            if(r==null) return false;
            if(group != "group".equals(text(r,"kind"))) return false;
            var p=member(call,from);
            boolean caller=number(r,"caller_id")==from;
            if(!caller && p==null) throw new BizException("不属于该通话");
            if("ended".equals(text(r,"state"))) { enqueue(from,device,true,state(r,from)); return false; }
            if(!group && (caller?member(call,to)==null:number(r,"caller_id")!=to)) throw new BizException("通话接收人错误");
            if(group) {
                // Ending a room or leaving it does not depend on the addressed peer still being a member.
                if(!cmd.equals("CALL_GROUP_LEAVE")) requireMember(number(r,"conversation_id"),from);
                if(!cmd.equals("CALL_GROUP_LEAVE") && !cmd.equals("CALL_GROUP_END")) requireMember(number(r,"conversation_id"),to);
            }
            if(cmd.equals("CALL_ACCEPT") || cmd.equals("CALL_GROUP_JOIN")) {
                if(p==null || "expired".equals(text(p,"state")) || "left".equals(text(p,"state"))) return false;
                if("accepted".equals(text(p,"state")) && !device.equals(text(p,"device_id"))) { enqueue(from,device,true,state(r,from)); return false; }
                if("invited".equals(text(p,"state"))) {
                    jdbc.update("UPDATE im_call_participant SET state='accepted',device_id=? WHERE call_id=? AND user_id=?",device,call,from);
                    jdbc.update("UPDATE im_call_session SET state='accepted',negotiation_expires_at=clock_timestamp()+interval '30 seconds' WHERE call_id=? AND state='pending'",call);
                    jdbc.update("UPDATE im_call_session SET recovery_capable=recovery_capable OR ? WHERE call_id=?",n.path("recoveryCapable").asBoolean(false),call);
                    changed(call); r=room(call);
                }
            } else if(cmd.equals("CALL_REJECT") || cmd.equals("CALL_BUSY")) {
                if(p==null || !("invited".equals(text(p,"state")) || (cmd.equals("CALL_REJECT") && "accepted".equals(text(p,"state")) && device.equals(text(p,"device_id"))))) return false;
                finish(call,cmd.equals("CALL_BUSY")?"busy":"rejected"); r=room(call);
            } else if(cmd.equals("CALL_HANGUP")) {
                if(caller?!device.equals(text(r,"caller_device")):p==null || !device.equals(text(p,"device_id"))) return false;
                finish(call,"hangup"); r=room(call);
            } else if(cmd.equals("CALL_GROUP_END")) {
                if(number(r,"host_id")!=from || p==null || !device.equals(text(p,"device_id"))) return false;
                finish(call,"hangup"); r=room(call);
            } else if(cmd.equals("CALL_GROUP_LEAVE")) {
                if(p==null || !("invited".equals(text(p,"state")) || "accepted".equals(text(p,"state")))) return false;
                if("accepted".equals(text(p,"state")) && !device.equals(text(p,"device_id"))) return false;
                boolean wasHost=number(r,"host_id")==from;
                jdbc.update("UPDATE im_call_participant SET state='left' WHERE call_id=? AND user_id=?",call,from);
                var active=jdbc.queryForList("SELECT p.user_id FROM im_call_participant p JOIN im_conversation_member m ON m.user_id=p.user_id AND m.conversation_id=? WHERE p.call_id=? AND p.state='accepted' ORDER BY p.user_id",number(r,"conversation_id"),call);
                if(active.isEmpty()) finish(call,"hangup");
                else if(wasHost) jdbc.update("UPDATE im_call_session SET host_id=? WHERE call_id=?",active.get(0).get("user_id"),call);
                changed(call); r=room(call);
                n.put("newHostId",text(r,"host_id")); n.put("wasHost",wasHost);
                n.put("version",number(r,"version")); n.put("serverNow",now().toString()); n.put("fromUserId",Long.toString(from));
                for(var peer:jdbc.queryForList("SELECT user_id FROM im_call_participant WHERE call_id=? AND user_id<>?",call,from)) enqueue(number(peer,"user_id"),null,false,n);
                return true;
            } else if(cmd.equals("CALL_RINGING") || cmd.equals("CALL_GROUP_RINGING")) {
                if(p==null || !"invited".equals(text(p,"state"))) return false;
            } else {
                if(group ? p==null || !"accepted".equals(text(p,"state")) || !device.equals(text(p,"device_id")) :
                    caller?!device.equals(text(r,"caller_device")) || "pending".equals(text(r,"state")):p==null || !"accepted".equals(text(p,"state")) || !device.equals(text(p,"device_id"))) return false;
                if(group) {
                    var target=member(call,to);
                    if(target==null || !"accepted".equals(text(target,"state"))) return false;
                }
                if(cmd.equals("CALL_CONNECTED") && !group && !"connected".equals(text(r,"state"))) {
                    jdbc.update("UPDATE im_call_session SET state='connected',connected_at=clock_timestamp() WHERE call_id=?",call); changed(call); log.info("CALL media-connected callId={} actor={}",call,from); return true;
                }
            }
        }
        if(cmd.equals("CALL_CONNECTED")) return true;
        n.put("version",number(r,"version")); n.put("serverNow",now().toString()); n.put("fromUserId",Long.toString(from));
        String targetDevice=null;
        if(!invite && !cmd.endsWith("RINGING") && !cmd.endsWith("HANGUP") && !cmd.endsWith("REJECT") && !cmd.endsWith("END") && !cmd.endsWith("LEAVE")) {
            var target=member(call,to);
            targetDevice=number(r,"caller_id")==to && !group?text(r,"caller_device"):target==null?null:text(target,"device_id");
            if(targetDevice!=null && targetDevice.isBlank()) return false;
        }
        enqueue(to,targetDevice,false,n);
        if(invite || cmd.endsWith("ACCEPT") || cmd.endsWith("JOIN")) log.info("CALL transition callId={} cmd={} actor={} version={} state={}",call,cmd,from,number(r,"version"),text(r,"state"));
        return true;
    }
    @Transactional
    public Map<String,Object> pending(long user) {
        var rows=jdbc.queryForList("SELECT s.call_id FROM im_call_session s WHERE (s.caller_id=? OR EXISTS(SELECT 1 FROM im_call_participant p WHERE p.call_id=s.call_id AND p.user_id=?)) AND (s.state<>'ended' OR s.ended_at>clock_timestamp()-interval '120 seconds') ORDER BY s.created_at DESC LIMIT 200",user,user);
        rows.sort(java.util.Comparator.comparing(row -> text(row,"call_id")));
        List<ObjectNode> invitations=new ArrayList<>();
        List<ObjectNode> states=new ArrayList<>();
        for(var row:rows) {
            String call=text(row,"call_id"); lock(call); expire(call); var r=room(call); var p=member(call,user);
            if(p!=null && "invited".equals(text(p,"state"))) {
                boolean isMember=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM im_conversation_member WHERE conversation_id=? AND user_id=?)",Boolean.class,number(r,"conversation_id"),user));
                if(!isMember) { jdbc.update("UPDATE im_call_participant SET state='left' WHERE call_id=? AND user_id=?",call,user); changed(call); r=room(call); p=member(call,user); }
            }
            states.add(state(r,user));
            if(p==null || !"invited".equals(text(p,"state")) || "ended".equals(text(r,"state"))) continue;
            ObjectNode n=parse(text(p,"payload"));
            long inviter="group".equals(text(r,"kind"))?number(r,"host_id"):number(r,"caller_id");
            var profiles=jdbc.queryForList("SELECT nickname,avatar_url FROM sys_user WHERE id=?",inviter);
            if(profiles.isEmpty()) continue;
            n.put("fromUserId",Long.toString(inviter)); n.put("fromNickname",text(profiles.get(0),"nickname")); n.put("fromAvatarUrl",text(profiles.get(0),"avatar_url"));
            if("group".equals(text(r,"kind"))) {
                var members=jdbc.queryForList("SELECT p.user_id::text AS \"userId\",u.nickname,u.avatar_url AS \"avatarUrl\" FROM im_call_participant p JOIN sys_user u ON u.id=p.user_id WHERE p.call_id=? AND p.state='accepted'",call);
                n.set("members",json.valueToTree(members));
            }
            n.put("version",number(r,"version")); n.put("expiresAt",time(p,"expires_at").toString()); n.put("serverNow",now().toString()); invitations.add(n);
        }
        if(!invitations.isEmpty()) log.info("CALL pending actor={} invitations={}",user,invitations.size());
        return Map.of("serverNow",now().toString(),"invitations",invitations,"states",states);
    }
    @Transactional
    public void expirePending() {
        for(var row:jdbc.queryForList("SELECT s.call_id FROM im_call_session s WHERE (kind='private' AND ((state='pending' AND expires_at<=clock_timestamp()) OR (state='accepted' AND recovery_capable AND negotiation_expires_at<=clock_timestamp()))) OR (kind='group' AND state<>'ended' AND EXISTS(SELECT 1 FROM im_call_participant p WHERE p.call_id=s.call_id AND ((p.state='invited' AND p.expires_at<=clock_timestamp()) OR (p.state IN ('invited','accepted') AND NOT EXISTS(SELECT 1 FROM im_conversation_member m WHERE m.conversation_id=s.conversation_id AND m.user_id=p.user_id))))) ORDER BY s.call_id LIMIT 500")) {
            String call=text(row,"call_id"); lock(call); expire(call);
        }
    }
}
