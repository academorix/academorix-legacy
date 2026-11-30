-- showcase: the academy's studio (spec 059, ACA-2483).
-- Every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass).
-- No image bytes, no URL and no person's name are ever stored: pictures are media library file
-- ids (platform/files), outputs are `showcase_output` file ids, athletes are people ids.
--
--   pieces                    one layered design: kind, layout, words, formats, destinations,
--                             the athletes shown and the "no athletes shown" confirmation (who, when)
--   piece_sources             the pictures a piece uses, in order (library items by id)
--   render_jobs               one format of one piece in one language; the layer list at queue time
--   outputs                   the rendered files (a photo set makes one per slide)
--   showcase_output_sources   what each output carries: every picture and every athlete shown,
--                             so a take-down finds every output carrying a source or a child
--   handoffs                  what a take-down still owes another service, retried until it lands

CREATE TABLE pieces (
  id                     uuid PRIMARY KEY,              -- shp_…
  tenant_id              uuid NOT NULL,
  kind                   text NOT NULL,
  layout                 text NULL,
  title                  text NOT NULL,
  formats                text[] NOT NULL,
  languages              text[] NOT NULL,
  destinations           text[] NOT NULL,
  words                  jsonb NOT NULL DEFAULT '{}',   -- { en: [heading, line, ribbon], ar: [...], ru: [...] }
  caption                jsonb NOT NULL DEFAULT '{}',   -- { en, ar, ru }
  alt_text               jsonb NOT NULL DEFAULT '{}',   -- { en, ar, ru }
  athlete_ids            text[] NOT NULL DEFAULT '{}',  -- ath_… shown (inherited + added)
  inherited_athlete_ids  text[] NOT NULL DEFAULT '{}',  -- ath_… the pictures carry
  no_athletes_confirmed  boolean NOT NULL DEFAULT false,
  no_athletes_by         uuid NULL,                     -- usr_…; cleared when the account is erased
  no_athletes_at         timestamptz NULL,
  created_by             uuid NULL,
  updated_by             uuid NULL,
  created_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL,
  version                integer NOT NULL DEFAULT 1,
  CONSTRAINT pieces_kind_chk CHECK (kind IN ('clip','collage','photo_set')),
  CONSTRAINT pieces_layout_chk CHECK (
    (kind = 'collage' AND layout IN ('four_squares','one_big_three_small','strip_of_three'))
    OR (kind <> 'collage' AND layout IS NULL)
  ),
  CONSTRAINT pieces_formats_chk CHECK (
    formats <@ ARRAY['vertical_video','square_video','landscape_video','collage','photo_set']::text[]
  ),
  CONSTRAINT pieces_languages_chk CHECK (
    cardinality(languages) >= 1 AND languages <@ ARRAY['en','ar','ru']::text[]
  ),
  CONSTRAINT pieces_destinations_chk CHECK (destinations <@ ARRAY['community','website']::text[]),
  CONSTRAINT pieces_athletes_chk CHECK (cardinality(athlete_ids) <= 60),
  CONSTRAINT pieces_title_chk CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT pieces_no_athletes_chk CHECK (
    NOT no_athletes_confirmed OR cardinality(athlete_ids) = 0
  )
);
CREATE INDEX pieces_tenant_idx ON pieces (tenant_id);
CREATE INDEX pieces_tenant_updated_idx ON pieces (tenant_id, updated_at DESC, id DESC);
CREATE INDEX pieces_athletes_idx ON pieces USING gin (athlete_ids);

CREATE TABLE piece_sources (
  id              uuid PRIMARY KEY,                     -- shs_…
  tenant_id       uuid NOT NULL,
  piece_id        uuid NOT NULL REFERENCES pieces (id) ON DELETE CASCADE,
  file_id         uuid NOT NULL,                        -- fil_… (a media library item)
  purpose         text NOT NULL,
  owner_id        text NOT NULL,                        -- the item's owner record, public id
  position        integer NOT NULL,
  seconds         integer NULL,
  added_by        uuid NULL,
  added_at        timestamptz NOT NULL,
  taken_down_at   timestamptz NULL,
  CONSTRAINT piece_sources_purpose_chk
    CHECK (purpose IN ('community_media','goal_photo','staff_official_photo')),
  CONSTRAINT piece_sources_position_chk CHECK (position BETWEEN 0 AND 9),
  CONSTRAINT piece_sources_seconds_chk CHECK (seconds IS NULL OR seconds BETWEEN 2 AND 8)
);
CREATE INDEX piece_sources_tenant_idx ON piece_sources (tenant_id);
CREATE INDEX piece_sources_piece_idx ON piece_sources (tenant_id, piece_id, position);
CREATE INDEX piece_sources_file_idx ON piece_sources (tenant_id, file_id);
CREATE UNIQUE INDEX piece_sources_piece_file_uq ON piece_sources (piece_id, file_id);

CREATE TABLE render_jobs (
  id              uuid PRIMARY KEY,                     -- shj_…
  tenant_id       uuid NOT NULL,
  piece_id        uuid NOT NULL REFERENCES pieces (id) ON DELETE CASCADE,
  format          text NOT NULL,
  language        text NOT NULL,
  state           text NOT NULL DEFAULT 'queued',
  spec            jsonb NOT NULL,                       -- ids and the layer list; never a URL or a name
  attempts        integer NOT NULL DEFAULT 0,
  failure         text NULL,
  renderer        text NULL,
  requested_by    uuid NULL,
  counted         boolean NOT NULL DEFAULT false,
  retry_after     timestamptz NULL,
  created_at      timestamptz NOT NULL,
  started_at      timestamptz NULL,
  finished_at     timestamptz NULL,
  updated_at      timestamptz NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  CONSTRAINT render_jobs_state_chk
    CHECK (state IN ('queued','rendering','done','failed','cancelled','taken_down')),
  CONSTRAINT render_jobs_format_chk
    CHECK (format IN ('vertical_video','square_video','landscape_video','collage','photo_set')),
  CONSTRAINT render_jobs_language_chk CHECK (language IN ('en','ar','ru')),
  CONSTRAINT render_jobs_attempts_chk CHECK (attempts BETWEEN 0 AND 3),
  CONSTRAINT render_jobs_failure_chk CHECK (
    failure IS NULL OR failure IN
      ('renderer_failed','source_missing','consent_changed','name_in_text','output_rejected','timeout')
  ),
  CONSTRAINT render_jobs_counted_chk CHECK (NOT counted OR state IN ('done','taken_down'))
);
CREATE INDEX render_jobs_tenant_idx ON render_jobs (tenant_id);
CREATE INDEX render_jobs_tenant_created_idx ON render_jobs (tenant_id, created_at DESC, id DESC);
CREATE INDEX render_jobs_piece_idx ON render_jobs (tenant_id, piece_id);
CREATE INDEX render_jobs_queue_idx ON render_jobs (created_at) WHERE state IN ('queued','rendering');
-- One live render per piece, format and language: a double press queues once.
CREATE UNIQUE INDEX render_jobs_live_uq
  ON render_jobs (piece_id, format, language) WHERE state IN ('queued','rendering');

CREATE TABLE outputs (
  id                     uuid PRIMARY KEY,              -- sho_…
  tenant_id              uuid NOT NULL,
  piece_id               uuid NULL REFERENCES pieces (id) ON DELETE SET NULL,
  job_id                 uuid NULL REFERENCES render_jobs (id) ON DELETE SET NULL,
  format                 text NOT NULL,
  language               text NOT NULL,
  slide                  integer NOT NULL DEFAULT 0,
  file_id                uuid NULL,                     -- fil_… (showcase_output, private bucket)
  mime                   text NOT NULL,
  size_bytes             integer NOT NULL,
  state                  text NOT NULL DEFAULT 'ready',
  athlete_count          integer NOT NULL,
  no_athletes_confirmed  boolean NOT NULL,
  destination            text NULL,
  published_at           timestamptz NULL,
  published_by           uuid NULL,
  community_post_id      text NULL,                     -- cpo_… while the post stands
  takedown_reason        text NULL,
  taken_down_at          timestamptz NULL,
  created_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL,
  version                integer NOT NULL DEFAULT 1,
  CONSTRAINT outputs_state_chk CHECK (state IN ('ready','published','taken_down')),
  CONSTRAINT outputs_slide_chk CHECK (slide BETWEEN 0 AND 9),
  CONSTRAINT outputs_destination_chk CHECK (destination IS NULL OR destination IN ('community','website')),
  CONSTRAINT outputs_published_chk CHECK (state <> 'published' OR (destination IS NOT NULL AND published_at IS NOT NULL)),
  CONSTRAINT outputs_takedown_chk CHECK (
    (state = 'taken_down') = (taken_down_at IS NOT NULL)
    AND (takedown_reason IS NULL OR takedown_reason IN
      ('source_taken_down','consent_withdrawn','athlete_archived','post_removed'))
  )
);
CREATE INDEX outputs_tenant_idx ON outputs (tenant_id);
CREATE INDEX outputs_piece_idx ON outputs (tenant_id, piece_id, created_at DESC);
CREATE INDEX outputs_live_idx ON outputs (tenant_id) WHERE state <> 'taken_down';

CREATE TABLE showcase_output_sources (
  id          uuid PRIMARY KEY,                         -- sos_…
  tenant_id   uuid NOT NULL,
  output_id   uuid NOT NULL REFERENCES outputs (id) ON DELETE CASCADE,
  kind        text NOT NULL,
  ref_id      text NOT NULL,                            -- fil_… or ath_…
  CONSTRAINT showcase_output_sources_kind_chk CHECK (kind IN ('file','athlete'))
);
CREATE INDEX showcase_output_sources_tenant_idx ON showcase_output_sources (tenant_id);
CREATE INDEX showcase_output_sources_ref_idx ON showcase_output_sources (tenant_id, kind, ref_id);
CREATE INDEX showcase_output_sources_output_idx ON showcase_output_sources (output_id);

CREATE TABLE handoffs (
  id          uuid PRIMARY KEY,                         -- shh_…
  tenant_id   uuid NOT NULL,
  output_id   uuid NOT NULL REFERENCES outputs (id) ON DELETE CASCADE,
  kind        text NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  next_at     timestamptz NOT NULL,
  done_at     timestamptz NULL,
  created_at  timestamptz NOT NULL,
  CONSTRAINT handoffs_kind_chk CHECK (kind IN ('community_remove','files_hide'))
);
CREATE INDEX handoffs_tenant_idx ON handoffs (tenant_id);
CREATE INDEX handoffs_due_idx ON handoffs (next_at) WHERE done_at IS NULL;
CREATE UNIQUE INDEX handoffs_open_uq ON handoffs (output_id, kind) WHERE done_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pieces', 'piece_sources', 'render_jobs', 'outputs',
                           'showcase_output_sources', 'handoffs'] LOOP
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

-- showcase: the worker's claim. One call takes ONE queued job across academies,
-- `FOR UPDATE SKIP LOCKED`, while that academy has fewer than `per_tenant` jobs rendering, and
-- answers its tenant id and job id ONLY (the worker then enters the academy under its own RLS
-- context). A queued job waits while its `retry_after` is in the future. A job left `rendering`
-- for 15 minutes (a dead worker) is put back and taken again. The bypass is transaction-local and
-- turned off before the function returns; application code never sets `app.bypass_rls`.
CREATE OR REPLACE FUNCTION showcase_claim_job(per_tenant integer) RETURNS TABLE (out_tenant uuid, out_job uuid)
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  c_id uuid;
  c_tenant uuid;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  UPDATE render_jobs j
     SET state = 'queued', updated_at = now(), version = j.version + 1
   WHERE j.state = 'rendering' AND j.started_at < now() - interval '15 minutes';
  SELECT j.id, j.tenant_id INTO c_id, c_tenant
    FROM render_jobs j
   WHERE j.state = 'queued'
     AND (j.retry_after IS NULL OR j.retry_after <= now())
     AND (SELECT count(*) FROM render_jobs r
           WHERE r.tenant_id = j.tenant_id AND r.state = 'rendering') < GREATEST(per_tenant, 1)
   ORDER BY j.created_at
   LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF c_id IS NOT NULL THEN
    UPDATE render_jobs j
       SET state = 'rendering', attempts = LEAST(j.attempts + 1, 3), started_at = now(),
           updated_at = now(), retry_after = NULL, version = j.version + 1
     WHERE j.id = c_id;
  END IF;
  PERFORM set_config('app.bypass_rls', '', true);
  IF c_id IS NOT NULL THEN
    RETURN QUERY SELECT c_tenant, c_id;
  END IF;
END $$;

-- showcase: the academies that hold anything a sweep looks at (take-down, hand-offs, retention).
-- Tenant ids ONLY, read under the bypass for this single statement.
CREATE OR REPLACE FUNCTION showcase_tenants() RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM pieces
    UNION SELECT tenant_id FROM outputs
    UNION SELECT tenant_id FROM handoffs WHERE done_at IS NULL
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- showcase: which academies hold records naming one account (member account erasure). Tenant
-- ids ONLY; the bypass is on for this single statement.
CREATE OR REPLACE FUNCTION showcase_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM pieces
     WHERE created_by = uid OR updated_by = uid OR no_athletes_by = uid
    UNION SELECT tenant_id FROM piece_sources WHERE added_by = uid
    UNION SELECT tenant_id FROM render_jobs WHERE requested_by = uid
    UNION SELECT tenant_id FROM outputs WHERE published_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
