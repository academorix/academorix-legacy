/*
 * The language list's rows, as data (F16): the order is the catalogue's (never sorted here), exactly the
 * code of the app's current language is marked, the English name is shown under the native one only when
 * it differs (a language shows in its own script), a beta language keeps its flag. A current code that is
 * not in the list (a stale stored value) marks nothing; an empty list is empty.
 */

export interface LanguageEntry<C extends string = string> {
  code: C;
  label: string;
  nativeLabel: string;
  beta?: boolean;
}

export interface LanguageRow<C extends string = string> {
  code: C;
  nativeLabel: string;
  /** The English name under the native one; null when it is the same text. */
  subLabel: string | null;
  current: boolean;
  beta: boolean;
}

export function languageRows<C extends string>(
  languages: readonly LanguageEntry<C>[],
  current: string,
): LanguageRow<C>[] {
  return languages.map((l) => ({
    code: l.code,
    nativeLabel: l.nativeLabel,
    subLabel: l.nativeLabel !== l.label ? l.label : null,
    current: l.code === current,
    beta: l.beta === true,
  }));
}

/** Picking the current language does nothing (no haptic, no write); any other one is a change. */
export const isLanguageChange = (row: Pick<LanguageRow, "current">): boolean => !row.current;
