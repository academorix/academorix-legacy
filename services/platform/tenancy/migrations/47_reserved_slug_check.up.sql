-- ACA-952 (PL-2): a data check, no data change. `send`, `bounce`, `preview` and `turbo` joined the
-- reserved workspace slugs (`RESERVED_WORKSPACE_SLUGS`, @academorix/domain; `staging` already was).
-- A reserved slug is never a sign-in host: identity's positive rule refuses `<reserved>.<apex>`
-- as an Origin or a return address without asking tenancy. So no academy and no organization may
-- hold one, as its address or as an old address still inside its 90-day redirect window.
--
-- This migration proves it in every environment: it fails, naming the slug, when one is held.
-- The fix is to change that academy's (or organization's) address first, then deploy again. It
-- never renames anything itself (an address change is the academy owner's, with its redirect).

DO $$
DECLARE
  held text;
BEGIN
  SELECT s INTO held FROM (
    SELECT slug AS s FROM tenants
     WHERE slug IN ('send', 'bounce', 'preview', 'staging', 'turbo')
    UNION ALL
    SELECT previous_slug FROM tenants
     WHERE previous_slug IN ('send', 'bounce', 'preview', 'staging', 'turbo')
       AND previous_slug_until > now()
    UNION ALL
    SELECT slug FROM accounts
     WHERE slug IN ('send', 'bounce', 'preview', 'staging', 'turbo')
    UNION ALL
    SELECT previous_slug FROM accounts
     WHERE previous_slug IN ('send', 'bounce', 'preview', 'staging', 'turbo')
       AND previous_slug_until > now()
  ) AS h LIMIT 1;
  IF held IS NOT NULL THEN
    RAISE EXCEPTION 'reserved workspace slug "%" is held by an academy or organization: change its address before this release (ACA-952)', held;
  END IF;
END $$;
