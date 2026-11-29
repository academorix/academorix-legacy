-- identity: Impersonation Sessions (spec 046). A Better Auth session minted for support access
-- carries the Support Service's impersonation id (ims_…); the authHandler resolves the operator,
-- grant and Special Allowance from it on every request (and refuses the session within seconds
-- of a revoke or expiry). Ordinary sessions leave it null. Written only by
-- POST /internal/identity/impersonate; Better Auth never accepts it as input.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "impersonationId" text NULL;
CREATE INDEX IF NOT EXISTS session_impersonation_idx ON "session" ("impersonationId")
  WHERE "impersonationId" IS NOT NULL;
