-- messaging: the automatic reply to a held inbound reply (ACA-2889 follow-up, CTO ruling 30 Nov
-- 2026). While the academy's own stored OFF closes messaging (never an outage, an unknown state or
-- the global kill switch), a family member whose reply is held gets one generic reply ("This
-- academy isn't receiving messages here right now. Please contact them directly."), at most once
-- per sender per 24 hours.
--
-- The held row is the ledger: `auto_replied_at` is when the sender's automatic reply was decided,
-- written with the hold in the same transaction (under the academy's inbound advisory lock) and
-- null on every other row. The next one is due only when no row of that sender in the academy has
-- `auto_replied_at` within the last 24 hours. The guard trigger of migration 9 compares every
-- column but `replayed_at` and `body` on UPDATE, so this one is never changed after the insert.
--
-- Ids and times only (no body, no number, no words): it lives and goes with the row (same access,
-- retention and erasure as the held reply). Existing rows read null: no automatic reply was sent
-- before this migration. Tenant-owned table: RLS ENABLE + FORCE are migration 9's.

ALTER TABLE inbound_dead_letters ADD COLUMN auto_replied_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS inbound_dead_letters_auto_reply_idx
  ON inbound_dead_letters (tenant_id, sender_user_id, auto_replied_at)
  WHERE auto_replied_at IS NOT NULL;
