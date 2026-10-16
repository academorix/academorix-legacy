-- Trial nurture emails (apps/reels/content/email-trial.md; tenancy/trial-nurture.ts): the hourly
-- trial sweep sends one activation tip on trial days 1, 2, 4, 8 and 13 (@academorix/domain
-- TRIAL_NURTURE) to a self-serve academy's billing managers, unless the step is already done.
--
-- trial_nurture_sends — one row per (academy, step), written in the same transaction that
-- publishes `trial-nurture` v1, so a re-run of the cron never sends a step twice.
--   outcome  sent    the tip was published to notifications.
--            skipped the step was already done (see trial-nurture.ts `stepDone`).
--
-- trial_activation_signals now also keeps issued invoices (commerce `invoice-changed`), and keeps
-- athletes / sessions for the whole trial, not only the 72 h activation window: the nurture skip
-- rules count them. Activation still counts only the window's signals.
--
-- Tenant-owned: RLS ENABLE + FORCE, tenant policy, migration bypass clause.

CREATE TABLE trial_nurture_sends (
  tenant_id  uuid NOT NULL,
  step       text NOT NULL CHECK (step IN ('structure', 'athletes', 'session', 'coach', 'invoice')),
  outcome    text NOT NULL CHECK (outcome IN ('sent', 'skipped')),
  at         timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, step)
);

ALTER TABLE trial_nurture_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_nurture_sends FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_nurture_sends_tenant_isolation ON trial_nurture_sends
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_nurture_sends_migration_bypass ON trial_nurture_sends
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE trial_activation_signals DROP CONSTRAINT trial_activation_signals_kind_check;
ALTER TABLE trial_activation_signals
  ADD CONSTRAINT trial_activation_signals_kind_check CHECK (kind IN ('athlete', 'session', 'invoice'));
