-- Organizations (Stripe-style): who belongs to an account above its academies.
-- Global registry like accounts / tenants (no tenant_id, no RLS): it spans academies by design,
-- so the boundary is code — GET /me/organizations filters on the caller's own user id.
-- Per-academy access still comes from iam grants; this row only decides which organizations the
-- switcher lists and who may manage the organization (create academies, members).
-- Existing accounts get no rows (owners are not knowable from this database); self-serve
-- sign-up writes the founder's row from now on.

CREATE TABLE account_members (
  account_id uuid NOT NULL REFERENCES accounts (id),
  user_id    text NOT NULL,                      -- identity user id (AuthData.userID)
  role       text NOT NULL,                      -- owner | admin | viewer
  created_at timestamptz NOT NULL,
  PRIMARY KEY (account_id, user_id)
);
CREATE INDEX account_members_user_idx ON account_members (user_id);
