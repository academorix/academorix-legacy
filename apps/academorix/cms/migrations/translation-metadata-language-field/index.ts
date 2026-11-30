/**
 * One-off data migration for the Sanity v6 upgrade.
 *
 * `@sanity/document-internationalization` 6 stores its `translation.metadata` links with
 * `sanity-plugin-internationalized-array` 5, which reads the language from a dedicated
 * `language` field instead of `_key`. Until this runs, the Studio's "Translations" menu does not
 * see the existing EN↔AR links (the landing does not read `translation.metadata`, so the site is
 * unaffected). The helper only touches array items that have no `language` yet, so a re-run is a
 * no-op.
 *
 * 🔒 Human, after a backup (`npx sanity dataset export production`):
 *   cd apps/academorix/cms
 *   npx sanity migration run translation-metadata-language-field              # dry run
 *   npx sanity migration run translation-metadata-language-field --no-dry-run
 */
import { migrateToLanguageField } from "sanity-plugin-internationalized-array/migrations";

export default migrateToLanguageField(["translation.metadata"]);
