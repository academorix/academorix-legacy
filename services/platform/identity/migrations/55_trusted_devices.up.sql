-- ACA-2770: "Don't ask again on this device", a trusted-device record we own (trusted-devices.ts; the
-- rules and the threat model in trusted-device-rule.ts).
-- Numbered 55 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 52 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (48 on the w8 line).
-- 54 is the change-email table (ACA-2771).
--
-- trusted_devices: one row per account and device the person chose to trust after proving their
-- authenticator app at sign-in. The device holds an opaque random token: a browser in a `__Host-`
-- cookie (HttpOnly, Secure, host-only), the phone app in its secure storage. The row keeps only a keyed
-- HMAC of it (`token_hash`, and the one before the last rotation in `prev_token_hash`, so a copied token
-- shown after the device moved on is recognised as a reuse). The token is replaced on every use.
--
-- A row lets the NEXT password sign-in of the same account on the same kind of device skip the second
-- step, never a step-up, until `expires_at` (at most 30 days after it was made, and never longer than
-- the platform's and every academy's `security.trustedDevice.days` allow at the moment of use). Never
-- for an operator, an authority official, or a role an academy marks "always ask".
--
-- Personal data: the coarse device label (`browser`, `os`: "Chrome" / "macOS", never a user agent or an
-- address), the kind of client, and when it was made and last used (AGENTS.md PII). Global by design,
-- like "session": an account belongs to the person, not to an academy; every read and write is by the
-- token's HMAC or by the caller's own user id (code-enforced). Rows go with the account (ON DELETE
-- CASCADE, the erase), when they expire (the daily sweep), and on every account change that must void
-- them (a password change or reset, an email change or its undo, a factor reset, a recovery, two-step
-- turned off).
CREATE TABLE trusted_devices (
  id               uuid PRIMARY KEY,
  user_id          text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  -- HMAC-SHA256 (base64url, 43 characters) of the device's token; never the token.
  token_hash       text NOT NULL UNIQUE CHECK (char_length(token_hash) = 43),
  prev_token_hash  text NULL CHECK (prev_token_hash IS NULL OR char_length(prev_token_hash) = 43),
  client           text NOT NULL CHECK (client IN ('web', 'app')),
  browser          text NOT NULL CHECK (char_length(browser) BETWEEN 1 AND 40),
  os               text NULL CHECK (os IS NULL OR char_length(os) BETWEEN 1 AND 40),
  -- The sign-in session it was made from: one device per sign-in.
  session_id       text NOT NULL UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at     timestamptz NULL,
  expires_at       timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days')
);
CREATE INDEX trusted_devices_user ON trusted_devices (user_id, created_at);
CREATE INDEX trusted_devices_prev ON trusted_devices (prev_token_hash) WHERE prev_token_hash IS NOT NULL;
CREATE INDEX trusted_devices_expiry ON trusted_devices (expires_at);

-- Better Auth's own "trust this device" rows are retired: identity no longer lets the two-factor plugin
-- make them (trusted-device-plugin.ts), and the ones it made skipped the second step for anybody, an
-- operator or an official too. Their browsers are asked for the second step once more.
DELETE FROM verification WHERE identifier LIKE 'trust-device-%';
