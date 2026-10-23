-- Workspace address changes (launch feedback #28, ADR 0014 §2): when an academy changes its slug
-- the old one keeps answering for 90 days — the console sends `old.<apex>` (or `?workspace=old`)
-- to the new address — and no other academy can take it meanwhile.
-- Global registry like `tenants` (no tenant_id policy, no RLS): read before sign-in to resolve a
-- host, holds only a public slug and the academy it now points to.
CREATE TABLE tenant_slug_history (
  slug       text PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX tenant_slug_history_tenant_idx ON tenant_slug_history (tenant_id);
