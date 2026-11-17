-- Sign-in by realm, step b (docs/plans/signin-by-realm-2026-11-16.md).
--
-- The custom-domain sign-in (ADR-0014 §4, migration 19) is generalised from "a verified custom
-- domain of an academy the caller belongs to" to "a verified host of a realm the caller belongs
-- to": an academy's custom domain, an organization's host or an authority's host.
--
-- A child session minted on such a host names its realm. `activeTenantId` stays the academy for
-- an academy host and is NULL for an organization or authority host (an authority is never a
-- tenant; an organization reaches its academies through the per-tab tenant hint and its grants).
-- `lastActiveAt` drives a realm's idle limit (step e). Set only by identity; never input.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "realmKind" text NULL
  CHECK ("realmKind" IS NULL OR "realmKind" IN ('academy', 'organization', 'authority'));
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "realmId" text NULL;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "lastActiveAt" timestamptz NULL;
CREATE INDEX IF NOT EXISTS session_realm_idx ON "session" ("realmKind", "realmId")
  WHERE "realmKind" IS NOT NULL;

-- Existing custom-host child sessions are academy ones (a desktop-app session carries the host it
-- signed in from but is not bound to it, and may have switched academy: left unbound).
UPDATE "session" SET "realmKind" = 'academy', "realmId" = "activeTenantId"
  WHERE "customHost" IS NOT NULL AND "realmKind" IS NULL AND "parentSessionId" IS NOT NULL
    AND "client" IS DISTINCT FROM 'desktop' AND "activeTenantId" IS NOT NULL;

-- The one-time codes carry the realm; an authority's or organization's code has no tenant.
ALTER TABLE custom_host_codes ADD COLUMN IF NOT EXISTS realm_kind text NOT NULL DEFAULT 'academy'
  CHECK (realm_kind IN ('academy', 'organization', 'authority'));
ALTER TABLE custom_host_codes ADD COLUMN IF NOT EXISTS realm_id text NULL;
ALTER TABLE custom_host_codes ALTER COLUMN tenant_id DROP NOT NULL;
UPDATE custom_host_codes SET realm_id = tenant_id WHERE realm_id IS NULL;
