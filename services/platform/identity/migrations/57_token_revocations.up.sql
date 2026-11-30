-- identity: revoked-before stamps (ACA-2919, CTO 30 Nov; ACA-2773 removal uses them too).
--
-- An ended session stops working at once. Every way of ending a member's sessions ("This wasn't
-- me", "Sign out everywhere", a password reset, an operator or staff factor reset or an approved
-- recovery, an account claimed or purged, an account deletion, a recovery cancelled, a guardian's
-- login help, an address change undone, an account merged away) moves the member's stamp for every
-- academy (scope '*'); a removal
-- from one academy, leaving it or a directory deprovisioning moves that academy's stamp (scope =
-- the tenant's uuid). The authHandler refuses every credential issued before a stamp that covers
-- it (token-revocation.ts), reading these rows through a cache of at most 5 seconds and refusing
-- when they can't be read.
--
-- Numbered 57 (identity r2, wave r3; first cut as 58 on fix/aca-2919-revoked-before): the next
-- number after the identity stack. Development's identity max is 42 (ACA-2901 wasnt_me_links);
-- 43-44 are the ai w4 re-cut (oauth server, chain wave a1); the identity stack takes 45-55 and
-- wave w10 56 (account_merges). The applied number on staging is 41 (read from git at a862194bcd,
-- the commit staging runs, not from a live read). This file lands after all of them (Encore skips
-- a number at or below one already applied).
--
-- Global by design, like "session": read before any academy is active, by the member's id from
-- the verified credential only (code-enforced). No personal data: ids, a time and a cause word.
CREATE TABLE token_revocations (
  user_id        text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  -- '*' = every academy; otherwise the academy's tenant uuid.
  scope          text NOT NULL CHECK (
                   scope = '*'
                   OR scope ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  revoked_before timestamptz NOT NULL,
  cause          text NOT NULL CHECK (cause IN (
                   'wasnt_me', 'sign_out_everywhere', 'password_reset', 'factor_reset',
                   'account_claimed', 'unproven_access', 'account_deleted',
                   'recovery_cancelled', 'login_help', 'email_change_undone', 'account_merged',
                   'removed', 'left', 'deprovisioned')),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope),
  -- An academy cause names an academy; every other cause covers every academy.
  CHECK ((cause IN ('removed', 'left', 'deprovisioned')) = (scope <> '*'))
);
