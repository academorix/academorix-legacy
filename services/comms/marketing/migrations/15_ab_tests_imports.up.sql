-- Marketing Phase 2 (spec 048): A/B tests (row 2.74) and CSV contact import with double opt-in
-- (row 2.75).
--
-- A/B: a campaign's optional test (variants, test share, metric, wait, winner) lives on the
-- campaign; each send records the variant it carried. Holdout people get no send row until the
-- winner is picked, then one with the winner's variant.
ALTER TABLE campaigns ADD COLUMN ab_test jsonb NULL;   -- AbTest (variant content: the academy's own words)
ALTER TABLE sends ADD COLUMN variant text NULL;        -- a | b | c (A/B campaigns only)

-- Import: one row per CSV import (counts only — no address, name or row content is kept), and
-- one confirmation per imported person. The person's opt-in is recorded in the consent ledger
-- only when they confirm through the emailed link (token stored as SHA-256 only).
-- PII: user ids only; the email address is read from identity at send time, never stored.
CREATE TABLE contact_imports (
  id             uuid PRIMARY KEY,                -- mci_…
  tenant_id      uuid NOT NULL,
  channels       text[] NOT NULL,
  evidence       text NOT NULL,                   -- where the academy collected the consent (no personal details)
  text_version   text NOT NULL,                   -- consent text version the confirmation shows
  total_rows     int NOT NULL,
  invalid        int NOT NULL,                    -- not an email address
  unmatched      int NOT NULL,                    -- not a member of this academy
  not_eligible   int NOT NULL,                    -- not a guardian / adult athlete (a minor counts here, unnamed)
  already        int NOT NULL,                    -- already opted in on every channel
  opted_out      int NOT NULL,                    -- opted out (or CRM-blocked): never asked again
  invited        int NOT NULL,
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL
);
CREATE INDEX contact_imports_tenant_idx ON contact_imports (tenant_id, created_at DESC);

CREATE TABLE consent_confirmations (
  tenant_id     uuid NOT NULL,
  import_id     uuid NOT NULL,
  user_id       uuid NOT NULL,
  channels      text[] NOT NULL,                  -- the channels the confirmation opts in to
  status        text NOT NULL,                    -- pending | sent | confirmed | failed
  token_hash    text NULL,                        -- sha256 of the emailed token
  text_version  text NULL,                        -- consent text version the email showed
  expires_at    timestamptz NULL,                 -- set when the email is sent
  sent_at       timestamptz NULL,
  confirmed_at  timestamptz NULL,
  created_at    timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, import_id, user_id)
);
CREATE INDEX consent_confirmations_due_idx ON consent_confirmations (tenant_id, status, created_at);
CREATE INDEX consent_confirmations_token_idx ON consent_confirmations (token_hash) WHERE token_hash IS NOT NULL;

-- contact_imports: RLS (tenantTableSql)
ALTER TABLE contact_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY contact_imports_tenant_isolation ON contact_imports
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY contact_imports_migration_bypass ON contact_imports
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- consent_confirmations: RLS (tenantTableSql)
ALTER TABLE consent_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_confirmations FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_confirmations_tenant_isolation ON consent_confirmations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY consent_confirmations_migration_bypass ON consent_confirmations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
