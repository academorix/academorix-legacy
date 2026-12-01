-- ACA-2776: a guardian helps a minor back into their own login (own-login-help.ts). Additive.
--
-- 1. The academy's custody record as a fact the server can act on: `parental_authority` is false
--    when staff recorded that this guardian holds no parental authority (the custody note says
--    why, in words). Such a guardian can't help the child back into their login. Every existing
--    link keeps the authority it was assumed to have (true). guardian_links keeps its RLS
--    ENABLE + FORCE (1_people).
ALTER TABLE guardian_links ADD COLUMN parental_authority boolean NOT NULL DEFAULT true;

-- 2. The athlete's new sign-in invite may go by text only (`sms`), to the number the athlete's own
--    account verified (notifications reads it at send time; the row stores no number). family_invites
--    keeps its RLS ENABLE + FORCE (5_family_invites).
ALTER TABLE family_invites DROP CONSTRAINT IF EXISTS family_invites_channel_check;
ALTER TABLE family_invites ADD CONSTRAINT family_invites_channel_check
  CHECK (channel IN ('email', 'paper', 'sms'));
