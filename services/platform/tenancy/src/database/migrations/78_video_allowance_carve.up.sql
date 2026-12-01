-- The Video Analytics packs move to services/vision/video-allowance (ACA-2796), behind
-- `carve.video_allowance.enabled` (global, off everywhere).
--
-- Each service has its own database, so the rows can't be copied by SQL here: video-allowance
-- copies an academy's packs and spends on its first call with the flag on, reading them AS the
-- academy through `tenancy.exportVideoTopUps` (RLS applies), ids kept. That read stamps
-- `carved_at` on every row it hands over, so an operator can see what moved and the follow-up
-- (the release after the flag is on in production) can drop these two tables knowing every row
-- went across. Until then the tables stay as they are: with the flag off tenancy still serves from
-- them, and turning the flag off again serves them again.
--
-- Additive only: a nullable column each, no rewrite, no data change.

ALTER TABLE video_top_ups ADD COLUMN carved_at timestamptz NULL;
ALTER TABLE video_top_up_spends ADD COLUMN carved_at timestamptz NULL;

COMMENT ON TABLE video_top_ups IS
  'Carved to services/vision/video-allowance (ACA-2796); read-only once carve.video_allowance.enabled is on; dropped in the release after';
COMMENT ON TABLE video_top_up_spends IS
  'Carved to services/vision/video-allowance (ACA-2796); read-only once carve.video_allowance.enabled is on; dropped in the release after';
