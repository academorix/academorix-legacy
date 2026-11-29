-- Guests of an organization that requires single sign-on (owner decision, option A, FIG-88): a guest
-- (an address on none of the organization's verified single sign-on domains) never holds an owner or
-- admin role there. Granting one is refused (organizations.ts); a guest found holding one at sign-in
-- is refused and the grant is flagged here (`guest_flagged_at`, org-sso-sign-in.ts), with an audit
-- line in each academy. Cleared when the role is changed to one a guest may hold.
ALTER TABLE account_members ADD COLUMN IF NOT EXISTS guest_flagged_at timestamptz NULL;
