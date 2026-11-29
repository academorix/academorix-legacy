-- Referral programme (row 15.25, owner decision 2026-10-11 #10). Ids only: no names, no contact
-- details. A family's code is made the first time it opens its invite; a referral is recorded
-- when a child is placed from a registration that carried the code (people's
-- `athlete-registered.referralCode`) and qualifies on the new family's first paid invoice (or at
-- registration, per `marketing.referralQualify`). Both rewards are then `owed` until staff mark
-- them `applied`.
CREATE TABLE referral_codes (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  code       text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE referrals (
  id                    uuid PRIMARY KEY,          -- rfr_…
  tenant_id             uuid NOT NULL,
  code                  text NOT NULL,
  referrer_user_id      uuid NOT NULL,
  referee_user_id       uuid NOT NULL,
  athlete_id            text NOT NULL,             -- ath_… the placed child (the source event)
  status                text NOT NULL CHECK (status IN ('pending', 'qualified')),
  reward_months         integer NOT NULL CHECK (reward_months BETWEEN 1 AND 3),
  referrer_reward       text NULL CHECK (referrer_reward IN ('owed', 'applied')),
  referee_reward        text NULL CHECK (referee_reward IN ('owed', 'applied')),
  qualifying_source_id  text NULL,                 -- inv_… (payment) or ath_… (registration)
  created_at            timestamptz NOT NULL,
  qualified_at          timestamptz NULL,
  updated_at            timestamptz NOT NULL,
  version               integer NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, referee_user_id)              -- a family is referred once
);
CREATE INDEX referrals_referrer_idx ON referrals (tenant_id, referrer_user_id);
CREATE INDEX referrals_status_idx ON referrals (tenant_id, status, created_at DESC);

-- referral_codes: RLS (tenantTableSql)
ALTER TABLE referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY referral_codes_tenant_isolation ON referral_codes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY referral_codes_migration_bypass ON referral_codes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- referrals: RLS (tenantTableSql)
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals FORCE ROW LEVEL SECURITY;
CREATE POLICY referrals_tenant_isolation ON referrals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY referrals_migration_bypass ON referrals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
