-- workforce: task templates and opening / closing checklists (ACA-937, R1-113).
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass), as every workforce table.
--
--   workforce_task_templates   a named, ordered list of task lines the academy reuses: a plain set of
--                              tasks, or the opening or closing checklist of one venue
--   workforce_tasks            gains: template_id + checklist + position (the template line a task came
--                              from, whether it is part of an opening or closing checklist, and its order)
--
-- A template holds the academy's own words only (1 to 30 lines of 1 to 120 characters, a name of 1 to 80)
-- and never names a person or a child. Applying it to a shift writes one duty task per line on that shift
-- (for whoever is on it); a template is applied to one shift at most once while its tasks are live.

CREATE TABLE workforce_task_templates (
  id           uuid PRIMARY KEY,                     -- wtt_…
  tenant_id    uuid NOT NULL,
  name         text NOT NULL,
  kind         text NOT NULL,                        -- tasks | opening | closing
  venue_id     uuid NULL,                            -- res_…; required for an opening or closing checklist
  items        text[] NOT NULL DEFAULT '{}',
  archived_at  timestamptz NULL,
  created_by   uuid NOT NULL,                        -- usr_…
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL,
  version      integer NOT NULL DEFAULT 1,
  CONSTRAINT workforce_task_templates_name_chk CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT workforce_task_templates_kind_chk CHECK (kind IN ('tasks','opening','closing')),
  CONSTRAINT workforce_task_templates_venue_chk CHECK (kind = 'tasks' OR venue_id IS NOT NULL),
  CONSTRAINT workforce_task_templates_items_chk CHECK (cardinality(items) BETWEEN 1 AND 30)
);
CREATE INDEX workforce_task_templates_tenant_idx ON workforce_task_templates (tenant_id);
CREATE INDEX workforce_task_templates_tenant_venue_idx ON workforce_task_templates (tenant_id, venue_id);

ALTER TABLE workforce_tasks ADD COLUMN template_id uuid NULL;   -- wtt_… (no FK: a template is archived, never deleted)
ALTER TABLE workforce_tasks ADD COLUMN checklist text NULL;     -- opening | closing; null for a plain task
ALTER TABLE workforce_tasks ADD COLUMN position integer NULL;   -- the template line (0-based); null without a template
ALTER TABLE workforce_tasks ADD CONSTRAINT workforce_tasks_checklist_chk
  CHECK (checklist IS NULL OR checklist IN ('opening','closing'));
ALTER TABLE workforce_tasks ADD CONSTRAINT workforce_tasks_template_chk
  CHECK ((template_id IS NULL) = (position IS NULL) AND (checklist IS NULL OR template_id IS NOT NULL));
-- One live task per template line per shift: applying a template twice to one shift adds nothing.
CREATE UNIQUE INDEX workforce_tasks_template_once_uq
  ON workforce_tasks (tenant_id, shift_id, template_id, position)
  WHERE template_id IS NOT NULL AND state <> 'cancelled';
CREATE INDEX workforce_tasks_tenant_checklist_idx ON workforce_tasks (tenant_id, due_on, checklist)
  WHERE checklist IS NOT NULL;

ALTER TABLE workforce_task_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_task_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_task_templates_tenant_isolation ON workforce_task_templates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_task_templates_migration_bypass ON workforce_task_templates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
