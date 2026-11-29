-- Better Auth phone-number plugin (backlog 13.3): the account's phone for OTP sign-in. Global by
-- design, like "user". Unique so one number signs in one account.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "phoneNumber" text UNIQUE;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "phoneNumberVerified" boolean;
