-- The morning brief (ACA-2736; brief/, DPIA addendum R8, threat model EX / CN / SL).
--
-- assistant_brief_schedules: one row per member who switched the brief on in this academy: the
-- time they chose (minutes after local midnight, a quarter hour between 05:00 and 21:45), their
-- time zone, the channels they added to the app's own copy (email; WhatsApp and Telegram once the
-- member's channel link exists) and the language. Nothing runs for anyone without a row here. The
-- member's own row: deleted when they turn the brief off (in the settings or from any brief's
-- opt-out link), when they leave the academy, with the member and with the academy.
--
-- assistant_brief_runs: one row per (academy, member, local date): the idempotency record (a
-- second run on the same day sends nothing), why a run sent nothing (a word), where it went, the
-- draft and the metered call it made, and the SHA-256 of that brief's opt-out token (never the
-- token). No text: the text is the member's AI draft (90 days) and inbox entry. Purged after 90
-- days with the drafts; deleted with the member and with the academy.

--
-- Number 30 (20 on w6 before the ai-foundation merge, then 26).
-- Encore skips a number at or below the applied one (migration-order gate). The w4 recut lands
-- first with 17, 18, 21, 23, 24 and 28_ai_client_block_origins (ACA-2895), so every w6 / w7
-- assistant migration sits above 28 (ACA-2736 land recut, CTO 30 Nov): 29 approval sets,
-- 30 morning brief, 31 turn channel, 32 channel link routes, 33 ai policies.

CREATE TABLE assistant_brief_schedules (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                  -- usr_… (the member themself)
  local_minutes   integer NOT NULL,               -- 450 = 07:30 in time_zone
  time_zone       text NOT NULL,                  -- IANA, the member's own
  channels        text[] NOT NULL,                -- ⊂ email | whatsapp | telegram (in-app always)
  locale          text NOT NULL,                  -- en | ar | ru
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  CONSTRAINT assistant_brief_schedules_minutes_chk CHECK (
    local_minutes BETWEEN 300 AND 1305 AND local_minutes % 15 = 0
  ),
  CONSTRAINT assistant_brief_schedules_zone_chk CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  CONSTRAINT assistant_brief_schedules_channels_chk CHECK (
    channels <@ ARRAY['email', 'whatsapp', 'telegram']::text[]
  ),
  CONSTRAINT assistant_brief_schedules_locale_chk CHECK (locale IN ('en', 'ar', 'ru'))
);
CREATE UNIQUE INDEX assistant_brief_schedules_uidx ON assistant_brief_schedules (tenant_id, user_id);

CREATE TABLE assistant_brief_runs (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                  -- usr_… (the recipient)
  local_date      text NOT NULL,                  -- 2026-11-30, in the member's time zone
  status          text NOT NULL,                  -- pending | sent | skipped | failed
  reason          text NULL,                      -- ai_off | minor | not_member | held | …
  channels        text[] NOT NULL,                -- where it went: in_app | email | …
  draft_id        uuid NULL,                      -- aid_… (the checked text)
  call_id         uuid NULL,                      -- aic_… (the metered call)
  stop_hash       text NULL,                      -- SHA-256 hex of the brief's opt-out token
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  CONSTRAINT assistant_brief_runs_date_chk CHECK (local_date ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT assistant_brief_runs_status_chk CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  CONSTRAINT assistant_brief_runs_reason_chk CHECK (reason IS NULL OR char_length(reason) <= 40),
  CONSTRAINT assistant_brief_runs_channels_chk CHECK (
    channels <@ ARRAY['in_app', 'email', 'whatsapp', 'telegram']::text[]
  ),
  CONSTRAINT assistant_brief_runs_stop_chk CHECK (stop_hash IS NULL OR char_length(stop_hash) = 64)
);
CREATE UNIQUE INDEX assistant_brief_runs_uidx ON assistant_brief_runs (tenant_id, user_id, local_date);
CREATE UNIQUE INDEX assistant_brief_runs_stop_uidx ON assistant_brief_runs (stop_hash) WHERE stop_hash IS NOT NULL;
CREATE INDEX assistant_brief_runs_created_idx ON assistant_brief_runs (tenant_id, created_at);

-- assistant_brief_schedules: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_brief_schedules_tenant_idx ON assistant_brief_schedules (tenant_id);
ALTER TABLE assistant_brief_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_brief_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_brief_schedules_tenant_isolation ON assistant_brief_schedules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_brief_schedules_migration_bypass ON assistant_brief_schedules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- assistant_brief_runs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_brief_runs_tenant_idx ON assistant_brief_runs (tenant_id);
ALTER TABLE assistant_brief_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_brief_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_brief_runs_tenant_isolation ON assistant_brief_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_brief_runs_migration_bypass ON assistant_brief_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
