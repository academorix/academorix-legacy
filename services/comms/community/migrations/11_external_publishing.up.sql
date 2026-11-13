-- Spec 055 CD-22: sharing one published post to the academy's own public social channels
-- (Buffer). Off unless the academy switches `community.externalPublishing` on and connects its
-- account; a child leaves the academy only with photo consent AND an explicit Consent Centre
-- Marketing "yes", kept here next to the photo and video answers.
ALTER TABLE athlete_facts ADD COLUMN cc_marketing boolean NULL;        -- Consent Centre marketing answer (null = no decision = no)
ALTER TABLE athlete_facts ADD COLUMN cc_marketing_at timestamptz NULL;

-- One row per post and channel that was handed to the publishing provider. No post text, no
-- media, no access token: ids, the channel's own name, who sent it and when. The tagged athlete
-- ids are the ones the post carried when it went out, so a later consent withdrawal finds it.
CREATE TABLE external_publications (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL,
  post_id             uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  provider            text NOT NULL,                 -- buffer | fake
  channel_id          text NOT NULL,                 -- the provider's channel id
  channel_name        text NOT NULL,                 -- the academy's own public channel name
  channel_service     text NOT NULL,                 -- instagram | facebook | ...
  mode                text NOT NULL,                 -- draft | queue
  external_ref        text NULL,                     -- the provider's post id, once accepted
  state               text NOT NULL,                 -- sending | sent | failed | consent_withdrawn
  had_media           boolean NOT NULL,              -- the post had photos or a clip (never sent)
  had_clip            boolean NOT NULL,
  tagged_athlete_ids  text[] NOT NULL DEFAULT '{}',
  published_by        uuid NOT NULL,
  published_by_name   text NOT NULL,                 -- PII; anonymised on account erasure
  created_at          timestamptz NOT NULL,
  withdrawn_at        timestamptz NULL,              -- consent went for a tagged athlete
  withdrawn_kind      text NULL                      -- photo | video | marketing
);
CREATE INDEX IF NOT EXISTS external_publications_post_idx ON external_publications (tenant_id, post_id);
CREATE INDEX IF NOT EXISTS external_publications_recent_idx ON external_publications (tenant_id, created_at DESC);
ALTER TABLE external_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_publications FORCE ROW LEVEL SECURITY;
CREATE POLICY external_publications_tenant_isolation ON external_publications
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY external_publications_migration_bypass ON external_publications
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
