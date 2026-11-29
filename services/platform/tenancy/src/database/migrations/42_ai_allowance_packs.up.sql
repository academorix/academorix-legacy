-- The two AI allowances' packs (owner decision 2026-11-12; AI-OWNER-DECISIONS items 3 and 7).
--
-- ai_credit_top_ups (migration 28) also holds the Sidekick credit packs (sidekick_500 / _2000 /
-- _10000). The old ANSWER packs (ai_100 / ai_500 / ai_2000) convert once to token-priced credits
-- at 2.5 credits per answer left, the first time the AI gate reads the balance with
-- `ai.credits.tokenPriced` on:
--   converted_at     when the pack was converted (NULL = never; a Sidekick pack is never converted)
--   legacy_credits   the pack's answers and answers used before the conversion (kept for audit)
--   legacy_used
-- After conversion `credits` holds the credits it now gives and `used` starts at 0.
--
-- video_top_ups: Video Analytics packs (video_1 / _5 / _20) bought once on the PLATFORM Stripe
-- account, spent in VIDEOS after the plan's monthly videos, oldest-expiring first, valid 12 months.
--   videos / used    what the pack gave and how many the video pool spent (never more than videos)
--   amount_minor     what was paid, integer minor units of `currency`
--   source_ref       the paid Checkout Session (cs_…) — unique, so a replayed webhook grants once
--   purchased_by     the user (usr_…) who started the checkout; NULL when unknown
-- video_top_up_spends: which pack paid which video job (`ref_id`), so a job that fails or is
-- cancelled gives its videos back to the packs it came from, once (`refunded_at`).
--
-- Ids, counts and money only. Tenant-owned: RLS ENABLE + FORCE.

ALTER TABLE ai_credit_top_ups
  ADD COLUMN converted_at   timestamptz NULL,
  ADD COLUMN legacy_credits integer NULL,
  ADD COLUMN legacy_used    integer NULL;

CREATE TABLE video_top_ups (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  pack          text NOT NULL,
  videos        integer NOT NULL CHECK (videos > 0),
  used          integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= videos),
  amount_minor  bigint NOT NULL CHECK (amount_minor >= 0),
  currency      text NOT NULL,
  source_ref    text NOT NULL UNIQUE,
  purchased_by  text NULL,
  purchased_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE INDEX video_top_ups_open ON video_top_ups (tenant_id, expires_at) WHERE used < videos;

CREATE TABLE video_top_up_spends (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  ref_id       text NOT NULL CHECK (length(ref_id) BETWEEN 1 AND 64),
  top_up_id    uuid NOT NULL REFERENCES video_top_ups (id),
  videos       integer NOT NULL CHECK (videos > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  refunded_at  timestamptz NULL
);

CREATE INDEX video_top_up_spends_ref ON video_top_up_spends (tenant_id, ref_id);

ALTER TABLE video_top_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_top_ups FORCE ROW LEVEL SECURITY;
CREATE POLICY video_top_ups_tenant_isolation ON video_top_ups
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_top_ups_migration_bypass ON video_top_ups
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE video_top_up_spends ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_top_up_spends FORCE ROW LEVEL SECURITY;
CREATE POLICY video_top_up_spends_tenant_isolation ON video_top_up_spends
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_top_up_spends_migration_bypass ON video_top_up_spends
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
