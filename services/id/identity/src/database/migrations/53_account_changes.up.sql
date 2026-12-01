-- ACA-2772: a security email and an audit event for every account change (account-change.ts,
-- account-events.ts).
-- Numbered 53 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 50 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (46 on the w7 line).
--
-- 1. account_changes: one row per account change already told (security event, audit rows, the
--    email, the push, the operator trail), keyed by a SHA-256 of the account, the event and the
--    change's own stable key, so a retried hook, a retried request or two instances never tell one
--    change twice, and one account's change never stands for another's.
--    The user id, the event word and the hash only. Swept after 30 days by the daily sign-in residue
--    job (sign-in-residue.ts) and deleted with the account by the erase.
-- 2. known_countries: the countries an account has signed in from, for the "new country" alert, as
--    HMACs (keyed by the Better Auth secret) of (user id, country code), like known_devices: never the
--    code itself, a city or an IP address.
--
-- Global by design, like "user", known_devices and security_events: an account belongs to the
-- person, not to an academy. Code-enforced (identity only).
CREATE TABLE account_changes (
  dedupe_hash text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  event       text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_changes_at ON account_changes (at);
CREATE INDEX account_changes_user ON account_changes (user_id);

CREATE TABLE known_countries (
  user_id       text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  country_hash  text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, country_hash)
);
