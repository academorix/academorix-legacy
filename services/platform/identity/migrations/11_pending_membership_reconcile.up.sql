-- The hourly reconcile (identity/pending-reconcile.ts) lists pending memberships across users;
-- the policy admits that read only for the transaction that sets app.reconcile, and only rows
-- still pending (inert). It is read-only: writes keep the tenant/user policy.
CREATE POLICY memberships_reconcile_read ON memberships FOR SELECT
  USING (status = 'pending' AND current_setting('app.reconcile', true) = 'on');
