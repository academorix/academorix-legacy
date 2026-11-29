-- The website asks (sites revamp, boards CoachConsent and QuotePermission, 15 Nov 2026). Number 27.
--
-- site_coach_asks: "Ask more staff". One row per staff member the academy asked to say whether
-- their profile may be shown on its website (`site-asks.ts`); asked again at most once a day.
--   user_id     the staff member's account (their own answer stays in settings,
--               `marketing.website.showMe`, whose history is who + when)
--   staff_ref   their `stf_…` record (what the editor chose)
--   asked_by    the member who pressed Ask (user id; names are read per request, never stored)
--
-- site_coach_profiles: what the staff member chose to show besides their first name, role and
-- official photo: their surname (off by default) and a short bio they wrote (at most 160
-- characters). Theirs only: written by the member in the app, read for the website.
--
-- site_quote_asks: "Ask a guardian". The academy asks a guardian whether it may quote their own
-- words on its website; the guardian says yes (choosing how to be named) or no, and may take a yes
-- back at any time. The quote is the guardian's feedback as the academy typed it; never a child's
-- name (the editor is told so; the notification carries the ask id only).
--   id            `qas_…` (random)
--   guardian_id   the guardian's account
--   quote         at most 400 characters
--   source        where the words came from ("From your feedback after the autumn term"), ≤ 120
--   team          the child's team or group ("Boys football, U10") for the role-only name, ≤ 80
--   status        asked → yes | no; yes → withdrawn; no | withdrawn → yes
--   name_as       full ("Fatima Al Zaabi, guardian") | short ("Fatima A., guardian") | role
--   permission_at the first yes: the website's quote carries it as its permission record
--   events        [{ event, at, nameAs? }]: the guardian's history (asked, yes, no, withdrawn)
--
-- Tenant-owned: RLS ENABLE + FORCE with the tenant policy; tenant erasure deletes them with the
-- academy.
CREATE TABLE site_coach_asks (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  staff_ref  text NOT NULL CHECK (staff_ref ~ '^stf_[A-Za-z0-9]{6,40}$'),
  asked_by   uuid NOT NULL,
  asked_at   timestamptz NOT NULL DEFAULT now(),
  times      integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE site_coach_profiles (
  tenant_id     uuid NOT NULL,
  user_id       uuid NOT NULL,
  show_surname  boolean NOT NULL DEFAULT false,
  bio           text NOT NULL DEFAULT '' CHECK (length(bio) <= 160),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE site_quote_asks (
  tenant_id      uuid NOT NULL,
  id             text NOT NULL CHECK (id ~ '^qas_[A-Za-z0-9_-]{12}$'),
  guardian_id    uuid NOT NULL,
  quote          text NOT NULL CHECK (length(quote) BETWEEN 1 AND 400),
  source         text CHECK (source IS NULL OR length(source) <= 120),
  team           text CHECK (team IS NULL OR length(team) <= 80),
  status         text NOT NULL DEFAULT 'asked' CHECK (status IN ('asked', 'yes', 'no', 'withdrawn')),
  name_as        text CHECK (name_as IS NULL OR name_as IN ('full', 'short', 'role')),
  permission_at  timestamptz,
  events         jsonb NOT NULL DEFAULT '[]'::jsonb,
  asked_by       uuid NOT NULL,
  asked_at       timestamptz NOT NULL DEFAULT now(),
  answered_at    timestamptz,
  withdrawn_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  -- a yes, or a withdrawn yes, always has its permission time: the website's consent evidence
  CONSTRAINT site_quote_asks_yes_has_permission CHECK (status NOT IN ('yes', 'withdrawn') OR permission_at IS NOT NULL)
);
CREATE INDEX site_quote_asks_guardian_idx ON site_quote_asks (tenant_id, guardian_id, asked_at DESC);
CREATE INDEX site_quote_asks_tenant_idx ON site_quote_asks (tenant_id, asked_at DESC);

ALTER TABLE site_coach_asks ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_coach_asks FORCE ROW LEVEL SECURITY;
CREATE POLICY site_coach_asks_tenant_isolation ON site_coach_asks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_coach_asks_migration_bypass ON site_coach_asks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE site_coach_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_coach_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY site_coach_profiles_tenant_isolation ON site_coach_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_coach_profiles_migration_bypass ON site_coach_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE site_quote_asks ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_quote_asks FORCE ROW LEVEL SECURITY;
CREATE POLICY site_quote_asks_tenant_isolation ON site_quote_asks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_quote_asks_migration_bypass ON site_quote_asks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
