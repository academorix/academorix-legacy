-- The platform's default wording for a catalogue notification (HARDCODED-SCAN-PLAN move 7).
--
-- Resolution when a notification is rendered: the academy's published copy
-- (notification_template_overrides) > the PLATFORM's published copy (this table) > the code's text.
-- An operator keeps a draft per key, language and channel in Ops and publishes it; every version
-- is kept. Same words, limits and exclusions as an academy's copy (copy.ts / copy-api.ts): the
-- fixed-wording kinds never get a row (the Ops endpoints refuse them).
--
-- GLOBAL by design (Academorix's own wording, no tenant, no RLS), like starter_policy_versions
-- and the website control tables: every write goes through platform-copy-api.ts behind the
-- Support Service's operator gate; every read is `publishedPlatformCopy` (platform-copy.ts).
-- No personal data: operator user ids and the text the operator wrote (placeholders only).

CREATE TABLE platform_copy_versions (
  id           uuid PRIMARY KEY,
  key          text NOT NULL CHECK (length(key) BETWEEN 3 AND 80),    -- `<category>.<kind>`
  locale       text NOT NULL CHECK (locale IN ('en', 'ar', 'ru')),
  channel      text NOT NULL CHECK (channel IN ('push', 'sms', 'whatsapp', 'email')),
  version      integer NOT NULL CHECK (version > 0),
  status       text NOT NULL CHECK (status IN ('draft', 'published', 'withdrawn')),
  subject      text CHECK (subject IS NULL OR length(subject) <= 120),
  body         text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  change_note  text NOT NULL CHECK (length(change_note) BETWEEN 10 AND 500),
  edited_by    text NOT NULL,           -- usr_… the operator who last edited the draft
  edited_at    timestamptz NOT NULL DEFAULT now(),
  published_by text,                    -- who published, or who withdrew (the row then keeps the last text)
  published_at timestamptz,
  UNIQUE (key, locale, channel, version),
  CHECK (status = 'draft' OR (published_by IS NOT NULL AND published_at IS NOT NULL))
);
-- one waiting draft per key, language and channel
CREATE UNIQUE INDEX platform_copy_one_draft
  ON platform_copy_versions (key, locale, channel) WHERE status = 'draft';
-- the served version: the newest published-or-withdrawn row per language; withdrawn = the code's text
CREATE INDEX platform_copy_served
  ON platform_copy_versions (key, channel, locale, version DESC) WHERE status <> 'draft';
