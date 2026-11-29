-- people: family invites can be held (backlog J6). An import that loads athletes and guardians
-- can create each guardian's invite as `held`: nothing is sent and the token is never shown.
-- Staff send the held invites later with one action (`POST /people/invites/send-held`), which
-- mints a fresh token and moves them to `sent`. No new table: family_invites keeps its RLS
-- ENABLE + FORCE (5_family_invites).

ALTER TABLE family_invites DROP CONSTRAINT IF EXISTS family_invites_status_check;
ALTER TABLE family_invites ADD CONSTRAINT family_invites_status_check
  CHECK (status IN ('held', 'sent', 'accepted', 'revoked', 'expired'));
