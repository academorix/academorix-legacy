-- ACA-2144 (owner decision 23 Nov): the invite link is read once.
--   code_hash          SHA-256 of the short code the email carries (`/i/K7QM-4XPA`); the long token
--                      never leaves the server again. NULL on invites sent before this change.
--   exchanged_at       when the link (code, or an older email's token) was exchanged: single-use.
--   marker_hash        SHA-256 of the httpOnly pending-invite cookie the exchange set; cleared on accept.
--   marker_expires_at  when that cookie stops counting (an hour, never past `expires_at`).
-- No new PII (hashes and times only). RLS on the table is unchanged (ENABLE + FORCE, migration 2);
-- the one cross-academy read (a code's tenant, iam/invites.ts `tenantOfCode`) uses the bypass clause.
ALTER TABLE staff_invites ADD COLUMN code_hash text NULL;
ALTER TABLE staff_invites ADD COLUMN exchanged_at timestamptz NULL;
ALTER TABLE staff_invites ADD COLUMN marker_hash text NULL;
ALTER TABLE staff_invites ADD COLUMN marker_expires_at timestamptz NULL;
CREATE UNIQUE INDEX staff_invites_code_idx ON staff_invites (code_hash) WHERE code_hash IS NOT NULL;
CREATE UNIQUE INDEX staff_invites_marker_idx ON staff_invites (tenant_id, marker_hash)
  WHERE marker_hash IS NOT NULL;
