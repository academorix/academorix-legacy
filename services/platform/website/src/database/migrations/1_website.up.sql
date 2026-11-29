-- website: the public site's controlled content (Ops > Website). All tables are GLOBAL (Academorix's own
-- marketing site, no tenant): access is code-enforced behind the operator roster capability `website`;
-- the public reads answer only the fields a visitor may see. No personal data: operator user ids on who
-- created / approved only. Seeds: status chips from the landing page map, provider site fields from the
-- owner's rules (2026-11-15), and ONE draft promotion that reproduces today's founding announcement bar.
-- Nothing is made live by this migration (owner step: submit, a second operator approves).

CREATE TABLE website_promotions (
  id               uuid PRIMARY KEY,
  key              text NOT NULL,
  revision         int  NOT NULL,
  revision_of      uuid NULL,
  name             text NOT NULL,
  kind             text NOT NULL,
  copy             jsonb NOT NULL,
  link_href        text NOT NULL,
  targets          jsonb NOT NULL,
  starts_at        timestamptz NULL,
  ends_at          timestamptz NULL,
  priority         int  NOT NULL,
  live_source      text NOT NULL,
  offer_key        text NOT NULL,
  state            text NOT NULL,
  rejection_reason text NULL,
  superseded_at    timestamptz NULL,
  created_by       uuid NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  submitted_by     uuid NULL,
  submitted_at     timestamptz NULL,
  approved_by      uuid NULL,
  approved_at      timestamptz NULL,
  paused_at        timestamptz NULL,
  ended_at         timestamptz NULL,
  ended_by         uuid NULL,
  CONSTRAINT website_promotions_kind_chk CHECK (kind IN ('announcement_bar', 'pricing_callout', 'page_banner')),
  CONSTRAINT website_promotions_state_chk CHECK (state IN ('draft', 'submitted', 'approved', 'rejected', 'paused', 'ended')),
  CONSTRAINT website_promotions_source_chk CHECK (live_source IN ('none', 'founding_places_left')),
  CONSTRAINT website_promotions_window_chk CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE UNIQUE INDEX website_promotions_revision_idx ON website_promotions (key, revision);
-- One open revision per promotion: editing a live one creates a draft, never a second draft.
CREATE UNIQUE INDEX website_promotions_open_idx ON website_promotions (key) WHERE state IN ('draft', 'submitted', 'rejected');
CREATE INDEX website_promotions_state_idx ON website_promotions (state);

CREATE TABLE website_status_chips (
  key         text PRIMARY KEY,           -- page address (/product/shop) or topic (/product/staff#rota)
  label       text NOT NULL,              -- internal name, English
  kind        text NOT NULL,
  status      text NOT NULL,
  notes       jsonb NOT NULL,             -- optional note per locale { en?, ar?, ru? }
  changed_by  uuid NULL,                  -- null = seeded
  changed_at  timestamptz NOT NULL,
  reason      text NULL,
  CONSTRAINT website_status_chips_kind_chk CHECK (kind IN ('page', 'topic')),
  CONSTRAINT website_status_chips_status_chk CHECK (status IN ('live', 'beta_invite', 'coming'))
);

CREATE TABLE website_providers (
  key                 text PRIMARY KEY,
  show_on_site        boolean NOT NULL,
  wording             jsonb NOT NULL,     -- display wording per locale { en?, ar?, ru? }
  subprocessor        boolean NOT NULL,
  processing_location text NULL,
  purpose             jsonb NOT NULL,     -- per locale
  changed_by          uuid NULL,
  changed_at          timestamptz NOT NULL
);

-- Append-only history of every website write: ids, states, field NAMES and version numbers only
-- (never copy, amounts or notes). The operator trail (support) gets the same fact.
CREATE TABLE website_changes (
  id            uuid PRIMARY KEY,
  subject       text NOT NULL,            -- promotion | status | provider | catalogue
  subject_key   text NOT NULL,
  subject_id    uuid NULL,
  action        text NOT NULL,
  from_state    text NULL,
  to_state      text NULL,
  fields        text[] NOT NULL,
  version       int NULL,
  reason        text NULL,
  actor_user_id uuid NOT NULL,
  at            timestamptz NOT NULL
);
CREATE INDEX website_changes_subject_idx ON website_changes (subject, subject_key, at DESC);
CREATE OR REPLACE FUNCTION website_changes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER website_changes_no_update BEFORE UPDATE OR DELETE ON website_changes
  FOR EACH ROW EXECUTE FUNCTION website_changes_append_only();
CREATE TRIGGER website_changes_no_truncate BEFORE TRUNCATE ON website_changes
  FOR EACH STATEMENT EXECUTE FUNCTION website_changes_append_only();

-- The editable, versioned price catalogue (phase 2). `content` is the whole catalogue in the shape of
-- `CatalogueBook` (@academorix/domain). Version 1 is imported by an operator action, never by this
-- migration. Which version is "current" is derived from effective_at; see catalogue-resolver.ts.
CREATE TABLE website_catalogue_versions (
  id               uuid PRIMARY KEY,
  version          int  NOT NULL,
  state            text NOT NULL,
  content          jsonb NOT NULL,
  based_on         int NULL,
  note             text NULL,
  effective_at     timestamptz NULL,
  rejection_reason text NULL,
  created_by       uuid NOT NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  submitted_by     uuid NULL,
  submitted_at     timestamptz NULL,
  approved_by      uuid NULL,
  approved_at      timestamptz NULL,
  scheduled_by     uuid NULL,
  scheduled_at     timestamptz NULL,
  CONSTRAINT website_catalogue_versions_state_chk CHECK (state IN ('draft', 'submitted', 'rejected', 'approved', 'scheduled'))
);
CREATE UNIQUE INDEX website_catalogue_versions_version_idx ON website_catalogue_versions (version);
CREATE UNIQUE INDEX website_catalogue_versions_open_idx ON website_catalogue_versions ((1)) WHERE state IN ('draft', 'submitted', 'rejected');

INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason) VALUES
  ('/ai', 'Academorix AI', 'page', 'live', '{}', NULL, now(), NULL),
  ('/enterprise', 'Enterprise', 'page', 'live', '{}', NULL, now(), NULL),
  ('/oversight', 'Oversight', 'page', 'beta_invite', '{}', NULL, now(), NULL),
  ('/pricing', 'Pricing', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/app', 'The Academorix app', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/apps', 'Apps and integrations', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/branches', 'Branches', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/coach-studio', 'Coach Studio', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/coaching', 'Coaching and player cards', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/enrolment', 'Enrolment and people', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/finance', 'Finance', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/front-desk', 'Front desk', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/marketing', 'Marketing', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/marketing#ads', 'Marketing: Ads', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/product/messaging', 'Messages and community', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/payments', 'Academorix Pay', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/reports', 'Reports and dashboards', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/schedule', 'Schedule and attendance', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/setup', 'Set up and switch', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/setup#guided-onboarding', 'Set up and switch: Guided onboarding', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/product/shop', 'Shop', 'page', 'coming', '{}', NULL, now(), NULL),
  ('/product/staff', 'Staff and workforce', 'page', 'live', '{}', NULL, now(), NULL),
  ('/product/staff#inventory', 'Staff and workforce: Inventory', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/product/staff#rota', 'Staff and workforce: Rota', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/product/staff#tasks-and-checklists', 'Staff and workforce: Tasks and checklists', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/product/websites', 'Academy websites', 'page', 'live', '{}', NULL, now(), NULL),
  ('/resources', 'Resources', 'page', 'live', '{}', NULL, now(), NULL),
  ('/safety', 'Guardian safety', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/academy-owners', 'Academy owners', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/athletes', 'Athletes', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/coaches', 'Coaches', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/families', 'Families', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/front-desk', 'Front desk', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/medical-staff', 'Medical staff', 'page', 'live', '{}', NULL, now(), NULL),
  ('/solutions/schools', 'Schools', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/athletics', 'Athletics', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/athletics#ai-and-analysis', 'Athletics: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/basketball', 'Basketball', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/basketball#ai-and-analysis', 'Basketball: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/football', 'Football', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/football#ai-and-analysis', 'Football: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/gymnastics', 'Gymnastics', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/gymnastics#ai-and-analysis', 'Gymnastics: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/handball', 'Handball', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/handball#ai-and-analysis', 'Handball: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/karate', 'Karate and martial arts', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/karate#ai-and-analysis', 'Karate and martial arts: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/padel', 'Padel', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/padel#ai-and-analysis', 'Padel: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/swimming', 'Swimming', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/swimming#ai-and-analysis', 'Swimming: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/tennis', 'Tennis', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/tennis#ai-and-analysis', 'Tennis: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/sports/volleyball', 'Volleyball', 'page', 'live', '{}', NULL, now(), NULL),
  ('/sports/volleyball#ai-and-analysis', 'Volleyball: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/status', 'System status', 'page', 'coming', '{}', NULL, now(), NULL),
  ('/trust/data-residency', 'Data residency', 'page', 'live', '{}', NULL, now(), NULL),
  ('/white-label', 'Branding and white label', 'page', 'live', '{}', NULL, now(), NULL),
  ('/white-label#own-email-sender', 'Branding and white label: Own email sender', 'topic', 'coming', '{}', NULL, now(), NULL),
  ('/white-label#white-label', 'Branding and white label: White label', 'topic', 'coming', '{}', NULL, now(), NULL);
