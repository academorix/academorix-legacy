-- ACA-2783: session tokens hardened. A bearer client (the phone app, the desktop app) trades its
-- Better Auth session token for an access JWT (ten minutes) and a single-use refresh token; each
-- refresh spends the token and issues the next one of the same FAMILY (refresh-tokens.ts, rules in
-- refresh-token-rule.ts).
--
-- Numbered 51 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 48 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (44 on the w5 line).
--
-- Global by design, like "session" (credentials are not tenant data): every read and write is by the
-- token's hash or by a session id the server already holds, never by a client-supplied tenant.
-- Not personal data beyond the user id and the client word: the token is kept only as its SHA-256.

-- "refreshBound": the session's own token was traded for a family. From then on it is refused as a
-- bearer, as a cookie and on every /auth/* route (auth.ts, api.ts); only the family's access JWT
-- works. Set only by identity; never input. An older app never trades it: its session stays unbound.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "refreshBound" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS refresh_families (
  id            uuid PRIMARY KEY,
  -- The session the family carries. Not a foreign key: the delete trigger below ends the family
  -- with its reason first; a family whose session is gone is dead either way (every read joins it).
  session_id    text NOT NULL,
  user_id       text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  client        text NOT NULL CHECK (client IN ('mobile', 'desktop')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- The last refresh (the family's idle window counts from it).
  last_used_at  timestamptz NOT NULL DEFAULT now(),
  ended_at      timestamptz NULL,
  ended_reason  text NULL CHECK (
    ended_reason IS NULL
    OR ended_reason IN ('reuse', 'idle', 'expired', 'signed_out', 'session_ended')
  ),
  CHECK ((ended_at IS NULL) = (ended_reason IS NULL))
);
-- One live family per session.
CREATE UNIQUE INDEX IF NOT EXISTS refresh_families_live_session
  ON refresh_families (session_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS refresh_families_user ON refresh_families (user_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  -- SHA-256 of the token, base64url (43 characters). The token itself is never stored.
  token_hash  text PRIMARY KEY CHECK (char_length(token_hash) = 43),
  family_id   uuid NOT NULL REFERENCES refresh_families (id) ON DELETE CASCADE,
  -- 1 for the token /tokens/start issued, +1 per refresh.
  generation  integer NOT NULL CHECK (generation >= 1),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  -- Spent: a second presentation is a reuse (the family and its session end).
  used_at     timestamptz NULL,
  UNIQUE (family_id, generation)
);

-- Every way a session ends (sign out, sign out everywhere, a password change with "sign out other
-- devices", a recovery or reset, an expired session swept by Better Auth, an erase) ends its live
-- families. A family already ended keeps its first reason (a reuse stays a reuse).
CREATE OR REPLACE FUNCTION refresh_families_end_with_session() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE refresh_families
    SET ended_at = now(), ended_reason = 'session_ended'
    WHERE session_id = OLD.id AND ended_at IS NULL;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS session_ends_refresh_families ON "session";
CREATE TRIGGER session_ends_refresh_families
  AFTER DELETE ON "session"
  FOR EACH ROW EXECUTE FUNCTION refresh_families_end_with_session();
