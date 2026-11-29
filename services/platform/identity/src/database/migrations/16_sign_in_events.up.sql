-- identity: the person's sign-in history ("Sign-in & security" → recent sign-ins, BL 12.10).
-- One row per new session, written by identity/sign-in-alert.ts. Global by design (like "user"
-- and known_devices): it belongs to the person, not to an academy. PII: only the COARSE device
-- label ("Chrome" / "macOS") — never the raw user agent or an IP. Rows go with the user.
CREATE TABLE sign_in_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  browser       text NULL,                       -- coarse label, see above
  os            text NULL,
  new_device    boolean NOT NULL,                -- first time this device signed in to the account
  session_id    text NOT NULL                    -- Better Auth session id (not a credential)
);
CREATE INDEX sign_in_events_user_idx ON sign_in_events (user_id, occurred_at DESC);
