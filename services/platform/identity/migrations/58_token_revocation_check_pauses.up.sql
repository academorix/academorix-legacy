-- identity: the revoked-before check's incident pause (ACA-2919 kill switch, CTO FIG-88 30 Nov).
--
-- The check runs while the platform flag identity.tokenRevocationCheck is on (on in development and
-- staging; production starts OFF until the test track's adversarial verify). Once on, it goes off
-- only through this pause: an operator holding platform_config, a fresh second factor and a reason
-- (the reason is kept in the operator trail, never here). A pause ends by itself 60 minutes after
-- it began (the CHECK below bounds it; the code never reads a row past it), or sooner when an
-- operator ends it. One pause at a time (an advisory lock in token-revocation-switch.ts).
--
-- Numbered 58: the next identity number after 57_token_revocations (identity r2, wave r3). Lands
-- after it; Encore skips a number at or below one already applied.
--
-- Global by design (the check is platform-wide), written and read by identity alone. No personal
-- data: the operator's user id and times.
CREATE TABLE token_revocation_check_pauses (
  id         uuid PRIMARY KEY,
  -- The operator who paused it (usr_ public id).
  paused_by  text NOT NULL,
  paused_at  timestamptz NOT NULL,
  resumes_at timestamptz NOT NULL,
  -- Set when an operator ended it before resumes_at.
  resumed_at timestamptz NULL,
  resumed_by text NULL,
  CHECK (resumes_at > paused_at AND resumes_at <= paused_at + interval '60 minutes'),
  CHECK ((resumed_at IS NULL) = (resumed_by IS NULL))
);

CREATE INDEX token_revocation_check_pauses_open_idx
  ON token_revocation_check_pauses (paused_at DESC) WHERE resumed_at IS NULL;
