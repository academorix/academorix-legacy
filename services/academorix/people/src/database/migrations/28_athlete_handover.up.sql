-- ACA-2775: an athlete's own login (13+ by the academy's rule) and the 18th-birthday handover.
-- Additive. Legal v2.2 T04 (ACA-2550).
--
-- 1. A guardian link can be `former`: the athlete turned 18 and took over. A former link reaches
--    nothing by default (only `active` grants family access, access.ts). `shared` is what the
--    athlete gave a former guardian back: `payments` (may still pay the athlete's fees), or
--    `everything` (the link is `active` again). Existing links keep their status; `shared` is empty.
ALTER TABLE guardian_links DROP CONSTRAINT IF EXISTS guardian_links_status_check;
ALTER TABLE guardian_links ADD CONSTRAINT guardian_links_status_check
  CHECK (status IN ('pending_claim', 'pending_confirmation', 'active', 'suspended', 'former'));
ALTER TABLE guardian_links ADD COLUMN shared text[] NOT NULL DEFAULT '{}'
  CHECK (shared <@ ARRAY['payments', 'everything']::text[]);

-- 2. An `athlete_self` invite for a minor that staff sent waits for a guardian's yes
--    (`awaiting_approval`: no token is usable and no email went out). `approved_by` / `approved_at`
--    record the guardian who said yes (a guardian who sends the invite gives it by sending it).
ALTER TABLE family_invites DROP CONSTRAINT IF EXISTS family_invites_status_check;
ALTER TABLE family_invites ADD CONSTRAINT family_invites_status_check
  CHECK (status IN ('held', 'awaiting_approval', 'sent', 'accepted', 'revoked', 'expired'));
ALTER TABLE family_invites ADD COLUMN approved_by uuid NULL;
ALTER TABLE family_invites ADD COLUMN approved_at timestamptz NULL;
CREATE INDEX family_invites_awaiting_idx ON family_invites (tenant_id, status)
  WHERE status = 'awaiting_approval';

-- 3. The handover job's own record, one row per athlete and stage (`notice` 30 days before the
--    18th birthday, `handed_over` on the day), so a rerun never tells anyone twice or flips twice.
--    `completed_at` is set once the notices and events after the commit went out: a run that died
--    in between finishes them on the next run. `former_guardian_ids` are the guardians whose link
--    became `former` (ids only, no PII). Tenant-owned: RLS ENABLE + FORCE.
CREATE TABLE athlete_handovers (
  tenant_id           uuid        NOT NULL,
  athlete_id          uuid        NOT NULL,
  stage               text        NOT NULL CHECK (stage IN ('notice', 'handed_over')),
  academy_day         date        NOT NULL,
  former_guardian_ids uuid[]      NOT NULL DEFAULT '{}',
  created_at          timestamptz NOT NULL,
  completed_at        timestamptz NULL,
  PRIMARY KEY (athlete_id, stage)
);
CREATE INDEX athlete_handovers_tenant_idx ON athlete_handovers (tenant_id, completed_at);
ALTER TABLE athlete_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_handovers FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_handovers_tenant_isolation ON athlete_handovers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_handovers_migration_bypass ON athlete_handovers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The job's walk over academies: the tenants with an athlete (not archived) whose 18th birthday is
-- within the next `ahead_days` days or past, still not handed over, or a handover row whose notices
-- did not finish. Ids only, under the bypass policy for this one statement. The per-academy work
-- then runs inside withTenant on the academy's own day. `SET search_path` is pinned (it runs with
-- the bypass on, as migration 19's `people_tenants_of_user`), and application code never sets
-- `app.bypass_rls` itself.
CREATE OR REPLACE FUNCTION athletes_handover_tenants(ahead_days integer, max_tenants integer)
RETURNS TABLE (tenant_id uuid)
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  RETURN QUERY
    SELECT DISTINCT x.tenant_id FROM (
      SELECT a.tenant_id FROM athletes a
       WHERE a.status NOT IN ('archived', 'left')
         AND a.date_of_birth <= (current_date + ahead_days) - interval '18 years'
         AND NOT EXISTS (
           SELECT 1 FROM athlete_handovers h
            WHERE h.athlete_id = a.id AND h.stage = 'handed_over')
      UNION
      SELECT h.tenant_id FROM athlete_handovers h WHERE h.completed_at IS NULL
    ) x
    LIMIT max_tenants;
  PERFORM set_config('app.bypass_rls', '', true);
END $$;
