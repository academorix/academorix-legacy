-- The Website editor's Assistant drafts and scheduled publishing (sites revamp, canvas
-- EditorAssistant and EditorSchedule, 15 Nov 2026). Number 21: 17 to 19 are left for the other
-- wave 3 builders working in this service at the same time (news, results, forms); gaps are fine
-- (11 is unused). Re-check at merge.
--
-- site_assistant_drafts: what Academorix AI wrote for the editor (`site-assistant.ts`, decision
-- 06-K). A draft is never published by itself:
--   - a section draft ("Draft this section") is put into its section by a person; while the
--     section still holds exactly the AI's words (`placed_text`), publishing leaves the section off
--     the live site (`withoutUnapprovedAiDrafts`); approving it or editing the words lifts that;
--   - a translation draft ("Draft a translation") stays beside the page until a person approves
--     it; only then does the editor write its texts into the draft document.
--
--   id            `sad_…` (random, 12 base64url characters)
--   kind          section | translation
--   status        open | placed | approved | discarded
--   page_id       the page (website document ids, not record ids)
--   section_id    the section a section draft is for (null for a translation)
--   locale        the language written (the editor's for a section, the target for a translation)
--   ask           what the person asked for (a section draft; ≤ 500 characters, their own words)
--   field         the section field a section draft writes (`siteDraftField`)
--   text          the section draft's words (≤ 2000 characters)
--   placed_text   the words as they were put into the section (null until placed)
--   made_from     counts and the academy's own public names: { page, programmes, places[] }
--   items         a translation's texts: [{ sectionId, path, source, draft, previousSource,
--                 previousDraft }] (the academy's own public words and their drafted translation)
--   native_read_at when a native speaker of the target language approved it (ar / ru)
--   credits       the AI credits the draft used (from the engine's ledger answer)
--   created_by    the member who asked (a user id; the name is read per request, never stored)
--
-- site_publish_schedules: a publish set for a time (`site-schedule.ts`). It publishes the draft as
-- it was when scheduled (or when the person last included later changes): `document`.
--
--   id            `sps_…`
--   status        scheduled | published | cancelled | failed
--   run_at        the instant it runs (a whole minute, 2 minutes to 90 days ahead when set)
--   document      the SiteDocumentV2 it publishes (unapproved AI drafts already left out)
--   draft_version site_documents.version it was taken from
--   changes       how many changes it publishes against what was live when it was taken
--   set_by        the member who set it (a user id)
--   failure       offline | error (null unless failed)
--   emailed       owners and admins were emailed about a failure
--
-- At most one schedule per academy is waiting (partial unique index). Personal data: user ids
-- only. Content: the academy's own public words, as site_documents holds them; no child, family
-- or record data ever reaches a prompt or these rows. Tenant-owned: RLS ENABLE + FORCE with the
-- tenant policy (template: tenantTableSql); tenant erasure deletes them with the academy.

CREATE TABLE site_assistant_drafts (
  tenant_id      uuid NOT NULL,
  id             text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('section', 'translation')),
  status         text NOT NULL CHECK (status IN ('open', 'placed', 'approved', 'discarded')),
  page_id        text NOT NULL,
  section_id     text NULL,
  locale         text NOT NULL CHECK (locale IN ('en', 'ar', 'ru')),
  ask            text NOT NULL DEFAULT '' CHECK (char_length(ask) <= 500),
  field          text NULL,
  text           text NOT NULL DEFAULT '' CHECK (char_length(text) <= 2000),
  placed_text    text NULL CHECK (placed_text IS NULL OR char_length(placed_text) <= 2000),
  made_from      jsonb NULL,
  items          jsonb NOT NULL DEFAULT '[]'::jsonb,
  native_read_at timestamptz NULL,
  credits        integer NOT NULL DEFAULT 0 CHECK (credits >= 0),
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  approved_at    timestamptz NULL,
  PRIMARY KEY (tenant_id, id),
  CHECK ((kind = 'section') = (section_id IS NOT NULL))
);
CREATE INDEX site_assistant_drafts_open_idx
  ON site_assistant_drafts (tenant_id, created_at DESC)
  WHERE status IN ('open', 'placed');

ALTER TABLE site_assistant_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_assistant_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY site_assistant_drafts_tenant_isolation ON site_assistant_drafts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_assistant_drafts_migration_bypass ON site_assistant_drafts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE site_publish_schedules (
  tenant_id     uuid NOT NULL,
  id            text NOT NULL,
  status        text NOT NULL CHECK (status IN ('scheduled', 'published', 'cancelled', 'failed')),
  run_at        timestamptz NOT NULL,
  document      jsonb NOT NULL,
  draft_version integer NOT NULL,
  changes       integer NOT NULL DEFAULT 0 CHECK (changes >= 0),
  set_by        uuid NOT NULL,
  set_at        timestamptz NOT NULL DEFAULT now(),
  ran_at        timestamptz NULL,
  failure       text NULL CHECK (failure IS NULL OR failure IN ('offline', 'error')),
  emailed       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX site_publish_schedules_one_waiting
  ON site_publish_schedules (tenant_id) WHERE status = 'scheduled';
CREATE INDEX site_publish_schedules_due_idx
  ON site_publish_schedules (run_at) WHERE status = 'scheduled';
CREATE INDEX site_publish_schedules_recent_idx
  ON site_publish_schedules (tenant_id, set_at DESC);

ALTER TABLE site_publish_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_publish_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY site_publish_schedules_tenant_isolation ON site_publish_schedules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_publish_schedules_migration_bypass ON site_publish_schedules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
