-- The Ops workbench's request log (ACA-2445): one academy's served requests, newest first.
-- Index only; no data is inserted or changed here.
CREATE INDEX IF NOT EXISTS impersonation_requests_tenant_idx
  ON impersonation_requests (tenant_id, started_at DESC);
