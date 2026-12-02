-- community: pinned and poster posts (ACA-881, CTO ruling 26 Nov). A space is a scope node the
-- member can already see; no new table and no membership. A moderator of a space pins a published
-- post on that node, until a date or until unpinned; at most three pins are in force per node
-- (checked in code under a per-node transaction lock). A poster post is a staff post with a short
-- headline, shown large; the headline is post text (safeguarding evidence, kept, versioned on an
-- edit and erased with the post like its body).
--
-- RLS: posts and post_versions keep ENABLE + FORCE and their tenant policies (post_versions also
-- its restrictive oversight-only read policy); nullable columns, two checks and one index.
ALTER TABLE posts
  ADD COLUMN pinned_at timestamptz NULL,
  ADD COLUMN pinned_until timestamptz NULL,
  ADD COLUMN pinned_by uuid NULL,
  ADD COLUMN poster_title text NULL;

ALTER TABLE posts
  ADD CONSTRAINT posts_pin_shape CHECK (pinned_at IS NOT NULL OR (pinned_until IS NULL AND pinned_by IS NULL)),
  ADD CONSTRAINT posts_poster_title_len CHECK (poster_title IS NULL OR char_length(poster_title) BETWEEN 1 AND 80);

CREATE INDEX posts_pinned_idx ON posts (tenant_id, scope_path) WHERE pinned_at IS NOT NULL;

-- What the headline said before an edit, beside the body it stood over.
ALTER TABLE post_versions ADD COLUMN poster_title text NULL;
