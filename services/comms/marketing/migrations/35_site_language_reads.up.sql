-- The native reader's record per site language (sites revamp wave 8b, 16 Nov 2026), number 35: 34 is
-- the highest at the time of writing; re-check at merge.
--
-- The twelve languages that join English, Arabic and Russian are Beta until a native reader has read
-- the platform's words in them (owner decision, LANGUAGES-15-SITES.md). Ops records that read here, per
-- language: who read (the reader's name), the day they finished, and which operator recorded it. One
-- row per language, replaced by a new read and deleted when an operator takes the record back.
--
-- Platform content, GLOBAL by design (no tenant column, no RLS), like the word catalogue it is about.
-- Personal data: the reader's name (an adult outside the company who read the words) and the
-- recording operator's display name as it was at the time; no contact detail, no academy data.
-- Written only by operators with the `website_content` roster capability (`site-language-reads.ts`);
-- every write is in the operator trail with the language code only, never a name.
CREATE TABLE site_language_reads (
  locale        text PRIMARY KEY
                CHECK (locale IN ('hi','ur','bn','ml','fil','fa','zh-Hans','fr','es','pt-BR','de','tr')),
  reader_name   text NOT NULL CHECK (char_length(reader_name) BETWEEN 2 AND 80),
  read_on       date NOT NULL,
  recorded_by   text NOT NULL,
  recorded_name text NOT NULL,
  recorded_at   timestamptz NOT NULL
);
