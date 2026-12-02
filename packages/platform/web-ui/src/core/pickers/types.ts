import type { ReactNode } from "react";

/*
 * The one option shape every console picker takes. `group` puts the option under a section
 * header ("Branches", "Teams"), `description` is the muted second line, `depth` indents a
 * tree (scopes). Ids are strings — the public prefixed id, a key, or "all".
 */
export interface PickerOption {
  id: string;
  label: string;
  description?: string;
  group?: string;
  /** Extra words the search matches on (defaults to label + description). */
  textValue?: string;
  depth?: number;
  isDisabled?: boolean;
}

/** Fields every picker shares (label, help, validation, form wiring). */
export interface PickerFieldProps {
  label: string;
  /** Keep the label for assistive tech only (toolbars, table filters). */
  hideLabel?: boolean;
  /** The muted line under the field; a node so a text in the approved English is marked (ACA-3020). */
  description?: ReactNode;
  placeholder?: string;
  errorMessage?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
  className?: string;
  name?: string;
  onBlur?: () => void;
}

/** The option id every "All …" filter uses. */
export const ALL = "all";

/** Group options in the order their group first appears. Ungrouped options come first. */
export function groupOptions(
  options: readonly PickerOption[],
): { title: string | null; items: PickerOption[] }[] {
  const groups: { title: string | null; items: PickerOption[] }[] = [];
  const byTitle = new Map<string | null, { title: string | null; items: PickerOption[] }>();
  for (const o of options) {
    const key = o.group ?? null;
    let group = byTitle.get(key);
    if (!group) {
      group = { title: key, items: [] };
      byTitle.set(key, group);
      groups.push(group);
    }
    group.items.push(o);
  }
  return groups;
}

/** Case- and accent-insensitive "contains" over label, description and textValue. */
export function matchesQuery(o: PickerOption, q: string): boolean {
  const needle = normalize(q.trim());
  if (!needle) return true;
  return normalize([o.label, o.description ?? "", o.textValue ?? ""].join(" ")).includes(needle);
}

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
