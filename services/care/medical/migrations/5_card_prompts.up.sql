-- J3: the first-sign-in prompt asking a guardian to enter or confirm their child's medical card.
-- The server keeps only THAT the prompt was answered and WHEN (state, time, who) — never a value
-- from the card. `confirmed` = the guardian saved the card; `later` = dismissed, ask again at
-- `remind_at`. One row per child.

CREATE TABLE card_prompts (
  athlete_id    uuid PRIMARY KEY,                    -- ath_…
  tenant_id     uuid NOT NULL,
  state         text NOT NULL CHECK (state IN ('confirmed', 'later')),
  answered_by   uuid NOT NULL,                       -- usr_… (the guardian)
  answered_at   timestamptz NOT NULL,
  remind_at     timestamptz                          -- set only while state = 'later'
);
CREATE INDEX IF NOT EXISTS card_prompts_tenant_idx ON card_prompts (tenant_id);
ALTER TABLE card_prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_prompts FORCE ROW LEVEL SECURITY;
CREATE POLICY card_prompts_tenant_isolation ON card_prompts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY card_prompts_migration_bypass ON card_prompts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
