import { levelLabel, type ScopeLevels } from "@academorix/domain";
import { scopeLabelKey, tenantLabelOverrides, type Translate } from "@academorix/i18n";

import type { ScopeOption } from "./model";

/*
 * The scope options in the reader's language. The model stays pure and language-free (its
 * labels are the English fallback); the words come from the i18n catalogue: `scope.all` for the
 * "All …" entry and `scope.<level>.one|other` for the level words, with the tenant's renames
 * ("Squad", "Campus") winning over the catalogue exactly as `tenantLabelOverrides` decides.
 */

export interface ScopeLabelLanguage {
  /** The active translator (`useI18n().t`). */
  t: Translate;
  /** The catalogue language ("en", "ar", "ru"): picks the tenant's localised renames and casing. */
  language: string;
}

/** A level's word for the reader: the tenant's rename, else the catalogue, else the definition. */
export function scopeLevelWord(
  levels: ScopeLevels,
  key: string,
  { t, language }: ScopeLabelLanguage,
  opts: { plural?: boolean } = {},
): string {
  const messageKey = scopeLabelKey(key, opts.plural ?? false);
  const renamed = tenantLabelOverrides(levels.all, language)[messageKey];
  return renamed ?? t.dynamic(messageKey, levelLabel(levels, key, opts));
}

export function localizeScopeOptions(
  options: readonly ScopeOption[],
  levels: ScopeLevels,
  lang: ScopeLabelLanguage,
): ScopeOption[] {
  return options.map((o) => {
    if (o.allOf) {
      const word = scopeLevelWord(levels, o.allOf, lang, { plural: true });
      return {
        ...o,
        label: lang.t.dynamic("scope.all", o.label, {
          levelPlural: word.toLocaleLowerCase(lang.language),
        }),
      };
    }
    return o.level ? { ...o, levelLabel: scopeLevelWord(levels, o.level, lang) } : o;
  });
}
