-- Saved widgets and the "Book a place" count (sites revamp, canvas EmbedSetup step 6 "Save widget"
-- and the Widgets tab's rows, EmbedUsage "pressed Book a place", 15 Nov 2026). Number 25.
--
-- site_widgets: a widget the academy set up and saved (`site-widgets.ts`): what the Widgets tab
-- lists and the code step rebuilds the snippet from. Settings only, never a person:
--
--   id          `wdg_…` (random, 12 base64url characters)
--   name        what the academy calls it ("Trial booking on the main site"), 1 to 60 characters
--   widget      the widget (`trial`, `timetable`, `open-day`, `branches`, `programmes`, `register`,
--               `enquiry`, `results`)
--   settings    { look, mode, theme, lang, keyId, branch } as the set-up steps chose them
--   created_by, updated_by   members (user ids; names are read per request, never stored)
--
-- At most 50 per academy. Tenant-owned: RLS ENABLE + FORCE with the tenant policy; tenant erasure
-- deletes it with the academy.
CREATE TABLE site_widgets (
  tenant_id   uuid NOT NULL,
  id          text NOT NULL,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  widget      text NOT NULL CHECK (widget ~ '^[a-z-]{1,24}$'),
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX site_widgets_tenant_idx ON site_widgets (tenant_id, updated_at DESC);

ALTER TABLE site_widgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_widgets FORCE ROW LEVEL SECURITY;
CREATE POLICY site_widgets_tenant_isolation ON site_widgets
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_widgets_migration_bypass ON site_widgets
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- "Book a place" pressed in a widget frame is counted like a timetable filter (no person, no IP).
ALTER TABLE site_widget_counts DROP CONSTRAINT site_widget_counts_event_check;
ALTER TABLE site_widget_counts ADD CONSTRAINT site_widget_counts_event_check
  CHECK (event IN ('view', 'filter', 'book', 'started', 'sent', 'confirmed'));
