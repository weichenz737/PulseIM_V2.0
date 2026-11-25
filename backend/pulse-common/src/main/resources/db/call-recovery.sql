CREATE TABLE IF NOT EXISTS im_call_session (
 call_id VARCHAR(64) PRIMARY KEY, conversation_id BIGINT NOT NULL REFERENCES im_conversation(id) ON DELETE CASCADE,
 kind VARCHAR(16) NOT NULL, caller_id BIGINT NOT NULL, host_id BIGINT NOT NULL, caller_device VARCHAR(128) NOT NULL,
 media_type VARCHAR(8) NOT NULL, state VARCHAR(16) NOT NULL DEFAULT 'pending', version BIGINT NOT NULL DEFAULT 1,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), expires_at TIMESTAMPTZ NOT NULL,
 negotiation_expires_at TIMESTAMPTZ, connected_at TIMESTAMPTZ, ended_at TIMESTAMPTZ, reason VARCHAR(32), recovery_capable BOOLEAN NOT NULL DEFAULT FALSE, record_done BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS im_call_participant (
 call_id VARCHAR(64) NOT NULL REFERENCES im_call_session(call_id) ON DELETE CASCADE, user_id BIGINT NOT NULL,
 inviter_id BIGINT NOT NULL, state VARCHAR(16) NOT NULL DEFAULT 'invited', device_id VARCHAR(128),
 expires_at TIMESTAMPTZ NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(call_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_call_pending_user ON im_call_participant(user_id,expires_at) WHERE state='invited';
CREATE TABLE IF NOT EXISTS im_call_event (
 id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, device_id VARCHAR(128), capability_only BOOLEAN NOT NULL DEFAULT FALSE,
 payload TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS wallet_operation_request (
 user_id BIGINT NOT NULL, kind VARCHAR(16) NOT NULL, request_id UUID NOT NULL, fingerprint TEXT NOT NULL,
 result TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(user_id,kind,request_id)
);
-- Abort rather than silently deleting production history if old duplicates exist.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM im_message WHERE NULLIF(client_msg_id,'') IS NOT NULL GROUP BY conversation_id,from_user_id,client_msg_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Duplicate im_message client IDs: reconcile history before installing v3 indexes';
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_im_message_client_identity ON im_message(conversation_id,from_user_id,client_msg_id) WHERE NULLIF(client_msg_id,'') IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_im_message_call_record ON im_message(conversation_id,client_msg_id) WHERE client_msg_id LIKE 'callrec_%';

ALTER TABLE im_conversation ADD COLUMN IF NOT EXISTS last_msg_order VARCHAR(64);

ALTER TABLE im_call_session ADD COLUMN IF NOT EXISTS recovery_capable BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_call_participant_user ON im_call_participant(user_id,call_id);
CREATE INDEX IF NOT EXISTS idx_call_session_caller ON im_call_session(caller_id,state,ended_at);
CREATE INDEX IF NOT EXISTS idx_call_session_deadline ON im_call_session(state,expires_at,negotiation_expires_at) WHERE state<>'ended';
CREATE INDEX IF NOT EXISTS idx_call_result_retry ON im_call_session(ended_at) WHERE state='ended' AND NOT record_done AND kind='private';
