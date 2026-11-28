-- development: the Consent Centre's Photos answer (ACA-1207). The card photo panel and the generic
-- Photos row write safety's Consent Centre, and their withdraw wording promises the photo leaves
-- the player card, the card is no longer shared as a picture and the stylised avatar is deleted.
-- Until now development only followed people's guardian-link answer, so a Consent Centre "no" did
-- none of that. `photo_consent` stays the column every reader uses and becomes the effective
-- answer: the guardians' yes (`guardian_photo_consent`, people) and no Consent Centre "no"
-- (`cc_photo`, ordered by `cc_photo_at`, the decision row's own time).
--
-- RLS: dev_athletes keeps ENABLE + FORCE and its tenant policies; three columns. The backfill
-- copies each row's own value, so it runs with the bypass as migration 11 does.
ALTER TABLE dev_athletes
  ADD COLUMN guardian_photo_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN cc_photo boolean NULL,
  ADD COLUMN cc_photo_at timestamptz NULL;
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE dev_athletes SET guardian_photo_consent = photo_consent;
SELECT set_config('app.bypass_rls', '', false);
