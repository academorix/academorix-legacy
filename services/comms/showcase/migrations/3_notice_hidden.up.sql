-- ACA-683 promotion #8c (ACA-2964), behind the platform flag `staffPhoto.hideUnacknowledgedPublished`
-- (off everywhere until the adversarial verify): a published output that carries a staff photo whose
-- staff member has not acknowledged the photo notice line is hidden from families, never deleted.
--
--   outputs.notice_hidden_at   set while hidden: files holds the output's community copies (and any
--                              copy of them), so the community signs them for nobody; cleared by the
--                              take-down sweep by itself once the acknowledgement lands (or the flag
--                              is off). The output's own file and Showcase's console views are
--                              unchanged. Not a take-down: the row, the post and the objects stay.

ALTER TABLE outputs ADD COLUMN notice_hidden_at timestamptz NULL;
