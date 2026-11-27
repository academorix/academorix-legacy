-- workforce: the duty rota's templates and publish marks (ACA-1340, W2).
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass), like migration 1.
--
--   workforce_shift_templates       a named weekly pattern for one venue ("a normal Saturday")
--   workforce_shift_template_slots  one slot of a template: weekday, local start and end minute, role, head count
--   workforce_shifts                gains: published_at / published_by (the rota is published per shift),
--                                   template_slot_id + template_seat (the slot seat a generated shift came from)

CREATE TABLE workforce_shift_templates (
  id              uuid PRIMARY KEY,                 -- wtp_…
  tenant_id       uuid NOT NULL,
  name            text NOT NULL,
  venue_id        uuid NOT NULL,                    -- res_… (facilities venue)
  note            text NULL,
  archived_at     timestamptz NULL,
  created_by      uuid NOT NULL,                    -- usr_…
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  CONSTRAINT workforce_shift_templates_name_chk CHECK (char_length(name) BETWEEN 1 AND 80)
);
CREATE INDEX workforce_shift_templates_tenant_idx ON workforce_shift_templates (tenant_id);
CREATE INDEX workforce_shift_templates_tenant_venue_idx ON workforce_shift_templates (tenant_id, venue_id);

CREATE TABLE workforce_shift_template_slots (
  id                    uuid PRIMARY KEY,           -- wts_…
  tenant_id             uuid NOT NULL,
  template_id           uuid NOT NULL REFERENCES workforce_shift_templates (id) ON DELETE CASCADE,
  weekday               smallint NOT NULL,          -- 0 = Sunday … 6 = Saturday, in the academy's zone
  start_minute          smallint NOT NULL,          -- local minute of the day, 0..1439
  end_minute            smallint NOT NULL,          -- local minute of the day, > start (no slot crosses midnight)
  role                  text NOT NULL,
  required_staff        smallint NOT NULL DEFAULT 1,
  required_credential   text NULL,                  -- a closed word of the safety credential kinds, or none
  off_site              boolean NOT NULL DEFAULT false,
  remote_allowed        boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL,
  CONSTRAINT workforce_template_slots_weekday_chk CHECK (weekday BETWEEN 0 AND 6),
  CONSTRAINT workforce_template_slots_minutes_chk CHECK (
    start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute
  ),
  CONSTRAINT workforce_template_slots_staff_chk CHECK (required_staff BETWEEN 1 AND 20)
);
CREATE INDEX workforce_shift_template_slots_tenant_idx ON workforce_shift_template_slots (tenant_id);
CREATE INDEX workforce_shift_template_slots_template_idx ON workforce_shift_template_slots (tenant_id, template_id);

ALTER TABLE workforce_shifts ADD COLUMN published_at timestamptz NULL;
ALTER TABLE workforce_shifts ADD COLUMN published_by uuid NULL;               -- usr_…
ALTER TABLE workforce_shifts ADD COLUMN template_slot_id uuid NULL;           -- wts_… (no FK: a slot may be edited or removed later)
CREATE INDEX workforce_shifts_tenant_published_idx ON workforce_shifts (tenant_id, published_at);
ALTER TABLE workforce_shifts ADD COLUMN template_seat smallint NULL;          -- 1..required_staff of the slot
-- A slot seat makes at most one shift per start (applying a template twice adds nothing; a slot that
-- needs three people makes seats 1, 2 and 3: one shift holds one live assignment).
CREATE UNIQUE INDEX workforce_shifts_template_once_uq
  ON workforce_shifts (tenant_id, template_slot_id, template_seat, starts_at)
  WHERE template_slot_id IS NOT NULL;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workforce_shift_templates',
    'workforce_shift_template_slots'
  ] LOOP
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
