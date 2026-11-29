-- The fifteen languages of an academy site (owner, 16 Nov 2026; plan .claude/worktrees/LANGUAGES-15.md).
-- Number 35: 33 is the highest at the time of writing; re-check at merge.
--
--   en ar hi ur bn ml fil fa ru zh-Hans fr es pt-BR de tr
--
-- Three tables hold a language code under a CHECK that only knew en, ar and ru; the check is widened
-- to the fifteen (a classic, schema 1 site still only ever writes en, ar and ru: that is the
-- document validator's rule, not a column's). The word catalogue's limits per language are not
-- stored for the twelve new languages: they follow from the English limit and the language's factor
-- (`siteLimitFor` in @academorix/domain), so only the places a phrase is used are new.
--
--   site_word_keys.places  the place ids a phrase is used in (`trial`, `sticky`, `email` ...), besides
--                          the source files in `used_in`: the Ops list says "Trial booking", never a path.
--
-- Platform content stays GLOBAL and tenant tables keep their RLS; no personal data is added.

ALTER TABLE site_words DROP CONSTRAINT IF EXISTS site_words_locale_check;
ALTER TABLE site_words ADD CONSTRAINT site_words_locale_check
  CHECK (locale IN ('en','ar','hi','ur','bn','ml','fil','fa','ru','zh-Hans','fr','es','pt-BR','de','tr'));

ALTER TABLE site_word_overrides DROP CONSTRAINT IF EXISTS site_word_overrides_locale_check;
ALTER TABLE site_word_overrides ADD CONSTRAINT site_word_overrides_locale_check
  CHECK (locale IN ('en','ar','hi','ur','bn','ml','fil','fa','ru','zh-Hans','fr','es','pt-BR','de','tr'));

ALTER TABLE site_assistant_drafts DROP CONSTRAINT IF EXISTS site_assistant_drafts_locale_check;
ALTER TABLE site_assistant_drafts ADD CONSTRAINT site_assistant_drafts_locale_check
  CHECK (locale IN ('en','ar','hi','ur','bn','ml','fil','fa','ru','zh-Hans','fr','es','pt-BR','de','tr'));

ALTER TABLE site_word_keys ADD COLUMN IF NOT EXISTS places text[] NOT NULL DEFAULT '{}';
