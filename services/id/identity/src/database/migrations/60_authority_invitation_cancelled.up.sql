-- ACA-4044: removing an official cancels their pending authority invitations.
--
-- Numbered 60 in the one identity sequence on development (59 is membership_end_account_deleted).
--
-- Removing an official (authority-members.action.ts removeAuthorityMember) cancels, in the same
-- transaction, every pending invitation of that authority the official SENT (their own address
-- included) or that is ADDRESSED to their account's address. A removed administrator can no longer
-- rejoin with an invitation they sent themselves, and an old invitation to them can't undo the
-- removal. A cancelled invitation is never usable again: the lookup answers `unknown` and accepting
-- it is refused. The row stays for the record.
--
--   cancelled_at      when it was cancelled; NULL while it is not
--   cancelled_reason  member_removed (a fixed word)
--
-- No new personal data: a time and a fixed word. Each cancellation is a security event with the
-- invitation's id and the reason word only (`authority.invitation.cancelled`).
ALTER TABLE authority_invitations ADD COLUMN IF NOT EXISTS cancelled_at timestamptz NULL;
ALTER TABLE authority_invitations ADD COLUMN IF NOT EXISTS cancelled_reason text NULL;
ALTER TABLE authority_invitations DROP CONSTRAINT IF EXISTS authority_invitations_cancelled_check;
ALTER TABLE authority_invitations ADD CONSTRAINT authority_invitations_cancelled_check
  CHECK ((cancelled_at IS NULL AND cancelled_reason IS NULL)
      OR (cancelled_at IS NOT NULL AND cancelled_reason IN ('member_removed')));

-- The removal finds an authority's pending invitations by sender or by address.
CREATE INDEX IF NOT EXISTS authority_invitations_pending_idx
  ON authority_invitations (authority_id, invited_by, email_hash)
  WHERE used_at IS NULL AND cancelled_at IS NULL;
