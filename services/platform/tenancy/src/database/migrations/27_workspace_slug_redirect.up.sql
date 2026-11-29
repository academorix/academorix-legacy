-- Workspace address change (row 20.15, ADR 0014 §2): "a changed slug keeps a 301 from the old
-- host for 90 days". The academy's previous slug and until when it still resolves to it. One
-- at a time: a second change within the window replaces the first redirect.
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.
ALTER TABLE tenants
  ADD COLUMN previous_slug text,
  ADD COLUMN previous_slug_until timestamptz;
CREATE INDEX tenants_previous_slug_idx ON tenants (previous_slug) WHERE previous_slug IS NOT NULL;
