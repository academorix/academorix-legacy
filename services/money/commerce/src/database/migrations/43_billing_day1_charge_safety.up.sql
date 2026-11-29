-- Billing day 1, slice 1 (owner decisions 2026-11-14): charge safety and pay as you go.
--
-- 1. The exceptions queue gets two kinds:
--      payg_held      a pay-as-you-go session used (or forfeited) while the academy was paused
--                     (D6): never billed by itself; staff invoice it or waive it once billing
--                     resumes. Key `payg_held:<booking>` — one per booking, ever.
--      pack_reversed  a session pack whose money went back (refund, lost or accepted dispute) after
--                     some of its credits were used or booked: the unused credits were taken back,
--                     the rest is flagged for staff. Key `pack_reversed:<grant>`. No session.
--    and the resolutions `invoice` / `waive` (payg_held) plus `withdrawn`: the system closed it
--    because the fact went away (a correction released the session) — the only resolution with
--    no staff member behind it.
-- 2. An extra held because the academy was paused carries the flag `academy_paused` (D6).
-- 3. An extra remembers when its session started, so a parent's approval after the start is
--    refused and goes to staff review (D7). NULL for extras made before this migration.
--
-- Tenant isolation is unchanged: both tables keep RLS ENABLE + FORCE and their policies
-- (migrations 34 and 42); migrations.test.ts checks every table.

ALTER TABLE entitlement_exceptions DROP CONSTRAINT IF EXISTS entitlement_exceptions_kind_check;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_kind_check
  CHECK (kind IN ('attendance_conflict', 'unresolved_reservation', 'payg_held', 'pack_reversed'));

ALTER TABLE entitlement_exceptions DROP CONSTRAINT IF EXISTS entitlement_exceptions_resolution_check;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_resolution_check
  CHECK (resolution IS NULL OR resolution IN
    ('keep', 'corrected', 'release', 'forfeit', 'invoice', 'waive', 'withdrawn'));

ALTER TABLE entitlement_exceptions DROP CONSTRAINT IF EXISTS entitlement_exceptions_resolved;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_resolved CHECK (
  (status = 'open' AND resolution IS NULL AND resolved_at IS NULL)
  OR (status = 'resolved' AND resolution IS NOT NULL AND resolved_at IS NOT NULL
      AND (resolved_by IS NOT NULL OR resolution = 'withdrawn')));

-- pack_reversed is about a lot, not a session.
ALTER TABLE entitlement_exceptions ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE entitlement_exceptions ADD COLUMN IF NOT EXISTS grant_id uuid NULL;      -- egr_… (pack_reversed)
ALTER TABLE entitlement_exceptions ADD COLUMN IF NOT EXISTS invoice_id uuid NULL;    -- inv_… (pack_reversed: the pack's invoice)
-- pack_reversed: credits that could not be taken back (used or booked); payg_held: 1.
ALTER TABLE entitlement_exceptions ADD COLUMN IF NOT EXISTS units integer NULL CHECK (units IS NULL OR units >= 0);
-- payg_held: the locked price of the session (before VAT), integer minor units.
ALTER TABLE entitlement_exceptions ADD COLUMN IF NOT EXISTS amount_minor bigint NULL CHECK (amount_minor IS NULL OR amount_minor >= 0);
ALTER TABLE entitlement_exceptions ADD COLUMN IF NOT EXISTS currency text NULL;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_subject CHECK (
  (kind = 'pack_reversed' AND grant_id IS NOT NULL)
  OR (kind <> 'pack_reversed' AND session_id IS NOT NULL));

ALTER TABLE extra_sessions DROP CONSTRAINT IF EXISTS extra_sessions_flag_check;
ALTER TABLE extra_sessions ADD CONSTRAINT extra_sessions_flag_check
  CHECK (flag IS NULL OR flag IN ('policy_breach', 'no_payer', 'no_price', 'corrected', 'academy_paused'));

ALTER TABLE extra_sessions ADD COLUMN IF NOT EXISTS session_starts_at timestamptz NULL;
