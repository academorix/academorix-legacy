-- Row 14.18: the hand-rolled `outbox` table becomes the workflows library's `event_outbox` (same rows,
-- same RLS ENABLE + FORCE and tenant policies; `message` is now `payload`; `seq` gives the drainer
-- a per-tenant order). Unpublished rows keep their ids, so eventId dedupe is unchanged.
ALTER TABLE outbox RENAME TO event_outbox;
ALTER TABLE event_outbox RENAME COLUMN message TO payload;
ALTER TABLE event_outbox ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;
DROP INDEX outbox_pending_idx;
ALTER INDEX outbox_tenant_idx RENAME TO event_outbox_tenant_idx;
CREATE INDEX event_outbox_pending_idx ON event_outbox (tenant_id, seq) WHERE published_at IS NULL;
ALTER POLICY outbox_tenant_isolation ON event_outbox RENAME TO event_outbox_tenant_isolation;
ALTER POLICY outbox_migration_bypass ON event_outbox RENAME TO event_outbox_migration_bypass;
