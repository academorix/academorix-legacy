-- Organizations above academies (BL 2.12, LAUNCH-PLAN "Organizations and academies"):
-- an organization role (tenancy.account_members: owner | admin | viewer) is LAYERED on per-academy
-- grants. Holding it gives the matching role on each in-reach academy's root; this column tags
-- those grants with the organization (accounts.id, public acc_…) so that changing or removing the
-- organization role revokes exactly them and never a grant the academy gave directly.
--
--   origin_account_id  NULL = given in the academy (Access UI, invites, founder, guardian link);
--                      set = materialised from an organization role by tenancy (internal
--                      iam.syncOrganizationGrant). Soft revocation as for every grant.
--
-- RLS: grants keeps ENABLE + FORCE and its policies from 1_grants; column + index only.

ALTER TABLE grants ADD COLUMN origin_account_id uuid NULL;

-- Find a member's organization grants in one academy (sync / revoke).
CREATE INDEX grants_origin_idx ON grants (tenant_id, origin_account_id, subject_user_id)
  WHERE origin_account_id IS NOT NULL AND revoked_at IS NULL;
