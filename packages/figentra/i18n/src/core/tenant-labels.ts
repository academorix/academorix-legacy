import type { Catalog } from "./translator";

/**
 * Tenant label overrides. A tenant may rename a scope level ("Branch" → "Campus", "Team" →
 * "Squad"). The level words live in the catalog as `<prefix>.<level>.one` / `.other`, so every
 * translated sentence that names a level takes the word as an argument and picks up the rename.
 *
 * Structurally typed against a resolved scope level (`ScopeLevel`) — pass `levels.all`.
 */
export interface LabelledLevel {
  key: string;
  label: string;
  pluralLabel: string;
  /** The definition's label before the tenant's override. */
  defaultLabel: string;
  defaultPluralLabel: string;
  /** Per-UI-language renames, when the tenant gave them ({ ar: { label: "حرم" } }). */
  localized?: Readonly<Record<string, { label?: string; pluralLabel?: string }>>;
}

export function scopeLabelKey(level: string, plural = false, prefix = "scope"): string {
  return `${prefix}.${level}.${plural ? "other" : "one"}`;
}

/**
 * The catalog overrides one tenant's levels produce for `language`. A rename typed in one
 * language applies to every UI language unless a localised rename exists — a tenant that calls
 * its teams "Squads" sees "Squads" in the Arabic UI too until someone gives the Arabic word.
 */
export function tenantLabelOverrides(
  levels: readonly LabelledLevel[],
  language: string,
  opts?: { prefix?: string },
): Catalog {
  const out: Record<string, string> = {};
  for (const l of levels) {
    const loc = l.localized?.[language];
    const one = loc?.label?.trim() || (l.label !== l.defaultLabel ? l.label : undefined);
    const other =
      loc?.pluralLabel?.trim() ||
      loc?.label?.trim() ||
      (l.pluralLabel !== l.defaultPluralLabel ? l.pluralLabel : undefined);
    if (one) out[scopeLabelKey(l.key, false, opts?.prefix)] = one;
    if (other) out[scopeLabelKey(l.key, true, opts?.prefix)] = other;
  }
  return out;
}
