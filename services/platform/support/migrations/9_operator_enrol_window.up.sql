-- Ops sign-in without a password (console revamp R1-14). An operator signs in with a passkey or an
-- emailed code and must then hold a second factor before Ops opens. An account with NO second
-- factor may enrol one only while its roster entry is "invited, not yet enrolled": `enrol_until`
-- is set (now + 7 days) when an operator with `roster` invites the entry or resets its factors,
-- and cleared the first time the operator uses Ops with a factor. NULL = an established operator:
-- an account that lost every factor cannot enrol a new one by email alone and must ask a roster
-- holder. Existing entries stay NULL (established; a roster holder resets one that has no factor).
-- No new personal data: a timestamp on a row that already exists.
ALTER TABLE operator_roster ADD COLUMN IF NOT EXISTS enrol_until timestamptz NULL;
