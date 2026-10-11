-- Custom domains (Settings → Domains, BL 3.1 / TASKLIST 3.6). An academy proves it owns a
-- hostname with a TXT record (`_academorix.<host>` = `academorix-verify=<token>`) and routes it
-- with a CNAME to the environment's custom-domain target; tenancy/domains.ts checks both.
--
--   status   pending (records not found yet) | verified (TXT matches and the host routes to us)
--
-- Several academies may hold a *pending* row for the same hostname (adding proves nothing, so
-- it must not let one academy block the real owner); only one row per hostname can be
-- *verified* — the TXT token decides who gets it. Tenant-owned: RLS ENABLE + FORCE.
CREATE TABLE custom_domains (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  hostname text NOT NULL CHECK (hostname = lower(hostname)),
  verification_token text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'verified')),
  -- What the last check found: txt_missing | txt_mismatch | not_routed | null (all good).
  last_problem text,
  last_checked_at timestamptz,
  verified_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, hostname)
);
CREATE UNIQUE INDEX custom_domains_verified_host ON custom_domains (hostname)
  WHERE status = 'verified';
CREATE INDEX custom_domains_tenant ON custom_domains (tenant_id, created_at);

ALTER TABLE custom_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY custom_domains_tenant_isolation ON custom_domains
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
