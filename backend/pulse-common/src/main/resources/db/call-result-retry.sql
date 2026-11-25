ALTER TABLE im_call_session ADD COLUMN IF NOT EXISTS record_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE im_call_session ADD COLUMN IF NOT EXISTS record_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE im_call_session ADD COLUMN IF NOT EXISTS record_last_error VARCHAR(128);
CREATE INDEX IF NOT EXISTS idx_call_result_ready ON im_call_session(record_retry_at,ended_at)
 WHERE state='ended' AND NOT record_done AND kind='private';
