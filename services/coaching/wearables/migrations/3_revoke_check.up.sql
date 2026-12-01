-- ACA-2981: a Footbar "authorized: false" webhook claim purges a connection only after the Footbar
-- API refuses the stored token (flag wearables.webhookAuthV2). The check's mark lives on the
-- connection: {state: pending | refused | gave_up, key: the delivery's idempotency key, attempts,
-- at}. Ids, counts and times only (no token, no body value); NULL = no check. Tenant-owned like
-- the rest of the row (RLS ENABLE + FORCE already on connections).
ALTER TABLE connections ADD COLUMN IF NOT EXISTS revoke_check jsonb NULL;
