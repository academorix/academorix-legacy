-- The platform word catalogue (sites revamp wave 3g, 15 Nov 2026; boards OpsWordCatalogue,
-- EditorWords). Number 29: 27 is the highest at the time of writing; re-check at merge.
--
-- Platform content, GLOBAL by design (no tenant column, no RLS): the words academy websites, widgets
-- and family emails say themselves, per language, written by Academorix operators (`website_content`
-- roster capability) and read by the public resolvers. The academy's own words are the tenant table
-- `site_word_overrides` below.
--
--   site_word_keys      the fixed list of phrases (key, area, kind, where used, limits); operators edit the
--                       words, never this list (it grows when the seed file gains a key)
--   site_words          the LIVE text of each phrase per language (a language that does not need a plural
--                       form has no row)
--   site_word_versions  the catalogue's versions, each a set of changed phrases: at most one open
--                       draft (draft / waiting / rejected); a published version is frozen. The second
--                       operator's approval publishes it.
--   site_word_overrides an academy's own words for one of the fixed-list phrases: `text` is its draft
--                       (null = back to default), `live_text` what visitors saw before the last edit;
--                       visitors see `text` once the site is published after the edit (read side).
--
-- Personal data: operator and member display names as they were at the time (history rows).

CREATE TABLE site_word_keys (
  key             text PRIMARY KEY CHECK (char_length(key) BETWEEN 3 AND 80),
  area            text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('button','eyebrow','sticky','form','email','heading','text','label','state')),
  used_in         text[] NOT NULL DEFAULT '{}',
  max_en          integer NOT NULL CHECK (max_en BETWEEN 1 AND 2000),
  max_ar          integer NOT NULL CHECK (max_ar BETWEEN 1 AND 2000),
  max_ru          integer NOT NULL CHECK (max_ru BETWEEN 1 AND 2500),
  created_version bigint NOT NULL
);

CREATE TABLE site_words (
  key     text NOT NULL REFERENCES site_word_keys (key) ON DELETE CASCADE,
  locale  text NOT NULL CHECK (locale IN ('en','ar','ru')),
  text    text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2500),
  version bigint NOT NULL,
  PRIMARY KEY (key, locale)
);

CREATE TABLE site_word_versions (
  version         bigserial PRIMARY KEY,
  status          text NOT NULL CHECK (status IN ('draft','waiting','rejected','published')),
  author_id       text NULL,
  author_name     text NOT NULL,
  submitted_by    text NULL,
  submitted_name  text NULL,
  note            text NULL CHECK (note IS NULL OR char_length(note) <= 500),
  changes         jsonb NOT NULL DEFAULT '{}'::jsonb,
  restored_from   bigint NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  submitted_at    timestamptz NULL,
  decided_by      text NULL,
  decided_name    text NULL,
  decided_at      timestamptz NULL,
  reject_reason   text NULL CHECK (reject_reason IS NULL OR char_length(reject_reason) BETWEEN 10 AND 500),
  published_at    timestamptz NULL
);
CREATE UNIQUE INDEX site_word_versions_one_open ON site_word_versions ((true))
  WHERE status IN ('draft','waiting','rejected');

-- No foreign key on `key` (F64): retiring a phrase from the platform catalogue deletes its key, and a
-- cascade from that global table would erase every academy's own wording of it. An academy's override
-- of a retired phrase is the academy's own text: it is kept, and simply not drawn while the key is gone.
CREATE TABLE site_word_overrides (
  tenant_id  uuid NOT NULL,
  key        text NOT NULL,
  locale     text NOT NULL CHECK (locale IN ('en','ar','ru')),
  text       text NULL CHECK (text IS NULL OR char_length(text) BETWEEN 1 AND 600),
  live_text  text NULL CHECK (live_text IS NULL OR char_length(live_text) BETWEEN 1 AND 600),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key, locale)
);

ALTER TABLE site_word_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_word_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY site_word_overrides_tenant_isolation ON site_word_overrides
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_word_overrides_migration_bypass ON site_word_overrides
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
