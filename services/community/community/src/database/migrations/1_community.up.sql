-- community (spec 055): the academy's members-only feed, 24-hour stories, comments with one
-- level of replies, reactions, shares inside the academy, follows, reports, blocks, the
-- moderation trail and live sessions. Children use this: nothing is public, a child appears in
-- media only with photo consent (`athlete_facts.photo_consent`, fed by people.athlete-updated),
-- and there is no private reply. Nobody hard-deletes a post or comment: "remove" sets a state;
-- the retention purge, story expiry and erasure are the only deletes (guards below).
-- Tenant isolation: RLS ENABLE + FORCE on every table, policy on app.tenant_id (template:
-- @academorix/db tenantTableSql). `known_tenants` is global by design (ids only; crons walk it).

CREATE TABLE known_tenants (
  tenant_id       uuid PRIMARY KEY,
  first_seen_at   timestamptz NOT NULL,
  -- when the academy's existing athletes were copied into athlete_facts (people.athleteFacts)
  facts_synced_at timestamptz NULL
);

CREATE TABLE posts (
  id                     uuid PRIMARY KEY,               -- cpo_…
  tenant_id              uuid NOT NULL,
  kind                   text NOT NULL,                  -- post | story
  state                  text NOT NULL,                  -- published | held | removed
  hold_reason            text NULL,                      -- pre_moderation | minor_author | filter | reports | child_safety | consent_withdrawn | member_left
  author_user_id         uuid NOT NULL,
  author_kind            text NOT NULL,                  -- staff | guardian | athlete
  author_name            text NOT NULL,                  -- PII; an under-18 author is stored as "First L."
  author_minor           boolean NOT NULL,
  body                   text NOT NULL,                  -- PII / safeguarding evidence; never in the audit chain
  media                  jsonb NOT NULL DEFAULT '[]',    -- [{ kind, fileId | assetRef, durationSeconds }]
  audience_kind          text NOT NULL,                  -- academy | branch | team
  scope_path             text NOT NULL,                  -- the audience node (ltree text)
  audience_label         text NOT NULL,                  -- the node's name when posted
  tagged_athlete_ids     text[] NOT NULL DEFAULT '{}',   -- the athletes shown (drives the photo-consent gate)
  no_athletes_confirmed  boolean NOT NULL,
  involves_minor         boolean NOT NULL,
  shared_post_id         uuid NULL,                      -- a share points at the original
  comments_off           boolean NOT NULL,
  created_at             timestamptz NOT NULL,
  published_at           timestamptz NULL,
  edited_at              timestamptz NULL,
  expires_at             timestamptz NULL,               -- stories: created_at + 24 h
  removed_at             timestamptz NULL,
  removed_by             uuid NULL,
  removed_reason         text NULL,
  retain_until           timestamptz NULL,               -- once removed: 7 y with a minor involved, 2 y otherwise
  media_purge_at         timestamptz NULL,               -- once removed: when the media goes
  media_purged_at        timestamptz NULL
);
CREATE INDEX posts_feed_idx ON posts (tenant_id, state, created_at DESC);
CREATE INDEX posts_author_idx ON posts (tenant_id, author_user_id);
CREATE INDEX posts_expiry_idx ON posts (expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX posts_retain_idx ON posts (retain_until) WHERE retain_until IS NOT NULL;
CREATE INDEX posts_tagged_idx ON posts USING gin (tagged_athlete_ids);
CREATE INDEX IF NOT EXISTS posts_tenant_idx ON posts (tenant_id);
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts FORCE ROW LEVEL SECURITY;
CREATE POLICY posts_tenant_isolation ON posts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY posts_migration_bypass ON posts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE comments (
  id                 uuid PRIMARY KEY,                   -- ccm_…
  tenant_id          uuid NOT NULL,
  target_type        text NOT NULL,                      -- post | live
  target_id          uuid NOT NULL,
  parent_comment_id  uuid NULL,                          -- one level of replies only
  state              text NOT NULL,                      -- published | held | removed
  hold_reason        text NULL,
  author_user_id     uuid NOT NULL,
  author_kind        text NOT NULL,
  author_name        text NOT NULL,                      -- PII
  author_minor       boolean NOT NULL,
  body               text NOT NULL,                      -- PII / safeguarding evidence
  involves_minor     boolean NOT NULL,
  created_at         timestamptz NOT NULL,
  removed_at         timestamptz NULL,
  removed_by         uuid NULL,
  removed_reason     text NULL,
  retain_until       timestamptz NULL
);
CREATE INDEX comments_target_idx ON comments (tenant_id, target_type, target_id, created_at);
CREATE INDEX comments_author_idx ON comments (tenant_id, author_user_id);
CREATE INDEX comments_retain_idx ON comments (retain_until) WHERE retain_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS comments_tenant_idx ON comments (tenant_id);
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments FORCE ROW LEVEL SECURITY;
CREATE POLICY comments_tenant_isolation ON comments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comments_migration_bypass ON comments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE reactions (
  target_type  text NOT NULL,                            -- post | comment | live
  target_id    uuid NOT NULL,
  user_id      uuid NOT NULL,
  tenant_id    uuid NOT NULL,
  emoji        text NOT NULL,                            -- one emoji; a second reaction replaces the first
  at           timestamptz NOT NULL,
  PRIMARY KEY (target_type, target_id, user_id)
);
CREATE INDEX IF NOT EXISTS reactions_tenant_idx ON reactions (tenant_id);
ALTER TABLE reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY reactions_tenant_isolation ON reactions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY reactions_migration_bypass ON reactions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE reports (
  id                uuid PRIMARY KEY,                    -- crp_…
  tenant_id         uuid NOT NULL,
  target_type       text NOT NULL,                       -- post | comment | live
  target_id         uuid NOT NULL,
  reporter_user_id  uuid NOT NULL,
  reason            text NOT NULL,                       -- inappropriate | child_safety | bullying | spam | other
  note              text NOT NULL,                       -- special (safeguarding); the reporter can't read the case
  concern_ref       text NULL,                           -- safety's receipt for a child_safety report
  state             text NOT NULL,                       -- open | resolved
  created_at        timestamptz NOT NULL,
  resolved_at       timestamptz NULL,
  resolved_by       uuid NULL,
  UNIQUE (target_type, target_id, reporter_user_id)
);
CREATE INDEX reports_open_idx ON reports (tenant_id, state, created_at);
CREATE INDEX IF NOT EXISTS reports_tenant_idx ON reports (tenant_id);
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports FORCE ROW LEVEL SECURITY;
CREATE POLICY reports_tenant_isolation ON reports
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY reports_migration_bypass ON reports
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE moderation_actions (
  id             uuid PRIMARY KEY,                       -- cma_…
  tenant_id      uuid NOT NULL,
  target_type    text NOT NULL,
  target_id      uuid NOT NULL,
  action         text NOT NULL,                          -- approve | remove | restore | escalate
  reason         text NOT NULL,
  actor_user_id  uuid NOT NULL,
  actor_name     text NOT NULL,
  at             timestamptz NOT NULL
);
CREATE INDEX moderation_actions_target_idx ON moderation_actions (tenant_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS moderation_actions_tenant_idx ON moderation_actions (tenant_id);
ALTER TABLE moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE moderation_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY moderation_actions_tenant_isolation ON moderation_actions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY moderation_actions_migration_bypass ON moderation_actions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE blocks (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL,
  user_id          uuid NOT NULL,
  blocked_user_id  uuid NOT NULL,
  at               timestamptz NOT NULL,
  UNIQUE (tenant_id, user_id, blocked_user_id)
);
CREATE INDEX IF NOT EXISTS blocks_tenant_idx ON blocks (tenant_id);
ALTER TABLE blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY blocks_tenant_isolation ON blocks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY blocks_migration_bypass ON blocks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE follows (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  scope_path  text NOT NULL,                             -- a team, branch or the academy node
  at          timestamptz NOT NULL,
  UNIQUE (tenant_id, user_id, scope_path)
);
CREATE INDEX follows_path_idx ON follows (tenant_id, scope_path);
CREATE INDEX IF NOT EXISTS follows_tenant_idx ON follows (tenant_id);
ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE follows FORCE ROW LEVEL SECURITY;
CREATE POLICY follows_tenant_isolation ON follows
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY follows_migration_bypass ON follows
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE story_views (
  post_id    uuid NOT NULL,
  user_id    uuid NOT NULL,
  tenant_id  uuid NOT NULL,
  at         timestamptz NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS story_views_tenant_idx ON story_views (tenant_id);
ALTER TABLE story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE story_views FORCE ROW LEVEL SECURITY;
CREATE POLICY story_views_tenant_isolation ON story_views
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY story_views_migration_bypass ON story_views
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE rules_acceptances (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  version    int NOT NULL,
  at         timestamptz NOT NULL,
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS rules_acceptances_tenant_idx ON rules_acceptances (tenant_id);
ALTER TABLE rules_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE rules_acceptances FORCE ROW LEVEL SECURITY;
CREATE POLICY rules_acceptances_tenant_isolation ON rules_acceptances
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rules_acceptances_migration_bypass ON rules_acceptances
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE live_sessions (
  id                      uuid PRIMARY KEY,              -- clv_…
  tenant_id               uuid NOT NULL,
  title                   text NOT NULL,
  state                   text NOT NULL,                 -- scheduled | live | ended | removed
  audience_kind           text NOT NULL,
  scope_path              text NOT NULL,
  audience_label          text NOT NULL,
  event_id                text NULL,                     -- the scheduled match it belongs to (id only)
  provider                text NOT NULL,                 -- the video provider's key
  stream_ref              text NULL,                     -- provider reference; never a stream key
  replay_asset_ref        text NULL,
  started_by              uuid NOT NULL,
  started_by_name         text NOT NULL,
  without_consent         int NOT NULL,                  -- athletes taking part without photo consent, at start
  camera_confirmed_by     uuid NULL,                     -- who confirmed the camera excludes them
  camera_confirmed_at     timestamptz NULL,
  created_at              timestamptz NOT NULL,
  started_at              timestamptz NULL,
  ended_at                timestamptz NULL,
  replay_until            timestamptz NULL,
  replay_purged_at        timestamptz NULL
);
CREATE INDEX live_sessions_state_idx ON live_sessions (tenant_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS live_sessions_tenant_idx ON live_sessions (tenant_id);
ALTER TABLE live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY live_sessions_tenant_isolation ON live_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY live_sessions_migration_bypass ON live_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE athlete_facts (
  athlete_id     uuid NOT NULL,
  tenant_id      uuid NOT NULL,
  scope_path     text NOT NULL,
  first_name     text NOT NULL,                          -- PII; shown to staff tagging, and to the child's own guardians
  last_name      text NOT NULL,                          -- PII
  date_of_birth  text NOT NULL,                          -- PII; decides under-18
  photo_consent  boolean NOT NULL,                       -- people's effective consent: every linked guardian said yes
  self_user_id   uuid NULL,                              -- the athlete's own login
  status         text NOT NULL,
  updated_at     timestamptz NOT NULL,
  PRIMARY KEY (athlete_id)
);
CREATE INDEX athlete_facts_self_idx ON athlete_facts (tenant_id, self_user_id);
CREATE INDEX IF NOT EXISTS athlete_facts_tenant_idx ON athlete_facts (tenant_id);
ALTER TABLE athlete_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_facts_tenant_isolation ON athlete_facts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_facts_migration_bypass ON athlete_facts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Posts and comments are safeguarding evidence: a row is deleted only by the purge once past
-- `retain_until` (removed items), by story expiry (an expired story with no open report), or by
-- erasure (`app.erasing`, set only by services/platform/service-kit/tenant-erasure.ts and the account-erasure
-- job, and only for the transaction's own tenant).
CREATE OR REPLACE FUNCTION community_keep_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  IF OLD.retain_until IS NOT NULL AND OLD.retain_until <= now() THEN RETURN OLD; END IF;
  IF TG_TABLE_NAME = 'posts' AND OLD.kind = 'story' AND OLD.expires_at <= now()
     AND OLD.retain_until IS NULL THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'community % rows are kept until retain_until', TG_TABLE_NAME;
END $$;
CREATE TRIGGER posts_keep BEFORE DELETE ON posts FOR EACH ROW EXECUTE FUNCTION community_keep_guard();
CREATE TRIGGER comments_keep BEFORE DELETE ON comments FOR EACH ROW EXECUTE FUNCTION community_keep_guard();

-- Replies are one level deep: a reply's parent is a top-level comment on the same target.
CREATE OR REPLACE FUNCTION comments_reply_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent comments%ROWTYPE;
BEGIN
  IF NEW.parent_comment_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO parent FROM comments WHERE id = NEW.parent_comment_id;
  IF NOT FOUND OR parent.parent_comment_id IS NOT NULL
     OR parent.target_type <> NEW.target_type OR parent.target_id <> NEW.target_id THEN
    RAISE EXCEPTION 'a reply answers a top-level comment on the same item';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER comments_reply BEFORE INSERT ON comments FOR EACH ROW EXECUTE FUNCTION comments_reply_guard();
