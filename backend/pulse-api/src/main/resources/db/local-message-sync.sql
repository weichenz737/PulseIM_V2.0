CREATE TABLE IF NOT EXISTS im_local_sync_outbox (
 id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL, conversation_id BIGINT NOT NULL,
 msg_id TEXT, audience BIGINT[] NOT NULL, recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS im_local_sync_event (
 id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL, conversation_id BIGINT NOT NULL,
 msg_id TEXT, audience BIGINT[] NOT NULL, recorded_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_local_sync_audience ON im_local_sync_event USING GIN(audience);
CREATE INDEX IF NOT EXISTS idx_local_sync_outbox_audience ON im_local_sync_outbox USING GIN(audience);
CREATE OR REPLACE FUNCTION pulse_local_message_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r RECORD; receivers BIGINT[];
BEGIN
 IF TG_OP='UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
 SELECT array_agg(user_id ORDER BY user_id) INTO receivers FROM im_conversation_member WHERE conversation_id=r.conversation_id;
 IF receivers IS NOT NULL THEN
  INSERT INTO im_local_sync_outbox(kind,conversation_id,msg_id,audience)
   VALUES(CASE WHEN TG_OP='DELETE' THEN 'delete' ELSE 'message' END,r.conversation_id,r.msg_id,receivers);
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS pulse_local_message_change ON im_message;
CREATE TRIGGER pulse_local_message_change AFTER INSERT OR UPDATE OR DELETE ON im_message FOR EACH ROW EXECUTE FUNCTION pulse_local_message_change();
CREATE OR REPLACE FUNCTION pulse_local_member_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'unread_count'-'mention_unread') IS NOT DISTINCT FROM (to_jsonb(OLD)-'unread_count'-'mention_unread') THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
 INSERT INTO im_local_sync_outbox(kind,conversation_id,audience) VALUES(CASE WHEN TG_OP='DELETE' THEN 'purge' WHEN TG_OP='INSERT' THEN 'join' ELSE 'conversation' END,r.conversation_id,ARRAY[r.user_id]);
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS pulse_local_member_change ON im_conversation_member;
CREATE TRIGGER pulse_local_member_change AFTER INSERT OR UPDATE OR DELETE ON im_conversation_member FOR EACH ROW EXECUTE FUNCTION pulse_local_member_change();
CREATE OR REPLACE FUNCTION pulse_local_hide_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
 IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
 INSERT INTO im_local_sync_outbox(kind,conversation_id,msg_id,audience) VALUES('message',r.conversation_id,r.msg_id,ARRAY[r.user_id]);
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS pulse_local_hide_change ON im_message_hide;
CREATE TRIGGER pulse_local_hide_change AFTER INSERT OR DELETE ON im_message_hide FOR EACH ROW EXECUTE FUNCTION pulse_local_hide_change();
CREATE OR REPLACE FUNCTION pulse_local_conversation_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receivers BIGINT[];
BEGIN
 IF (to_jsonb(NEW)-'last_msg_time'-'last_msg_preview'-'last_msg_id'-'last_msg_type') IS NOT DISTINCT FROM (to_jsonb(OLD)-'last_msg_time'-'last_msg_preview'-'last_msg_id'-'last_msg_type') THEN RETURN NEW; END IF;
 SELECT array_agg(user_id ORDER BY user_id) INTO receivers FROM im_conversation_member WHERE conversation_id=NEW.id;
 IF receivers IS NOT NULL THEN INSERT INTO im_local_sync_outbox(kind,conversation_id,audience) VALUES('conversation',NEW.id,receivers); END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pulse_local_conversation_change ON im_conversation;
CREATE TRIGGER pulse_local_conversation_change AFTER UPDATE ON im_conversation FOR EACH ROW EXECUTE FUNCTION pulse_local_conversation_change();

ALTER TABLE sys_apns_device ADD COLUMN IF NOT EXISTS local_since TIMESTAMPTZ;
ALTER TABLE sys_apns_device ADD COLUMN IF NOT EXISTS local_mode BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION pulse_local_profile_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.nickname IS NOT DISTINCT FROM OLD.nickname AND NEW.avatar_url IS NOT DISTINCT FROM OLD.avatar_url THEN RETURN NEW; END IF;
 INSERT INTO im_local_sync_outbox(kind,conversation_id,audience)
 SELECT 'conversation',c.id,array_agg(m.user_id ORDER BY m.user_id)
 FROM im_conversation c JOIN im_conversation_member m ON m.conversation_id=c.id
 WHERE c.type=1 AND EXISTS(SELECT 1 FROM im_conversation_member p WHERE p.conversation_id=c.id AND p.user_id=NEW.id)
 GROUP BY c.id;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pulse_local_profile_change ON sys_user;
CREATE TRIGGER pulse_local_profile_change AFTER UPDATE ON sys_user FOR EACH ROW EXECUTE FUNCTION pulse_local_profile_change();
CREATE OR REPLACE FUNCTION pulse_local_friend_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
 IF TG_OP='UPDATE' AND NEW.remark IS NOT DISTINCT FROM OLD.remark AND NEW.tag IS NOT DISTINCT FROM OLD.tag THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
 INSERT INTO im_local_sync_outbox(kind,conversation_id,audience)
 SELECT 'conversation',c.id,ARRAY[r.user_id] FROM im_conversation c
 WHERE c.type=1 AND EXISTS(SELECT 1 FROM im_conversation_member m WHERE m.conversation_id=c.id AND m.user_id=r.user_id)
  AND EXISTS(SELECT 1 FROM im_conversation_member p WHERE p.conversation_id=c.id AND p.user_id=r.friend_id);
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS pulse_local_friend_change ON im_friend;
CREATE TRIGGER pulse_local_friend_change AFTER INSERT OR UPDATE OR DELETE ON im_friend FOR EACH ROW EXECUTE FUNCTION pulse_local_friend_change();
