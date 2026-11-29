-- safety: which academies hold a link between one identity user and an athlete (member account
-- erasure, ACA-2018 / ACA-2020).
--
-- Medical's erasure handler asks safety how the erased user is linked to athletes
-- (`memberErasureLinks`). It used to open one RLS transaction in EVERY known academy for every
-- call to find the few where the user appears. Same pattern as medical's migration 7
-- `medical_tenants_of_user()` and people's migration 19: one function reads under the bypass
-- policy for this single statement, returns tenant ids ONLY (no row, no name, no date), and turns
-- the bypass off before it returns. The caller then enters just those academies under their own
-- RLS context (`withTenant`). Application code never sets `app.bypass_rls`.
--
-- The links: the athlete's own login mirror (`athletes.athlete_user_id`), the login remembered
-- after safety's own unlink (`athletes.erased_login_user_id`) and the guardian links
-- (`athlete_guardians.user_id`).
--
-- `SET search_path` is pinned (the function runs with the bypass on, so an object a caller
-- shadowed earlier on its own search_path must never be resolved). No new table; every table
-- keeps RLS ENABLE + FORCE and its tenant policy.
CREATE OR REPLACE FUNCTION safety_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM athletes WHERE athlete_user_id = uid OR erased_login_user_id = uid
    UNION SELECT tenant_id FROM athlete_guardians WHERE user_id = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
