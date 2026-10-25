/**
 * Code-owned copy: the words inside the coded illustrations (phone and console mockups, player
 * cards, the day timeline, the safety tracker) and a few control labels that live with their
 * component rather than in the Studio. Authored in English in the component as `tx("…")`; the
 * Arabic and Russian are here, keyed by the exact English (`./ar.json`, `./ru.json`).
 *
 * Page copy is not here: every heading, paragraph and label a marketer edits is Sanity content
 * (`lib/marketing/content`). `scripts/ui-copy.test.mjs` fails when a `tx("…")` string has no
 * Arabic or Russian entry.
 */
import type { Locale } from "@/lib/i18n/locale";

import { fill } from "../copy";
import AR from "./ar.json";
import RU from "./ru.json";

/** Translate an English UI string; `{token}`s and ICU plurals are filled for the locale. */
export type Tx = (en: string, values?: Record<string, string | number>) => string;

const DICTS: Record<Locale, Readonly<Record<string, string>> | null> = {
  en: null,
  ar: AR,
  ru: RU,
};

export function uiT(locale: Locale): Tx {
  const dict = DICTS[locale];
  return (en, values) => {
    const s = dict?.[en] ?? en;
    return values ? fill(s, values, locale) : s;
  };
}
