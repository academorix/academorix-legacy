-- ACA-2771: change email (a code to the new address; the old one told, with a 7-day undo), an owner or
-- admin's proposed change for a staff member, and the personal sign-in history.
-- Numbered 54 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 51 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (47 on the w7 line). 53 is the account-change table (ACA-2772).
--
-- 1. email_changes: one row per change of an account's address, from the request to the end of its
--    undo window (email-change.ts, email-change-proposal.ts; rules in email-change-rule.ts).
--      pending    asked for (by the person after a step-up, or proposed by an owner or admin of one of
--                 their academies); the code mailed to the new address is kept only as an HMAC keyed
--                 by the Better Auth secret with the row id in it. `taken`: the new address belongs to
--                 another account (or is held for another account's undo), so no code was mailed and
--                 no code will ever confirm it; the asker's answer is the same as for a free address.
--      confirmed  the code was typed by the account itself: "user".email is the new address now;
--                 `previous_email` is held for the undo until `undo_until` (7 days), and the undo
--                 link mailed to it is kept only as its SHA-256.
--      undone     "This wasn't me" put the previous address back (every session ended, recovery opened).
--      cancelled  withdrawn by the person or the proposing academy, replaced by a newer request, or
--                 spent by too many wrong codes.
--    At most one pending change per account (partial unique index). A confirmed change inside its undo
--    window HOLDS its previous address: no other account may be created with it or move to it until
--    the window ends (email-change-store.ts `addressHeld`), so the undo can always put it back.
--    Personal data: the new address and the previous one (the person's own), the proposing staff
--    member's public id and the academy's id. Global by design, like "user": an account belongs to
--    the person, not to an academy; a proposal names its academy, and the academy's endpoints filter by
--    the caller's own academy (code-enforced). Rows go with the account (erase) and are swept 30 days
--    after their window ends (sign-in-residue.ts).
-- 2. sign_in_events gains how the sign-in was made (`method`, a word), the edge's ISO country code
--    (`country`: a country, never a city or an IP address) and its `outcome` (succeeded, a wrong
--    password, password sign-in paused). A refused try has no session, so `session_id` may be null.
--    Kept 90 days (the daily sweep) and deleted with the account by the erase.
CREATE TABLE email_changes (
  id                 uuid PRIMARY KEY,
  user_id            text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  status             text NOT NULL CHECK (status IN ('pending', 'confirmed', 'undone', 'cancelled')),
  new_email          text NOT NULL,
  -- The new address belongs to someone else: no code was mailed; nothing confirms it.
  taken              boolean NOT NULL DEFAULT false,
  code_hash          text NULL,
  attempts           integer NOT NULL DEFAULT 0,
  code_expires_at    timestamptz NOT NULL,
  -- An owner's or admin's proposal (`usr_…`) and their academy; null for the person's own request.
  proposed_by        text NULL,
  proposed_tenant_id uuid NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  confirmed_at       timestamptz NULL,
  previous_email     text NULL,
  undo_token_hash    text NULL,
  undo_until         timestamptz NULL,
  ended_at           timestamptz NULL,
  CHECK ((proposed_by IS NULL) = (proposed_tenant_id IS NULL)),
  CHECK (status <> 'confirmed' OR (previous_email IS NOT NULL AND undo_until IS NOT NULL))
);
CREATE UNIQUE INDEX email_changes_one_pending ON email_changes (user_id) WHERE status = 'pending';
CREATE UNIQUE INDEX email_changes_undo_token ON email_changes (undo_token_hash)
  WHERE undo_token_hash IS NOT NULL;
CREATE INDEX email_changes_held ON email_changes (lower(previous_email), undo_until)
  WHERE status = 'confirmed';
CREATE INDEX email_changes_user ON email_changes (user_id, created_at DESC);

ALTER TABLE sign_in_events ADD COLUMN method text NULL;
ALTER TABLE sign_in_events ADD COLUMN country text NULL CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');
ALTER TABLE sign_in_events ADD COLUMN outcome text NOT NULL DEFAULT 'succeeded'
  CHECK (outcome IN ('succeeded', 'password_failed', 'locked'));
ALTER TABLE sign_in_events ALTER COLUMN session_id DROP NOT NULL;
CREATE INDEX sign_in_events_occurred_idx ON sign_in_events (occurred_at);
