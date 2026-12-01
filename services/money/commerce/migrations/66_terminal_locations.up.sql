-- Desk hardware wave h5 (ACA-2792): the card terminal's Stripe location on the academy's own Stripe account, one per
-- academy. Stripe Terminal needs a location (the desk's name and address) before a reader or Tap to Pay can connect,
-- and a connection token is limited to it. Ids, the desk's name and its country only: the address itself is kept by
-- Stripe, never here; no person, no card, no secret. A location made on an earlier account is ignored (the code
-- compares `account_ref` with the academy's current account). Deleted with the tenant (erasure).
CREATE TABLE terminal_locations (
  tenant_id    uuid PRIMARY KEY,
  account_ref  text NOT NULL,                   -- acct_… the location was created on
  location_ref text NOT NULL,                   -- tml_…
  display_name text NOT NULL,                   -- the desk's name as staff typed it (at most 100 characters)
  country      text NOT NULL,                   -- ISO 3166 alpha-2, the account's country
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);
ALTER TABLE terminal_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE terminal_locations FORCE ROW LEVEL SECURITY;
CREATE POLICY terminal_locations_tenant_isolation ON terminal_locations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY terminal_locations_migration_bypass ON terminal_locations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
