-- support: a support session started from Ops (ACA-2638, board OpsSupport) carries the operator's
-- reason and where it was started. The length the operator picked (30 minutes, 1 hour or 4 hours,
-- never past the grant) is the row's own expires_at, as before.
--
-- impersonation_sessions stays global by design (resolved by the authHandler before any tenant is
-- known; read only by support's code-enforced operator, grantor and owner paths). PII: the reason is
-- the operator's typed words (internal); the academy's owner reads it in the audit log. Existing rows
-- keep NULL for both columns (sessions entered from the console's operator view). No data changes.
ALTER TABLE impersonation_sessions ADD COLUMN IF NOT EXISTS reason text NULL;
ALTER TABLE impersonation_sessions ADD COLUMN IF NOT EXISTS started_from text NULL;
ALTER TABLE impersonation_sessions DROP CONSTRAINT IF EXISTS impersonation_sessions_reason_chk;
ALTER TABLE impersonation_sessions
  ADD CONSTRAINT impersonation_sessions_reason_chk
  CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 2000);
ALTER TABLE impersonation_sessions DROP CONSTRAINT IF EXISTS impersonation_sessions_started_from_chk;
ALTER TABLE impersonation_sessions
  ADD CONSTRAINT impersonation_sessions_started_from_chk
  CHECK (started_from IS NULL OR started_from IN ('console', 'ops'));

-- The Ops sessions list reads the last 30 days newest first; the preview reads one session's pages.
CREATE INDEX IF NOT EXISTS impersonation_sessions_started_idx
  ON impersonation_sessions (started_at DESC);
CREATE INDEX IF NOT EXISTS impersonation_requests_session_idx
  ON impersonation_requests (session_id, started_at);
