-- Operator-issued academy invites (invite-only sign-up, row sec-invite-only). While public
-- sign-up is closed (staging, production) an academy can only be founded with a valid invite
-- code. Only the SHA-256 of the code is stored; the code itself is shown once to the operator.
-- Global by design, like accounts: operator tooling issued before any tenant exists. Read and
-- written by tenancy only (code-enforced; no tenant data, no person beyond an optional address).
CREATE TABLE academy_invites (
  id           uuid PRIMARY KEY,
  code_hash    text NOT NULL UNIQUE,
  email        text NULL CHECK (email = lower(email)), -- when set, only that address may redeem
  note         text NOT NULL DEFAULT '',                -- the operator's reminder; never shown to the invitee
  created_by   text NOT NULL,                           -- usr_… of the operator
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  redeemed_at  timestamptz NULL,
  redeemed_by  text NULL,                               -- usr_… of the founder
  revoked_at   timestamptz NULL
);
CREATE INDEX academy_invites_open_idx ON academy_invites (expires_at)
  WHERE redeemed_at IS NULL AND revoked_at IS NULL;
