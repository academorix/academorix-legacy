-- ai_external_usage (video analysis, slice 10; ADR 0041 rule 7, ADR 0038): work metered into AI
-- credits that is not a model call — GPU seconds of a video analysis job, today. One row per job
-- (`ref_id`, unique per academy and capability, so a retried result is metered once). Counts and
-- integer micro-US$ only: no user id, no prompt, no frame, no athlete. Kept apart from ai_usage so
-- a GPU job never counts as a question against the monthly call cap.
-- NOTE for the merge step: numbered 20 because other lanes add platform/ai migrations; renumber
-- after theirs.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql).

CREATE TABLE ai_external_usage (
  id             uuid PRIMARY KEY,                  -- aex_…
  tenant_id      uuid NOT NULL,
  capability     text NOT NULL,                     -- video.analysis
  provider       text NOT NULL,                     -- gpu-fake (the local fake) | gpu-batch
  ref_id         text NOT NULL,                     -- the metered work (a video job id, vjb_…)
  gpu_seconds    integer NOT NULL,
  cost_micros    integer NOT NULL,                  -- whole micro-US$ at price_version
  credits        integer NOT NULL,
  price_version  text NOT NULL,
  created_at     timestamptz NOT NULL,
  CONSTRAINT ai_external_usage_counts_chk
    CHECK (gpu_seconds >= 0 AND cost_micros >= 0 AND credits >= 0)
);
CREATE UNIQUE INDEX ai_external_usage_ref_uidx
  ON ai_external_usage (tenant_id, capability, ref_id);
CREATE INDEX ai_external_usage_tenant_created_idx ON ai_external_usage (tenant_id, created_at DESC);

-- ai_external_usage: RLS (tenantTableSql)
ALTER TABLE ai_external_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_external_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_external_usage_tenant_isolation ON ai_external_usage
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_external_usage_migration_bypass ON ai_external_usage
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
