-- iam: the safeguarding lead drawer's deputy and "Change" (ACA-2886, CTO ruling 30 Nov).
--
-- 1. dsl_nominations.position: a request is for the safeguarding LEAD or for the DEPUTY lead.
--    Both go through the same ask-and-accept flow and both receive the same `dsl` grant on the
--    academy root when they accept (the deputy covers when the lead is away, so they need the same
--    access; a second restricted role would split the rota and every check that reads it). The
--    position is a marker on the request, not a role: who the lead and the deputy are is the latest
--    accepted request of each position whose holder still holds `dsl` (dsl-nominations-rules.ts).
--    Rows written before this migration were all for the lead (the default).
--
-- 2. One open request per academy AND position (was: per academy), so a lead and a deputy can be
--    asked in one save; and one open request per person asked, whatever the position.
--
-- 3. dsl_nominations.replaced_grant_id: "Change" on a finished row is a new request for the same
--    position. The current holder stays until the new person accepts; the acceptance then revokes
--    the `dsl` grant the current holder's own accepted request gave them (in the same transaction)
--    and records that grant here. Null when nothing was replaced.
--
-- PII: user and grant ids only (internal; no names, no case data). Tenant isolation: unchanged,
-- RLS ENABLE + FORCE with the tenant policy (migration 9).
--
-- Purpose: store which position a request is for and which grant its acceptance replaced.
-- Boundary: written only by iam's dsl-nominations.ts; ids only, never a name or a case.
-- Runtime: Postgres (iam database), applied by Encore migrations.
-- Governing contract: Linear ACA-2886; the migration-order gate (11 > iam's highest on the base, 10).

ALTER TABLE dsl_nominations ADD COLUMN position text NOT NULL DEFAULT 'lead';
ALTER TABLE dsl_nominations ADD CONSTRAINT dsl_nominations_position_check
  CHECK (position IN ('lead', 'deputy'));
ALTER TABLE dsl_nominations ADD COLUMN replaced_grant_id uuid NULL;

DROP INDEX dsl_nominations_one_open_idx;
CREATE UNIQUE INDEX dsl_nominations_one_open_idx ON dsl_nominations (tenant_id, position)
  WHERE status = 'pending';
CREATE UNIQUE INDEX dsl_nominations_nominee_open_idx ON dsl_nominations (tenant_id, nominee_user_id)
  WHERE status = 'pending';
