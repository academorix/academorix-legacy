-- Media day sets (ACA-867, slice 1 of the server shape the CTO approved on 2 Dec 2026): the academy
-- look, team sets, their members, reference photos, the one family ask and the processing
-- acceptance; plus `portrait_jobs.set_id`. No endpoint uses them yet; the module flag `mediaday`
-- stays OFF. Numbered 4: it lands first (CTO 2 Dec land order), then the AI-portrait consent branch
-- (ACA-1969) as 5 and the write-freeze journal (renumber lane) as 6, which lands last.
--
-- Every table is tenant-owned: RLS ENABLE + FORCE, a policy on app.tenant_id (the session's tenant,
-- never client input) and the migration bypass, the same loop as migration 1. Photos are platform/files
-- ids only (private bucket, signed links minted by the service): never bytes, never a URL.
--
--   look_versions           append-only versions of the academy look (no personal data but the author)
--   team_sets               one run of portraits for one team (pins a look version)
--   set_members             one athlete in one set (readiness is computed on read, never stored)
--   reference_photos        an athlete's one active reference photo (a file id)
--   ai_portrait_asks        one ask per athlete, ever: a second one is impossible in the schema
--   processing_acceptances  who accepted that photos are processed in the UAE (append-only)

CREATE TABLE look_versions (
  id                 uuid PRIMARY KEY,              -- mdl_…
  tenant_id          uuid NOT NULL,
  version            integer NOT NULL,
  studio_look        text NOT NULL,
  pose               text NOT NULL,
  min_age            integer NOT NULL,
  shirt_file_id      uuid NULL,                     -- fil_… (kit photo: an object, never a person)
  crest_file_id      uuid NULL,
  tracksuit_file_id  uuid NULL,
  shirt_check        text NULL,
  crest_check        text NULL,
  tracksuit_check    text NULL,
  status             text NOT NULL DEFAULT 'checking',
  created_by         uuid NULL,                     -- usr_…; cleared when the account is erased
  created_at         timestamptz NOT NULL,
  CONSTRAINT look_versions_version_chk CHECK (version >= 1),
  CONSTRAINT look_versions_studio_look_chk CHECK (studio_look IN ('glow','grey','white','dusk')),
  CONSTRAINT look_versions_pose_chk CHECK (pose IN ('arms_crossed','hands_behind','ball_under_arm')),
  CONSTRAINT look_versions_min_age_chk CHECK (min_age BETWEEN 6 AND 18),
  CONSTRAINT look_versions_status_chk CHECK (status IN ('checking','in_use','refused','superseded')),
  CONSTRAINT look_versions_checks_chk CHECK (
    (shirt_check IS NULL OR shirt_check IN ('pending','sharp','too_blurry','has_person'))
    AND (crest_check IS NULL OR crest_check IN ('pending','sharp','too_blurry','has_person'))
    AND (tracksuit_check IS NULL OR tracksuit_check IN ('pending','sharp','too_blurry','has_person'))
  ),
  -- A check word exists exactly when its photo does.
  CONSTRAINT look_versions_check_pairs_chk CHECK (
    (shirt_file_id IS NULL) = (shirt_check IS NULL)
    AND (crest_file_id IS NULL) = (crest_check IS NULL)
    AND (tracksuit_file_id IS NULL) = (tracksuit_check IS NULL)
  )
);
CREATE INDEX look_versions_tenant_idx ON look_versions (tenant_id);
CREATE UNIQUE INDEX look_versions_version_uq ON look_versions (tenant_id, version);
-- One look in use per academy.
CREATE UNIQUE INDEX look_versions_in_use_uq ON look_versions (tenant_id) WHERE status = 'in_use';

CREATE TABLE team_sets (
  id               uuid PRIMARY KEY,                -- mds_…
  tenant_id        uuid NOT NULL,
  team_id          uuid NOT NULL,                   -- tea_… (scheduling; no cross-service FK)
  look_version_id  uuid NOT NULL REFERENCES look_versions (id),
  pose             text NOT NULL,                   -- the effective pose frozen at start
  status           text NOT NULL DEFAULT 'preparing',
  started_by       uuid NULL,                       -- usr_…; cleared when the account is erased
  started_at       timestamptz NULL,
  sent_at          timestamptz NULL,
  finished_at      timestamptz NULL,                -- when it ended: finished or stopped
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  CONSTRAINT team_sets_pose_chk CHECK (pose IN ('arms_crossed','hands_behind','ball_under_arm')),
  CONSTRAINT team_sets_status_chk
    CHECK (status IN ('preparing','making','in_review','with_families','finished','stopped')),
  CONSTRAINT team_sets_ended_chk
    CHECK ((status IN ('finished','stopped')) = (finished_at IS NOT NULL))
);
CREATE INDEX team_sets_tenant_idx ON team_sets (tenant_id);
CREATE INDEX team_sets_tenant_team_idx ON team_sets (tenant_id, team_id, created_at DESC);
-- One live set per team.
CREATE UNIQUE INDEX team_sets_live_uq ON team_sets (tenant_id, team_id)
  WHERE status IN ('preparing','making','in_review','with_families');

CREATE TABLE set_members (
  id               uuid PRIMARY KEY,                -- mdm_…
  tenant_id        uuid NOT NULL,
  set_id           uuid NOT NULL REFERENCES team_sets (id) ON DELETE CASCADE,
  athlete_id       uuid NOT NULL,                   -- ath_… (people; no cross-service FK)
  included         boolean NOT NULL DEFAULT true,
  left_out_reason  text NULL,
  job_id           uuid NULL,                       -- mdp_…, the member's current portrait job
  tries            integer NOT NULL DEFAULT 0,      -- the coach's free "Try again": one more
  created_at       timestamptz NOT NULL,
  CONSTRAINT set_members_left_out_chk CHECK (
    left_out_reason IS NULL
    OR left_out_reason IN ('coach_left_out','no_reference_photo','consent_missing','too_young','failed_checks')
  ),
  CONSTRAINT set_members_tries_chk CHECK (tries BETWEEN 0 AND 1)
);
CREATE INDEX set_members_tenant_idx ON set_members (tenant_id);
CREATE INDEX set_members_tenant_athlete_idx ON set_members (tenant_id, athlete_id);
CREATE UNIQUE INDEX set_members_set_athlete_uq ON set_members (set_id, athlete_id);

CREATE TABLE reference_photos (
  id          uuid PRIMARY KEY,                     -- mdr_…
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,                        -- ath_…
  file_id     uuid NOT NULL,                        -- fil_… (portrait_reference, owner = the athlete)
  source      text NOT NULL,
  added_by    uuid NULL,                            -- usr_…; cleared when the account is erased
  added_at    timestamptz NOT NULL,
  removed_at  timestamptz NULL,
  CONSTRAINT reference_photos_source_chk CHECK (source IN ('family','venue'))
);
CREATE INDEX reference_photos_tenant_idx ON reference_photos (tenant_id);
-- One active reference photo per athlete.
CREATE UNIQUE INDEX reference_photos_active_uq ON reference_photos (tenant_id, athlete_id)
  WHERE removed_at IS NULL;

CREATE TABLE ai_portrait_asks (
  id          uuid PRIMARY KEY,                     -- mda_…
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,                        -- ath_…
  set_id      uuid NULL REFERENCES team_sets (id) ON DELETE SET NULL,
  asked_by    uuid NULL,                            -- usr_…; cleared when the account is erased
  asked_at    timestamptz NOT NULL
);
CREATE INDEX ai_portrait_asks_tenant_idx ON ai_portrait_asks (tenant_id);
-- One request per family, never a reminder: a second ask is impossible.
CREATE UNIQUE INDEX ai_portrait_asks_athlete_uq ON ai_portrait_asks (tenant_id, athlete_id);

CREATE TABLE processing_acceptances (
  id            uuid PRIMARY KEY,                   -- mdc_…
  tenant_id     uuid NOT NULL,
  accepted_by   uuid NULL,                          -- usr_…; cleared when the account is erased
  accepted_at   timestamptz NOT NULL,
  text_version  text NOT NULL,
  region        text NOT NULL,
  CONSTRAINT processing_acceptances_region_chk CHECK (region = 'uae')
);
CREATE INDEX processing_acceptances_tenant_idx ON processing_acceptances (tenant_id, accepted_at DESC);

-- Append-only: the only change allowed is clearing `accepted_by` (account erasure); a row is
-- deleted only by tenant erasure (`app.erasing`).
CREATE OR REPLACE FUNCTION mediaday_processing_acceptances_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.erasing', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'processing_acceptances is append-only';
  END IF;
  IF NEW.accepted_by IS NULL
     AND NEW.id = OLD.id AND NEW.tenant_id = OLD.tenant_id AND NEW.accepted_at = OLD.accepted_at
     AND NEW.text_version = OLD.text_version AND NEW.region = OLD.region THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'processing_acceptances is append-only';
END $$;
CREATE TRIGGER processing_acceptances_append_only
  BEFORE UPDATE OR DELETE ON processing_acceptances
  FOR EACH ROW EXECUTE FUNCTION mediaday_processing_acceptances_append_only();

-- A portrait job made for a set names it (its kit photos are then the academy look's).
ALTER TABLE portrait_jobs ADD COLUMN set_id uuid NULL REFERENCES team_sets (id) ON DELETE SET NULL;
CREATE INDEX portrait_jobs_tenant_set_idx ON portrait_jobs (tenant_id, set_id) WHERE set_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['look_versions', 'team_sets', 'set_members', 'reference_photos',
                           'ai_portrait_asks', 'processing_acceptances'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;

-- Member account erasure reads every new `*_by` column too (tenant ids only, bypass off on return).
CREATE OR REPLACE FUNCTION mediaday_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM portrait_jobs WHERE requested_by = uid
    UNION SELECT tenant_id FROM portrait_events WHERE actor_id = uid
    UNION SELECT tenant_id FROM look_versions WHERE created_by = uid
    UNION SELECT tenant_id FROM team_sets WHERE started_by = uid
    UNION SELECT tenant_id FROM reference_photos WHERE added_by = uid
    UNION SELECT tenant_id FROM ai_portrait_asks WHERE asked_by = uid
    UNION SELECT tenant_id FROM processing_acceptances WHERE accepted_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
