-- The Meta card's Instagram account (ACA-1521 round 2, D5). Number 56: 55 is the boost approval step-up;
-- no other branch on the hub uses 56 in marketing (checked 29 Nov).
--
--   instagram_name  the @username of the Instagram account Meta links to the chosen Facebook page, by its
--                   name only (Instagram's own rule: letters, digits, "." and "_", at most 30). Never the
--                   account's id or anything else Meta sends. NULL until a page is chosen, when the page
--                   has none, or when Meta does not share it; cleared when the page changes and on
--                   disconnect. Display only: nothing is sent to Meta from it.
ALTER TABLE meta_ad_connections ADD COLUMN instagram_name text NULL;

ALTER TABLE meta_ad_connections
  ADD CONSTRAINT meta_ad_connections_instagram_name_check
    CHECK (instagram_name IS NULL
      OR (instagram_name ~ '^[A-Za-z0-9._]{1,30}$' AND page_id IS NOT NULL));
