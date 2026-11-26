import type { ScopeOption } from "@academorix/tenancy";

/*
 * The scope sheet's options, as data (F16). Options arrive in the session's order and are grouped by
 * consecutive level word (the tenant's own rename); "All ..." (id null) has no level word, so it forms
 * its own untitled group. The current one is the option whose id equals the active scope's id, or the
 * "All" option when there is no active scope. Row labels carry the parent context and the selected state in
 * words, never colour alone.
 */

export type ScopeRowOption = Pick<ScopeOption, "id" | "label" | "context" | "levelLabel">;

export interface ScopeGroup<O extends ScopeRowOption = ScopeRowOption> {
  title: string | null;
  items: O[];
}

export function groupScopeOptions<O extends ScopeRowOption>(
  options: readonly O[],
): ScopeGroup<O>[] {
  const groups: ScopeGroup<O>[] = [];
  for (const o of options) {
    const g = groups.at(-1);
    if (g && g.title === o.levelLabel) g.items.push(o);
    else groups.push({ title: o.levelLabel, items: [o] });
  }
  return groups;
}

export function isScopeSelected(
  option: Pick<ScopeRowOption, "id">,
  activeId: string | null,
): boolean {
  return option.id === activeId;
}

/** The spoken label: name, then the context, then the selected word (passed in, from the catalogue). */
export function scopeRowLabel(
  option: Pick<ScopeRowOption, "label" | "context">,
  selected: boolean,
  selectedWord: string,
): string {
  return `${option.label}${option.context ? `, ${option.context}` : ""}${selected ? `, ${selectedWord}` : ""}`;
}
