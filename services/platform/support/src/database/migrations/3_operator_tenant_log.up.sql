-- The ops console's per-academy trail (feedback #62): operator notes and every operator action
-- on an academy (trial, plan, credit, suspend, owner email, access request), with the reason.
-- Global by design like impersonation_sessions: read and written only by the operator routes
-- (Operator Flag + second factor, code-enforced); the academy's own audit log gets the actions
-- too. `body` is an operator's free text (PII possible) — never shown to the academy.
CREATE TABLE operator_tenant_log (
  id                uuid PRIMARY KEY,                   -- evt_…
  tenant_id         uuid NOT NULL,
  operator_user_id  uuid NOT NULL,
  operator_name     text NOT NULL,
  kind              text NOT NULL,                      -- note | action
  action            text NULL,                          -- e.g. tenant.trial_extended (kind = action)
  body              text NOT NULL,                      -- the note, or the action's reason
  created_at        timestamptz NOT NULL,
  CONSTRAINT operator_tenant_log_kind_chk CHECK (kind IN ('note', 'action'))
);
CREATE INDEX IF NOT EXISTS operator_tenant_log_tenant_idx
  ON operator_tenant_log (tenant_id, created_at DESC);
