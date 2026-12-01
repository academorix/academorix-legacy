-- Boost on the approved boards (ACA-1521 b1). Number 54: 52 made `boosts`, 53 is ACA-925's.
--
--   reach        the people Meta says saw the advert (Meta's own count; no person in it)
--   sign_ups     the leads Meta reports for the advert (its `lead` action), or NULL while Meta
--                reports none: the console then says "No figures yet", never 0 it did not report
--   meta_review  Meta's review of the advert from the ad's effective status: in_review, approved or
--                not_approved; NULL until Meta says (domain `metaReviewOf`)
--   pause_reason gains `consent_withdrawn`: a family took back the photo consent the advert's
--                picture needs, and the server paused it (it runs again only once every tagged
--                athlete is covered again)
--
-- The picture itself is `meta.imageKey` in the existing jsonb (a key of `site_images`), and what the
-- advert promotes is `meta.promote`: no column for either.
ALTER TABLE boosts
  ADD COLUMN reach       bigint NOT NULL DEFAULT 0,
  ADD COLUMN sign_ups    bigint NULL,
  ADD COLUMN meta_review text NULL;

ALTER TABLE boosts
  ADD CONSTRAINT boosts_reach_check CHECK (reach >= 0 AND (sign_ups IS NULL OR sign_ups >= 0)),
  ADD CONSTRAINT boosts_meta_review_check
    CHECK (meta_review IS NULL OR meta_review IN ('in_review', 'approved', 'not_approved'));

ALTER TABLE boosts DROP CONSTRAINT boosts_pause_reason_check;
ALTER TABLE boosts ADD CONSTRAINT boosts_pause_reason_check
  CHECK (pause_reason IS NULL OR pause_reason IN
    ('member', 'switched_off', 'add_on_ended', 'disconnected', 'consent_withdrawn'));
