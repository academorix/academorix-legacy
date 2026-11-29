-- Referral programme (row 15.25). Additive. The code a new family typed or followed (`?ref=`)
-- on the registration form; marketing resolves it when the child is placed
-- (`athlete-registered.referralCode`). Stored canonical (8 chars) or NULL; never validated here.
ALTER TABLE registrations ADD COLUMN referral_code text NULL;
