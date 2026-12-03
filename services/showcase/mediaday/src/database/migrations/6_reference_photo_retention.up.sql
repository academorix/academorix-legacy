-- Media day sets, slice 2 (ACA-867): the daily reference photo sweep (CTO 2 Dec 2026). A reference
-- photo is deleted 30 days after it was added unless a set that is scheduled or under way holds it,
-- 30 days after the last set it was in ended, and at once when the athlete left the academy; the
-- rule itself is `referencePhotosDue` in @academorix/domain. The sweep runs across academies, so it
-- needs the tenants that hold a reference photo: this function answers their tenant ids ONLY
-- (the same pattern as `mediaday_tenants_of_user` and `mediaday_claim_job`). The bypass is
-- transaction-local and turned off before it returns; `SET search_path` is pinned; application code
-- never sets `app.bypass_rls`. The sweep then enters each academy under its own RLS context.
-- A scheduled set holds its members' photos only while its start day is at most 60 days away, or
-- for 60 days after it was created when it has none (CTO 2 Dec cap): `team_sets.starts_on` is that
-- optional day. Numbered 6 in the CTO's landing order (4 = ACA-867 slice 1, 5 = the AI-portrait
-- consent ACA-1969, 6 = this); the write-freeze journal takes the next free number at its forward
-- merge. Tenant isolation is unchanged: one nullable column on a table already under RLS.

ALTER TABLE team_sets ADD COLUMN starts_on date NULL;

CREATE OR REPLACE FUNCTION mediaday_reference_photo_tenants() RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT r.tenant_id) INTO ids FROM reference_photos r;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
