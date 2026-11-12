-- One Stripe account, one academy (audit 1, L3). Without this, an owner could link the same
-- existing account to two academies: every webhook is attributed to the first owner in
-- provider_refs, so the second academy's families pay and stay unpaid. The link is also checked
-- (clear message) before this index is reached. RLS is unchanged.
CREATE UNIQUE INDEX connect_accounts_account_ref_key ON connect_accounts (account_ref);
