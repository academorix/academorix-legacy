-- webhooks (BL 20.29, ADR 0022): an academy's endpoints and the delivery log.
-- Both tables are tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause).
-- No response body and no personal data is stored: payloads are catalog v1 (ids + non-personal facts).

CREATE TABLE webhook_endpoints (
  id             uuid PRIMARY KEY,                  -- whe_…
  tenant_id      uuid NOT NULL,
  url            text NOT NULL,                     -- https, public hostname (domain.ts)
  description    text NULL,
  events         text[] NOT NULL DEFAULT '{}',      -- selected catalog types
  status         text NOT NULL,
  secret_key_id  text NOT NULL,                     -- keyring id that sealed the signing secret
  secret_blob    text NOT NULL,                     -- AES-256-GCM sealed whsec_… (never returned)
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  CONSTRAINT webhook_endpoints_status_chk CHECK (status IN ('enabled','disabled'))
);
CREATE INDEX IF NOT EXISTS webhook_endpoints_tenant_idx ON webhook_endpoints (tenant_id, status);

CREATE TABLE webhook_deliveries (
  id               uuid PRIMARY KEY,                -- whd_…
  tenant_id        uuid NOT NULL,
  endpoint_id      uuid NOT NULL REFERENCES webhook_endpoints (id),
  message_id       text NOT NULL,                   -- whm_… (webhook-id; same across retries and replays)
  event_type       text NOT NULL,
  event_key        text NOT NULL,                   -- stable per source event (+ ":replay:<id>")
  payload          text NOT NULL,                   -- the exact JSON body that is signed and sent
  status           text NOT NULL,
  attempts         integer NOT NULL DEFAULT 0,
  last_attempt_at  timestamptz NULL,
  last_status_code integer NULL,
  last_error       text NULL,                       -- a short code (timeout, network, http_500), never a body
  duration_ms      integer NULL,
  replay_of        uuid NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  UNIQUE (endpoint_id, event_key),
  CONSTRAINT webhook_deliveries_status_chk CHECK (status IN ('pending','retrying','succeeded','failed'))
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_log_idx ON webhook_deliveries (tenant_id, endpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_deliveries_event_idx ON webhook_deliveries (tenant_id, event_key);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['webhook_endpoints','webhook_deliveries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;
