-- medical: which academies hold a medical row written by one identity user (member account
-- erasure, ACA-2018).
--
-- `identity.account-erased` names a user, not an academy. A guardian who entered a child's card
-- or answered the first-sign-in prompt left their user id in `cards.updated_by`,
-- `profiles.updated_by` and `card_prompts.answered_by`, in an academy their link to the child may
-- have left since. Same pattern as people's migration 19 `people_tenants_of_user()`: one function
-- reads under the bypass policy for this single statement, returns tenant ids ONLY (no row, no
-- value), and turns the bypass off before it returns. The caller then enters each academy under
-- its own RLS context (`withTenant`). Application code never sets `app.bypass_rls`.
--
-- `SET search_path` is pinned on the function (it runs with the bypass on, so an object a caller
-- shadowed earlier on its own search_path must never be resolved). The restrictive clinical
-- policies are not involved: only the three card-side tables are read.
--
-- No new table; every table keeps RLS ENABLE + FORCE and its tenant policy.
CREATE OR REPLACE FUNCTION medical_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM cards WHERE updated_by = uid
    UNION SELECT tenant_id FROM profiles WHERE updated_by = uid
    UNION SELECT tenant_id FROM card_prompts WHERE answered_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
