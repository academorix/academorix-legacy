import { matchesQuery, type PickerOption } from "../dashboard/pickers/types.ts";

export interface LanguageRow extends PickerOption {
  beta: boolean;
  pseudo: boolean;
}

/** The picker rows, in the catalogue's order. Searching matches script, English name and code. */
export function languageRows(
  languages: readonly {
    code: string;
    label: string;
    nativeLabel: string;
    beta?: boolean;
    pseudo?: unknown;
  }[],
): LanguageRow[] {
  return languages.map((l) => ({
    id: l.code,
    label: l.nativeLabel,
    description: l.label,
    textValue: `${l.code} ${l.label} ${l.nativeLabel}`,
    beta: Boolean(l.beta),
    pseudo: Boolean(l.pseudo),
  }));
}

export function filterLanguages(rows: readonly LanguageRow[], query: string): LanguageRow[] {
  return rows.filter((r) => matchesQuery(r, query));
}

/** Up to this many languages the control is a menu; above it, a searchable dialog. */
export const LANGUAGE_MENU_MAX = 7;
