-- video-allowance (ACA-2796): the Video Analytics packs carved out of platform/tenancy.
--
-- A forward copy of tenancy's tables as tenancy migration 42 made them (same columns, same
-- checks, same ids), so a row copied from tenancy keeps its id and a spend keeps pointing at the
-- pack that paid it:
--   video_top_ups        one paid pack: videos / used, amount (integer minor units), the paid
--                        Checkout Session (`source_ref`, unique: a replayed webhook grants once)
--   video_top_up_spends  which pack paid which video job (`ref_id`), given back once (`refunded_at`)
--   video_allowance_copies  one row per academy once its rows were copied from tenancy (the copy
--                        runs on the academy's first call with `carve.video_allowance.enabled` on)
--
-- The data itself moves at run time, not here: each service has its own database, so this file
-- can't read tenancy's. The copy is per academy, under an advisory lock, ids kept, ON CONFLICT DO
-- NOTHING (copy.function.ts). Ids, counts and money only. Tenant-owned: RLS ENABLE + FORCE.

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

CREATE TABLE video_allowance_copies (
  tenant_id  uuid PRIMARY KEY,
  copied_at  timestamptz NOT NULL DEFAULT now(),
  top_ups    integer NOT NULL DEFAULT 0 CHECK (top_ups >= 0),
  spends     integer NOT NULL DEFAULT 0 CHECK (spends >= 0)
);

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

ALTER TABLE video_allowance_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_allowance_copies FORCE ROW LEVEL SECURITY;
CREATE POLICY video_allowance_copies_tenant_isolation ON video_allowance_copies
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_allowance_copies_migration_bypass ON video_allowance_copies
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
