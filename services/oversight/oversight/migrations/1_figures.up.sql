-- Oversight figures (ACA-845, CTO ruling of 26 Nov; apps/academorix/docs/src/internal/oversight/backend-brief.md section 6).
--
-- An authority is a realm, not a tenant (ADR 0057): it has NO tenant, so every table here carries
-- `authority_id` (the authority's public id, `aut_…`, kept as text) and sits under its own RLS
-- dimension, `app.authority_id`, set transaction-locally by `withAuthority` (authority-context.ts).
-- Nothing here reads `app.tenant_id`, and a tenant setting opens no row.
--
-- The ruling: the overview and the wall read ONLY a precomputed counts table, bounded to the
-- official's reach, cached 60 s, counts only. The figures job (figures-job.ts) works the counts out
-- from the authority's register into `authority_figure_cells`; the read never joins anything live.
--
-- What they hold: register references, office and area ids, sport keys, licence words, dates and
-- counts of ACADEMIES. No person, no child, no name.

-- academy_register: the authority's licence register, one row per academy it licenses or has
-- licensed (level A and B facts). `academy_ref` is the register's own reference. `office_ids` the
-- offices that licence it, `area_paths` one root-first path per branch area ("uae/dubai/south"),
-- `sports` its sport keys (empty = none recorded).
CREATE TABLE academy_register (
  authority_id       text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  academy_ref        text NOT NULL CHECK (academy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
  office_ids         text[] NOT NULL DEFAULT '{}',
  area_paths         text[] NOT NULL CHECK (cardinality(area_paths) >= 1),
  sports             text[] NOT NULL DEFAULT '{}',
  licence_status     text NOT NULL CHECK (licence_status IN
                       ('licensed', 'conditions', 'expiring', 'lapsed', 'paused', 'suspended', 'revoked', 'applicant')),
  licence_expires_on date NULL,
  reports_through    text NOT NULL CHECK (reports_through IN ('academorix', 'portal', 'import')),
  last_reported_on   date NULL,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (authority_id, academy_ref)
);

-- authority_figure_cells: the precomputed counts. One row per distinct reach signature (offices,
-- area paths and sports, sorted), so each academy is counted in exactly one cell and a sum over the
-- cells in an official's reach counts every academy once, however many areas or sports it has.
CREATE TABLE authority_figure_cells (
  authority_id                text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  cell                        text NOT NULL CHECK (cell ~ '^[0-9a-f]{64}$'),
  office_ids                  text[] NOT NULL,
  area_paths                  text[] NOT NULL,
  sports                      text[] NOT NULL,
  academies                   integer NOT NULL CHECK (academies >= 0),
  licensed                    integer NOT NULL CHECK (licensed >= 0),
  lapsed                      integer NOT NULL CHECK (lapsed >= 0),
  paused_or_suspended         integer NOT NULL CHECK (paused_or_suspended >= 0),
  revoked                     integer NOT NULL CHECK (revoked >= 0),
  applicants                  integer NOT NULL CHECK (applicants >= 0),
  expiring_in_30_days         integer NOT NULL CHECK (expiring_in_30_days >= 0),
  reporting_through_academorix integer NOT NULL CHECK (reporting_through_academorix >= 0),
  late_last_night             integer NOT NULL CHECK (late_last_night >= 0),
  worked_out_at               timestamptz NOT NULL,
  PRIMARY KEY (authority_id, cell)
);

-- authority_figure_runs: when an authority's figures were last worked out (the wall's
-- `workedOutAt`), and from how many register rows.
CREATE TABLE authority_figure_runs (
  authority_id  text PRIMARY KEY CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  worked_out_at timestamptz NOT NULL,
  register_rows integer NOT NULL CHECK (register_rows >= 0),
  cells         integer NOT NULL CHECK (cells >= 0)
);

-- RLS: ENABLE + FORCE on every table, one authority per transaction (`app.authority_id`).
-- The figures job lists WHICH authorities to work out under `app.oversight_figures_job` = 'on':
-- SELECT only, never a write, and only of these three tables (each authority's own work then runs
-- under `withAuthority`).
ALTER TABLE academy_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_register FORCE ROW LEVEL SECURITY;
CREATE POLICY academy_register_authority_isolation ON academy_register
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY academy_register_figures_job_list ON academy_register FOR SELECT
  USING (current_setting('app.oversight_figures_job', true) = 'on');

ALTER TABLE authority_figure_cells ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_figure_cells FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_figure_cells_authority_isolation ON authority_figure_cells
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_figure_cells_figures_job_list ON authority_figure_cells FOR SELECT
  USING (current_setting('app.oversight_figures_job', true) = 'on');

ALTER TABLE authority_figure_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_figure_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_figure_runs_authority_isolation ON authority_figure_runs
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_figure_runs_figures_job_list ON authority_figure_runs FOR SELECT
  USING (current_setting('app.oversight_figures_job', true) = 'on');
