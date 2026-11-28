-- Video and voice-note answers of a visit (ACA-878, row IN-14; CTO decision of 26 Nov): behind a
-- per-authority setting OFF by default until counsel replies, a notice before every recording, never
-- hidden, private storage, kept 12 months by default and never longer.
--
-- An authority is a realm, not a tenant (ADR 0057): both tables carry `authority_id` under RLS ENABLE +
-- FORCE on `app.authority_id` (authority-context.ts), like migrations 1 and 2.

-- authority_answer_media_settings: one row per authority once its head of licensing has changed anything; no row
-- means the defaults (both off, 12 months). `updated_by` is the head of licensing's user id, never a name.
CREATE TABLE authority_answer_media_settings (
  authority_id     text PRIMARY KEY CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  video_answers    boolean NOT NULL DEFAULT false,
  voice_answers    boolean NOT NULL DEFAULT false,
  retention_months integer NOT NULL DEFAULT 12 CHECK (retention_months BETWEEN 1 AND 12),
  updated_by       text NOT NULL CHECK (updated_by ~ '^usr_[0-9A-Za-z]{1,96}$'),
  updated_at       timestamptz NOT NULL
);

-- visit_answer_recordings: one row per recording permit, issued only after the notice was shown and the
-- people present told (`told_present` must be true: no hidden recording). The row is the record that
-- the notice came first; the clip itself is a `visit_video` / `visit_voice_note` file (A13). Ids,
-- references and times only: the inspector's user id, the academy's register reference, the visit's
-- and the item's references. Deleted at `retain_until` (at most 12 months after the permit).
CREATE TABLE visit_answer_recordings (
  authority_id      text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  recording_id      uuid NOT NULL,
  purpose           text NOT NULL CHECK (purpose IN ('visit_video', 'visit_voice_note')),
  academy_ref       text NOT NULL CHECK (academy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
  visit_ref         text NOT NULL CHECK (visit_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  item_key          text NOT NULL CHECK (item_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  recorded_by       text NOT NULL CHECK (recorded_by ~ '^usr_[0-9A-Za-z]{1,96}$'),
  recorder_role     text NOT NULL CHECK (recorder_role IN ('chairman', 'head_of_licensing', 'inspector',
                      'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor')),
  notice_version    text NOT NULL CHECK (notice_version ~ '^[0-9]{1,8}$'),
  notice_shown_at   timestamptz NOT NULL,
  told_present      boolean NOT NULL CHECK (told_present),
  permitted_at      timestamptz NOT NULL,
  permit_expires_at timestamptz NOT NULL,
  max_duration_ms   integer NOT NULL CHECK (max_duration_ms BETWEEN 1 AND 30000),
  max_bytes         integer NOT NULL CHECK (max_bytes BETWEEN 1 AND 33554432),
  retain_until      timestamptz NOT NULL,
  PRIMARY KEY (authority_id, recording_id),
  CHECK (notice_shown_at <= permitted_at + interval '2 minutes'),
  CHECK (permit_expires_at > permitted_at),
  CHECK (retain_until > permitted_at AND retain_until <= permitted_at + interval '12 months 1 day')
);
CREATE INDEX visit_answer_recordings_retain_until ON visit_answer_recordings (retain_until);

-- RLS: ENABLE + FORCE, one authority per transaction. The retention job lists WHICH authorities hold a
-- recording past its time under `app.oversight_answer_media_purge` = 'on': SELECT only, never a write
-- (each authority's deletion then runs under `withAuthority`).
ALTER TABLE authority_answer_media_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_answer_media_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_answer_media_settings_authority_isolation ON authority_answer_media_settings
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));

ALTER TABLE visit_answer_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit_answer_recordings FORCE ROW LEVEL SECURITY;
CREATE POLICY visit_answer_recordings_authority_isolation ON visit_answer_recordings
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY visit_answer_recordings_purge_list ON visit_answer_recordings FOR SELECT
  USING (current_setting('app.oversight_answer_media_purge', true) = 'on');
