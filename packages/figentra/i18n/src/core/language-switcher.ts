import type { ResolvedLocale } from "./define-locales";
import { dirOf, languageOf, type Direction } from "./rtl";

/*
 * The language switcher's model: the one list every app draws (spec: LANGUAGE-SWITCHER-SPEC.md).
 * Pure and platform-neutral: the web and native components (`@academorix/i18n/web`, `/native`)
 * and every app's tests use it as it is.
 *
 *   rows       the native name first, the name in the reader's language second (muted; left out
 *              when it is the same), the code, and the `lang` / `dir` the native name carries
 *   groups     "Suggested" (the current language, the academy's, the device's: no duplicates),
 *              then "All languages" sorted by the reader's own collation
 *   search     type-to-filter on the native name, the translated name, the English name and the
 *              code ("ar", "عربي" and "Arabic" all find Arabic), case and accent blind
 *   no flags, no regions, no "beta": a language is not a country, and a listed language is read
 */

export interface LanguageRow {
  code: string;
  /** The language's own name, in its own script ("العربية"). */
  native: string;
  /** The name in the reader's language, or null when it adds nothing (same as the native one). */
  translated: string | null;
  /** The English name ("Arabic"): searched, never drawn. */
  english: string;
  /** Direction of the native name (`dir` attribute): the document flips for ar, fa, ur. */
  dir: Direction;
  current: boolean;
}

export interface LanguageGroups {
  /** The current language, the academy's and the device's, in that order, without duplicates. */
  suggested: LanguageRow[];
  /** Every language, sorted by the reader's language. */
  all: LanguageRow[];
}

export interface LanguageListInput {
  /** The pickable locales (`set.list()`: QA pseudo-locales are never in it). */
  locales: readonly Pick<ResolvedLocale, "code" | "label" | "nativeLabel" | "dir">[];
  /** The language in use now. */
  current: string;
  /** The academy's language, when the person is inside one. */
  academy?: string | null;
  /** The device or browser languages in order of preference (`navigator.languages`). */
  device?: readonly string[] | string | null;
  /** The reader's language: the translated names and the sort follow it (default: `current`). */
  reader?: string;
  /** The name of `code` in `reader`; default `Intl.DisplayNames`. Null = unknown. */
  nameIn?: (code: string, reader: string) => string | null;
}

/** The name of a language in another, from the platform's own data; null when it has none. */
export function displayNameOf(code: string, reader: string): string | null {
  try {
    const name = new Intl.DisplayNames([reader], { type: "language", fallback: "none" }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : null;
  } catch {
    return null;
  }
}

const normalise = (s: string): string =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[‎‏؜]/g, "").trim();

/** Maps a tag ("ar-SA", "en_GB") to one of the listed codes: exact, else the same language. */
function listedCode(tag: string, codes: readonly string[]): string | null {
  const t = tag.replace("_", "-");
  const exact = codes.find((c) => c.toLowerCase() === t.toLowerCase());
  if (exact) return exact;
  const lang = languageOf(t);
  return codes.find((c) => languageOf(c) === lang) ?? null;
}

/** The rows and the two groups, ready to draw. */
export function languageGroups(input: LanguageListInput): LanguageGroups {
  const reader = input.reader ?? input.current;
  const nameIn = input.nameIn ?? displayNameOf;
  const codes = input.locales.map((l) => l.code);
  const rowOf = (l: LanguageListInput["locales"][number]): LanguageRow => {
    const translated = reader === l.code ? null : (nameIn(l.code, reader) ?? null);
    const sameName = translated !== null && normalise(translated) === normalise(l.nativeLabel);
    return {
      code: l.code,
      native: l.nativeLabel,
      translated: sameName ? null : translated,
      english: l.label,
      dir: l.dir ?? dirOf(l.code),
      current: l.code === input.current,
    };
  };
  const rows = input.locales.map(rowOf);
  const by = new Map(rows.map((r) => [r.code, r]));

  const device = typeof input.device === "string" ? [input.device] : (input.device ?? []);
  const wanted = [
    listedCode(input.current, codes),
    input.academy ? listedCode(input.academy, codes) : null,
    ...device.map((d) => listedCode(d, codes)),
  ];
  const seen = new Set<string>();
  const suggested: LanguageRow[] = [];
  for (const code of wanted) {
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const row = by.get(code);
    if (row) suggested.push(row);
  }

  const collator = new Intl.Collator(reader);
  const all = [...rows].sort((a, b) => collator.compare(a.native, b.native));
  return { suggested, all };
}

/** Whether a row answers a typed query: native, translated, English name or code. */
export function matchesLanguage(row: LanguageRow, query: string): boolean {
  const q = normalise(query);
  if (!q) return true;
  return [row.native, row.translated ?? "", row.english, row.code].some((s) =>
    normalise(s).includes(q),
  );
}

/**
 * The groups for a query. With no query, both groups as they are; with one, a single flat list of
 * the matches under "All languages" and no Suggested group (a language is never shown twice).
 */
export function filterLanguageGroups(groups: LanguageGroups, query: string): LanguageGroups {
  if (!normalise(query)) return groups;
  return { suggested: [], all: groups.all.filter((r) => matchesLanguage(r, query)) };
}

/**
 * What a screen reader says for a row: the native name, then the translated one, then "selected"
 * when it is the current language (`selectedWord` is the app's own translated word).
 */
export function languageSpeech(row: LanguageRow, selectedWord: string): string {
  return [row.native, row.translated, row.current ? selectedWord : null]
    .filter((p): p is string => Boolean(p))
    .join(", ");
}
