-- CTO decision (28 Nov 2026): the Ads connector add-on is off sale until it connects something. The price book
-- says `launchState: "soon"` for it (`pricing-catalogue.ts` in `@academorix/domain`), so `status-rule.ts` caps
-- the two chips that stand for it at Coming: `/product/marketing#ads` and `/pricing/add-ons/ads-connector`.
-- Migration 5 seeded both Live ("every add-on is day one", 16 Nov). The code ceiling outranks a stored chip, an
-- operator's edit included (`setWebsiteStatus` refuses anything higher than Coming for them), so this sets both
-- to Coming whatever `changed_by` says, and leaves `changed_by` as it is:
--   * one `website_changes` row per chip that is not Coming yet (subject `status`, action `owner_decision`,
--     its state to coming, field `status`), dated now; the actor is the nil user id: no operator made the
--     change, and the CTO's decision stands in for the second operator's approval, as the reason says;
--   * the chip says Coming with the same sentence as its reason.
-- Only these two keys. Idempotent: once a chip says Coming neither statement matches it.
INSERT INTO website_changes (id, subject, subject_key, subject_id, action, from_state, to_state, fields, version, reason, actor_user_id, at)
SELECT gen_random_uuid(), 'status', c.key, NULL, 'owner_decision', c.status, 'coming', ARRAY['status']::text[], NULL,
       'CTO decision (28 Nov 2026): the Ads connector is off sale until it connects something, so it says Coming. Set by migration 13; the CTO''s decision is the approval.',
       '00000000-0000-0000-0000-000000000000'::uuid, now()
  FROM website_status_chips c
 WHERE c.key IN ('/product/marketing#ads', '/pricing/add-ons/ads-connector')
   AND c.status <> 'coming';

UPDATE website_status_chips
   SET status = 'coming',
       changed_at = now(),
       reason = 'CTO decision (28 Nov 2026): the Ads connector is off sale until it connects something, so it says Coming. Set by migration 13; the CTO''s decision is the approval.'
 WHERE key IN ('/product/marketing#ads', '/pricing/add-ons/ads-connector')
   AND status <> 'coming';
