-- Spec 055 CD-22, review of the sharing path (2026-11-12).
--
-- 1. The record of a post that left the academy outlives the post. It was deleted with it (ON
--    DELETE CASCADE), so after an author's account erasure or the retention purge a consent
--    withdrawal found nothing and nobody was told to take the text down on the channel. The
--    record holds ids, the channel's name and the sender; it stays until the academy is erased.
ALTER TABLE external_publications DROP CONSTRAINT IF EXISTS external_publications_post_id_fkey;

-- 2. The take-down notice is durable: set only once the notice was handed to notifications, so a
--    failed hand-off is sent again by the 15-minute job instead of being lost.
ALTER TABLE external_publications ADD COLUMN notified_at timestamptz NULL;

-- 3. The sender's confirmation that the text names no athlete who isn't tagged (who = published_by).
ALTER TABLE external_publications ADD COLUMN text_confirmed boolean NOT NULL DEFAULT false;

-- 4. state gains: unconfirmed (the provider never answered, so the text may be there) and
--    take_down (the post was removed, or is under child-safety review, inside the academy).
--    withdrawn_kind gains: removed | review.
--    (Both are text columns: nothing to alter.)

-- 5. One standing record per post and channel: two sends at the same moment can't both go out.
--    An older duplicate (none expected: the flag is off outside development) is kept as
--    unconfirmed, which a withdrawal still reaches.
UPDATE external_publications e SET state = 'unconfirmed'
 WHERE e.state IN ('sending', 'sent')
   AND EXISTS (SELECT 1 FROM external_publications n
                WHERE n.tenant_id = e.tenant_id AND n.post_id = e.post_id
                  AND n.channel_id = e.channel_id AND n.state IN ('sending', 'sent')
                  AND (n.created_at, n.id) > (e.created_at, e.id));
CREATE UNIQUE INDEX external_publications_standing_uq
  ON external_publications (tenant_id, post_id, channel_id) WHERE state IN ('sending', 'sent');
-- Take-down notices still to hand over (usually none).
CREATE INDEX external_publications_unnotified_idx
  ON external_publications (tenant_id) WHERE notified_at IS NULL AND state IN ('consent_withdrawn', 'take_down');
