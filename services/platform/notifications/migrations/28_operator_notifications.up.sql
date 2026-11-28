-- The operator in-app inbox: platform notices (ACA-2271, CTO 25 Nov). A notice for a platform
-- operator that belongs to no academy, e.g. the AI platform budget alert at 80% / 100% of
-- `ai.budget.monthlyCapMicros` (services/platform/ai/budget-alerts.ts sends it here and by email).
--
--   user_id     the operator (identity user id); every read and write names it (operator-notices.ts)
--   kind        the platform-level intent kind (`OPERATOR_NOTICE_KINDS`: ai_budget_alert)
--   params      numbers and codes only (month, threshold, spend, ceiling): never an academy, a
--               member, a child or a question; the words are made in the reader's language on read
--   dedupe_key  one notice per (operator, key): a retried deliver adds nothing
--   read_at     when the operator marked it read (null = unread)
--
-- Global by design: no tenant_id and no RLS (an operator is no academy's member). Isolation is in
-- code: the internal endpoints are not exposed, support serves the operator's own notices only,
-- every query filters on user_id. Kept 365 days (trimmed on deliver); an account erasure deletes
-- the operator's rows (member-erasure.ts).
CREATE TABLE operator_notifications (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL,
  kind        text NOT NULL,
  params      jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS operator_notifications_dedupe_idx
  ON operator_notifications (user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS operator_notifications_user_idx
  ON operator_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS operator_notifications_unread_idx
  ON operator_notifications (user_id) WHERE read_at IS NULL;
