-- community: posts.tagged_athlete_ids holds public athlete ids only (ACA-3001, CTO 1 Dec).
--
-- Every writer already checks each tag against the caller's reach (tagFacts + fromPublicId), and the
-- post_versions copy uses the shared escaped pgArrayLiteral (ACA-683). This CHECK makes the database
-- hold the same invariant without relying on code: every element is `ath_` + 26 Crockford base32
-- characters (the first 0-7, so the body fits 128 bits), exactly what fromPublicId("athlete") accepts,
-- and no element is NULL. An empty array stays allowed (a post that tags nobody).
--
-- NOT VALID: new and updated rows are checked from now on; existing rows are not re-read during the
-- deploy (every stored tag came through the same checks). `ALTER TABLE posts VALIDATE CONSTRAINT
-- posts_tagged_athlete_ids_public` can follow once a read-only count on each environment is zero.
--
-- RLS: posts keeps ENABLE + FORCE and its tenant policy; one check, no data change.
ALTER TABLE posts
  ADD CONSTRAINT posts_tagged_athlete_ids_public CHECK (
    array_position(tagged_athlete_ids, NULL) IS NULL
    AND array_to_string(tagged_athlete_ids, ',')
      ~ '^(ath_[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}(,ath_[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25})*)?$'
  ) NOT VALID;
