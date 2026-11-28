import type {
  EffectiveSettingEntry,
  SettingFormMeta,
  SettingsScopeOption,
  SettingsScopeSelector,
} from "@academorix/api";

/*
 * Per-field branch overrides (ACA-2645, board SettingsMessages: "A branch can have its own list").
 * Kept free of runtime imports so a node test loads it directly. A pure model of what one field says
 * about where its value lives and the one action it offers; the field draws the words:
 *
 *   at the academy   "Set for this academy · a branch can have its own"   (a key a branch may hold)
 *   at a branch      "From <academy>"  + "Set own value"                    (inherited)
 *                    "Own value for <branch>" + "Use the academy's"         (stored at the branch)
 *
 * Whether the person may change it comes from the server (`editable`, `locked`), never from here: a
 * locked, read-only or secret key offers no action, and its chips say why.
 */

type ScopeKind = "platform" | "tenant" | "node" | "user";

export type InheritanceId = "academyMayDiffer" | "inherited" | "own";

export interface Inheritance {
  id: InheritanceId;
  /** The one action: give the branch its own value, or go back to the inherited one. */
  action: "setOwn" | "useInherited" | null;
}

type EntryPart = Pick<EffectiveSettingEntry, "overridden" | "locked" | "editable">;
type MetaPart = Pick<SettingFormMeta, "scopes" | "sensitivity" | "customPage">;

/** What one field says at one scope; null when it says nothing (the user or platform scope). */
export function inheritanceOf(
  entry: EntryPart,
  meta: MetaPart,
  kind: ScopeKind,
  /** A value is being drafted at the branch (Set own value pressed, nothing saved yet). */
  drafting = false,
): Inheritance | null {
  const nodeKey = meta.scopes.some((s) => s === "node");
  if (!nodeKey || meta.sensitivity === "secret" || meta.customPage) return null;
  if (kind === "tenant") return { id: "academyMayDiffer", action: null };
  if (kind !== "node") return null;
  // A locked or read-only value: say where it comes from, offer nothing (the chips give the reason).
  const changeable = entry.editable && entry.locked === null;
  // As the Override switch reads it (`overrideMode`): a value is stored at this branch.
  if (entry.overridden || drafting)
    return { id: "own", action: changeable ? "useInherited" : null };
  return { id: "inherited", action: changeable ? "setOwn" : null };
}

/** The name of the node a selector points at (`node:<id>`), for "Own value for <branch>". */
export function nodeNameOf(
  selector: SettingsScopeSelector,
  scopes: readonly Pick<SettingsScopeOption, "selector" | "name">[],
): string | null {
  return scopes.find((s) => s.selector === selector)?.name ?? null;
}

/** The row-state chips a field drops when its inheritance line already says the same. */
export const SAID_BY_LINE: Readonly<Record<InheritanceId, readonly string[]>> = {
  academyMayDiffer: ["setByAcademy"],
  inherited: ["setByAcademy", "setBySource"],
  own: ["different"],
};
