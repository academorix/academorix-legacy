-- ACA-1087 (WEB-4): the seeded provider and status wording, confirmed. CTO decision of 26 Nov 2026 (final),
-- on the owner's ruling of 25 Nov 2026 (all AI is on day one; video AI, public help and packs are off):
--   * the ten sport "AI and analysis" topic chips stay Live (migration 7; their history rows are migration 8's);
--   * the seeded provider and status wording is accepted as it stands (no row changes);
--   * the video AI chip goes back to not-live: migration 5 seeded `/pricing/add-ons/video-analysis` Live ("every
--     add-on is day one", 16 Nov), and video AI is off on day one, so it says Coming.
-- This writes the history row first and then the change, so the Ops status history shows who decided, why and
-- when:
--   * one `website_changes` row (subject `status`, action `owner_decision`, live -> coming, field `status`),
--     dated now; the actor is the nil user id: no operator made the change, the owner's decision (and the CTO's
--     ruling on it) stands in for the second operator's approval, as the reason says;
--   * the chip says Coming with the same sentence as its reason; `changed_by` stays NULL, so a later operator
--     edit is still the first one.
-- Only that one key, and only while it is as migration 5 left it (Live, `changed_by` NULL): a chip an operator
-- has edited since has its own history and is left alone. Idempotent: once the chip says Coming neither
-- statement matches, and a chip that already has this `owner_decision` row gets no second one.
INSERT INTO website_changes (id, subject, subject_key, subject_id, action, from_state, to_state, fields, version, reason, actor_user_id, at)
SELECT gen_random_uuid(), 'status', c.key, NULL, 'owner_decision', 'live', 'coming', ARRAY['status']::text[], NULL,
       'Owner decision (25 Nov 2026; CTO ruling 26 Nov 2026): video AI is off on day one, so the Video analysis add-on says Coming. Set by migration 12; the owner''s decision is the approval.',
       '00000000-0000-0000-0000-000000000000'::uuid, now()
  FROM website_status_chips c
 WHERE c.key = '/pricing/add-ons/video-analysis'
   AND c.status = 'live'
   AND c.changed_by IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM website_changes h
      WHERE h.subject = 'status' AND h.subject_key = c.key AND h.action = 'owner_decision'
        AND h.to_state = 'coming'
   );

UPDATE website_status_chips
   SET status = 'coming',
       changed_at = now(),
       reason = 'Owner decision (25 Nov 2026; CTO ruling 26 Nov 2026): video AI is off on day one, so the Video analysis add-on says Coming. Set by migration 12; the owner''s decision is the approval.'
 WHERE key = '/pricing/add-ons/video-analysis'
   AND status = 'live'
   AND changed_by IS NULL;
