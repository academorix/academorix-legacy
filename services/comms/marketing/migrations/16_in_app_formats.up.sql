-- In-app messages (row R1-100, ACA-899): a campaign may take one of four in-app formats
-- (inbox card, banner, pop-up, website bar), and a member's banner / pop-up send records its
-- impressions and dismissal. Counts and times only: no address, device or body per person.
-- Additive and idempotent (safe to renumber on a merge).

-- InAppSpec: { format, startsAt, endsAt, cta: { label: { en, ar, ru }, url } | null, dismissible }.
-- NULL = an ordinary campaign. The academy's own words only; a website bar has no field at all.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS in_app jsonb NULL;

-- Per send (one member × in_app): how often the member's app showed it, and when they closed it.
ALTER TABLE sends ADD COLUMN IF NOT EXISTS impressions integer NOT NULL DEFAULT 0;
ALTER TABLE sends ADD COLUMN IF NOT EXISTS dismissed_at timestamptz NULL;

-- The member's own read: their delivered in-app sends.
CREATE INDEX IF NOT EXISTS sends_in_app_member_idx
  ON sends (tenant_id, user_id, sent_at DESC) WHERE channel = 'in_app' AND status = 'delivered';
