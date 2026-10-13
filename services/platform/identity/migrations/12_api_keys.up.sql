-- Academy API keys (Settings → Integrations & API, BL 3.1). The secret is shown once at creation;
-- only its SHA-256 is stored. A key acts as its creator inside its academy (their grants, while
-- their membership is active), read-only or read-write.
--
-- Tenant-owned: RLS ENABLE + FORCE on app.tenant_id. The authHandler resolves a presented key
-- before any tenant is known, so a second policy admits exactly the row whose hash the
-- transaction set in app.api_key_hash (and lets it stamp last_used_at) — nothing else.
CREATE TABLE api_keys (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  -- Better Auth's user id of the creator; the key acts as them.
  created_by text NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- Shown in lists ("amx_k3J9xQ…"); never enough to use the key.
  prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  access text NOT NULL CHECK (access IN ('read', 'write')),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by text,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX api_keys_tenant ON api_keys (tenant_id, created_at DESC);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY api_keys_tenant_isolation ON api_keys
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY api_keys_by_hash_read ON api_keys FOR SELECT
  USING (key_hash = NULLIF(current_setting('app.api_key_hash', true), ''));
CREATE POLICY api_keys_by_hash_touch ON api_keys FOR UPDATE
  USING (key_hash = NULLIF(current_setting('app.api_key_hash', true), ''))
  WITH CHECK (key_hash = NULLIF(current_setting('app.api_key_hash', true), ''));
