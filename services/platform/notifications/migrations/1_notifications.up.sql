-- notifications: intents → shouldDeliver (preferences, quiet hours, digest, mandatory) → the
-- inbox (in-app) + a delivery log per channel with retries. Channel adapters: email (Resend),
-- push (Expo), SMS / WhatsApp stubs. Tenant isolation: RLS ENABLE + FORCE below.

CREATE EXTENSION IF NOT EXISTS ltree;

-- Tenants seen (the retry / digest crons iterate them). Ids only — global by design.
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

-- The academy's defaults (console Settings → Notifications): matrix, modes, quiet hours, digest.
CREATE TABLE academy_defaults (
  tenant_id  uuid PRIMARY KEY,
  settings   jsonb NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS academy_defaults_tenant_idx ON academy_defaults (tenant_id);
ALTER TABLE academy_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_defaults FORCE ROW LEVEL SECURITY;
CREATE POLICY academy_defaults_tenant_isolation ON academy_defaults
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY academy_defaults_migration_bypass ON academy_defaults
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- One person's preferences in this academy (Preference minus userId); absent = academy defaults.
CREATE TABLE preferences (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  preference jsonb NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS preferences_tenant_idx ON preferences (tenant_id);
ALTER TABLE preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY preferences_tenant_isolation ON preferences
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY preferences_migration_bypass ON preferences
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The inbox. One row per (recipient, dedupeKey): a redelivered intent is a no-op.
CREATE TABLE notifications (
  id                uuid PRIMARY KEY,            -- ntf_…
  tenant_id         uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  category          text NOT NULL,
  kind              text NOT NULL,
  title             text NOT NULL,
  body              text NOT NULL,
  athlete_id        uuid NULL,
  data              jsonb NOT NULL,              -- ids / amounts only (no PII beyond the recipient)
  deep_link         jsonb NULL,
  actions           jsonb NOT NULL,
  mandatory         boolean NOT NULL,
  in_inbox          boolean NOT NULL,            -- false when the in-app channel was muted
  dedupe_key        text NOT NULL,
  created_at        timestamptz NOT NULL,
  read_at           timestamptz NULL,
  archived_at       timestamptz NULL,
  acted_with        text NULL,
  CONSTRAINT notifications_recipient_dedupe_key UNIQUE (tenant_id, recipient_user_id, dedupe_key)
);
CREATE INDEX notifications_inbox_idx ON notifications (tenant_id, recipient_user_id, created_at DESC) WHERE in_inbox;
CREATE INDEX IF NOT EXISTS notifications_tenant_idx ON notifications (tenant_id);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_tenant_isolation ON notifications
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY notifications_migration_bypass ON notifications
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The delivery log: one row per (notification, channel) with its attempts and retry schedule.
CREATE TABLE deliveries (
  id                uuid PRIMARY KEY,            -- dlv_…
  tenant_id         uuid NOT NULL,
  notification_id   uuid NOT NULL REFERENCES notifications (id),
  recipient_user_id uuid NOT NULL,
  channel           text NOT NULL,               -- in_app | push | email | sms | whatsapp
  mode              text NOT NULL,               -- instant | deferred | digest
  status            text NOT NULL,               -- queued | sent | delivered | failed | bounced | skipped
  attempts          jsonb NOT NULL,              -- DeliveryAttempt[]
  provider_ref      text NULL,
  send_at           timestamptz NOT NULL,        -- quiet-hours end / digest time / now
  next_retry_at     timestamptz NULL,
  last_error        text NULL,                   -- redacted provider error (no addresses, no keys)
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);
CREATE INDEX deliveries_due_idx ON deliveries (tenant_id, status, send_at);
CREATE INDEX deliveries_retry_idx ON deliveries (tenant_id, next_retry_at) WHERE status = 'failed';
CREATE INDEX IF NOT EXISTS deliveries_tenant_idx ON deliveries (tenant_id);
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY deliveries_tenant_isolation ON deliveries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY deliveries_migration_bypass ON deliveries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Expo push tokens (device registration). The token is a device address: treated as PII.
CREATE TABLE push_devices (
  id         uuid PRIMARY KEY,                   -- pdv_…
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  platform   text NOT NULL,                      -- ios | android | web
  token      text NOT NULL,
  created_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  CONSTRAINT push_devices_token_key UNIQUE (tenant_id, token)
);
CREATE INDEX IF NOT EXISTS push_devices_tenant_idx ON push_devices (tenant_id);
ALTER TABLE push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY push_devices_tenant_isolation ON push_devices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY push_devices_migration_bypass ON push_devices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Read model of people.guardian-linked: who to tell about a child (session changes, absences).
CREATE TABLE guardian_links (
  tenant_id  uuid NOT NULL,
  athlete_id uuid NOT NULL,
  user_id    uuid NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, athlete_id, user_id)
);
CREATE INDEX IF NOT EXISTS guardian_links_tenant_idx ON guardian_links (tenant_id);
ALTER TABLE guardian_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_links FORCE ROW LEVEL SECURITY;
CREATE POLICY guardian_links_tenant_isolation ON guardian_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guardian_links_migration_bypass ON guardian_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE announcements (
  id            uuid PRIMARY KEY,                -- ann_…
  tenant_id     uuid NOT NULL,
  audience      jsonb NOT NULL,                  -- AnnouncementAudience
  channels      text[] NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  pinned        boolean NOT NULL,
  send_at       timestamptz NOT NULL,
  status        text NOT NULL,                   -- scheduled | sent
  recipients    integer NOT NULL,
  recipient_ids uuid[] NOT NULL,                 -- resolved when sent / scheduled (grants + rosters)
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS announcements_tenant_idx ON announcements (tenant_id);
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements FORCE ROW LEVEL SECURITY;
CREATE POLICY announcements_tenant_isolation ON announcements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY announcements_migration_bypass ON announcements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
