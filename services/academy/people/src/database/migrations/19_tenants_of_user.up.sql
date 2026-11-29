-- people: which academies hold records about one identity user (member account erasure).
--
-- `identity.account-erased` names a user, not an academy, and people has no table that lists a
-- user's academies (family_invite_inbox only knows invitees). Same pattern as migration 18's
-- `athletes_owing_facts_tenants()`: one function reads under the bypass policy for this single
-- statement, returns tenant ids ONLY (no row, no name, no contact value), and turns the bypass
-- off before it returns. The caller then enters each academy under its own RLS context
-- (`withTenant`). Application code never sets `app.bypass_rls`.
--
-- `SET search_path` is pinned on the function (it runs with the bypass on, so an object a caller
-- shadowed earlier on its own search_path must never be resolved).
--
-- No new table; every tenant table keeps RLS ENABLE + FORCE and its tenant policy.
CREATE OR REPLACE FUNCTION people_tenants_of_user(uid uuid, public_id text) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM guardians WHERE user_id = uid
    UNION SELECT tenant_id FROM guardian_links WHERE user_id = uid
    UNION SELECT tenant_id FROM athletes WHERE user_id = uid
    UNION SELECT tenant_id FROM family_invites WHERE guardian_user_id = uid
    UNION SELECT tenant_id FROM registrations
           WHERE guardian->>'userId' = public_id
    UNION SELECT tenant_id FROM waitlist_entries WHERE guardian_user_id = uid
    UNION SELECT tenant_id FROM offers WHERE guardian_user_id = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
