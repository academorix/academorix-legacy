/** One choice in a `Picker`. `id` is the stored value; `label` is what the person sees and types against. */
export interface PickerOption {
  id: string;
  label: string;
  /** Extra words the search matches on. */
  textValue?: string;
  /** Shown greyed and not selectable (a model that is not available yet). */
  disabled?: boolean;
  /** One line under the label, with an icon (the reason an entry is greyed). Part of the search. */
  note?: string;
}

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Case- and diacritic-insensitive "contains" over the label and extra words (Arabic, Russian too). */
export function matchesQuery(o: PickerOption, q: string): boolean {
  const needle = normalize(q.trim());
  if (!needle) return true;
  return normalize(`${o.label} ${o.textValue ?? ""} ${o.note ?? ""}`).includes(needle);
}
