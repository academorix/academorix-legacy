-- Website forms (sites revamp, plan sites-builder Stage 4 §9, canvas SiteTrialBook / SiteTrialCode /
-- SiteTrialInstant / SiteRegister / EditorForms, 15 Nov 2026). Number 18: the next free one here at
-- 2026-11-15 (16 is site_versions); re-check at merge.
--
-- site_form_settings: the academy's form settings (EditorForms): what families can book, how the
-- contact is confirmed, staff confirm or automatic trials, places kept for staff, the staff notice
-- and who gets it. One row per academy; a missing row means SITE_FORM_DEFAULTS (@academorix/domain).
-- Member ids only (no names).
--
-- site_form_requests: a family's form answer from the public site or a widget, kept here only until
-- the contact is confirmed with a 6-digit code (then handed to people as a lead, `source = website`,
-- and `details` is cleared) or until it expires (24 hours: the row is deleted). The code is stored
-- as an HMAC only; the handle the family's pages carry is stored as its SHA-256 only.
--
--   kind            trial | register | enquiry
--   status          pending (code sent) | sent (confirmed and handed over); an expired request is
--                   deleted, never marked, so there is no `expired` status
--   details         PII: name, email, phone, child's first name, age band, message, answers
--                   (cleared to NULL once handed to people)
--   choice          the site's public keys chosen (trial, programme, branch, sport): no person
--   idem_hash       SHA-256 of the Worker's per-form key: a double submit is one request
--   handle_hash     SHA-256 of the opaque handle (the raw handle is never stored)
--   code_hash       HMAC-SHA256 of the current code under SitesFormSigningKey
--   tries / paused_until / sends / resend_at / code_expires_at   the code's limits
--   outcome         requested | booked | waits (after confirmation)
--   seq             1, 2, 3 … per academy and kind: the reference families quote (TR-4821)
--   lead_id         the people lead it became (an id only)
--   noticed_at      when the batched staff notice counted it (null = still to count)
--
-- Personal data: `details` (pii) until confirmation or expiry, never logged, never in analytics;
-- stored in the UAE region like every marketing table. Tenant-owned: RLS ENABLE + FORCE with the
-- tenant policy; tenant erasure deletes both tables with the academy.

CREATE TABLE site_form_settings (
  tenant_id   uuid PRIMARY KEY,
  settings    jsonb NOT NULL,
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL
);

ALTER TABLE site_form_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_form_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY site_form_settings_tenant_isolation ON site_form_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_form_settings_migration_bypass ON site_form_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE site_form_requests (
  tenant_id        uuid NOT NULL,
  id               uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('trial', 'register', 'enquiry')),
  status           text NOT NULL CHECK (status IN ('pending', 'sent')),
  locale           text NOT NULL,
  channel          text NOT NULL CHECK (channel IN ('email', 'sms')),
  details          jsonb NULL,
  choice           jsonb NOT NULL,
  contact_masks    jsonb NOT NULL,
  idem_hash        text NOT NULL,
  handle_hash      text NOT NULL,
  code_hash        text NULL,
  code_expires_at  timestamptz NULL,
  tries            integer NOT NULL DEFAULT 0,
  paused_until     timestamptz NULL,
  sends            integer NOT NULL DEFAULT 0,
  resend_at        timestamptz NULL,
  outcome          text NULL CHECK (outcome IS NULL OR outcome IN ('requested', 'booked', 'waits')),
  seq              integer NULL,
  lead_id          text NULL,
  created_at       timestamptz NOT NULL,
  expires_at       timestamptz NOT NULL,
  sent_at          timestamptz NULL,
  noticed_at       timestamptz NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idem_hash),
  UNIQUE (tenant_id, handle_hash),
  -- the promise in the header: once handed over, the family's details are gone (W1)
  CONSTRAINT site_form_requests_no_details_when_done CHECK (status = 'pending' OR details IS NULL)
);
CREATE UNIQUE INDEX site_form_requests_seq_idx
  ON site_form_requests (tenant_id, kind, seq) WHERE seq IS NOT NULL;
CREATE INDEX site_form_requests_expiry_idx ON site_form_requests (expires_at) WHERE status = 'pending';
CREATE INDEX site_form_requests_notice_idx
  ON site_form_requests (tenant_id, sent_at) WHERE status = 'sent' AND noticed_at IS NULL;

ALTER TABLE site_form_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_form_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY site_form_requests_tenant_isolation ON site_form_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_form_requests_migration_bypass ON site_form_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
