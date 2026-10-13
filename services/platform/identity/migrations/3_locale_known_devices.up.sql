-- identity: the language account email is written in, and the browsers / devices an account has
-- signed in from (for the new-sign-in security alert). Both global by design, like "user".

-- Better Auth additional field `user.locale` (en | ar | ru): set when the account is created from the
-- sign-up's language; read by the account mailer and by notifications' recipient lookup.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "locale" text;

-- One row per (user, device). `device_hash` is an HMAC (keyed by the Better Auth secret) of the
-- user id and a COARSE device label ("Chrome on macOS") — never the raw user agent or an IP.
CREATE TABLE known_devices (
  user_id       text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  device_hash   text NOT NULL,                   -- salted hash, see above
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_hash)
);
