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
 *   at the academy   "Set for this academy · each <level> can have its own"  (a key a node may hold,
 *                    when the academy has a level below it: `childLevelOf`)
 *   at a node        "From <source>"  + "Set own value"                       (inherited)
 *                    "Own value for <node>" + "Use the academy's" / "Use the value from <parent>"
 *                    (stored at the node; the action names what it goes back to: `parentOf`)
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
  opts: {
    /** A value is being drafted at the node (Set own value pressed, nothing saved yet). */
    drafting?: boolean;
    /** The academy has a level below the edited scope (`childLevelOf` found one). */
    hasLowerLevel: boolean;
  },
): Inheritance | null {
  const nodeKey = meta.scopes.some((s) => s === "node");
  if (!nodeKey || meta.sensitivity === "secret" || meta.customPage) return null;
  if (kind === "tenant")
    return opts.hasLowerLevel ? { id: "academyMayDiffer", action: null } : null;
  if (kind !== "node") return null;
  // A locked or read-only value: say where it comes from, offer nothing (the chips give the reason).
  const changeable = entry.editable && entry.locked === null;
  // As the Override switch reads it (`overrideMode`): a value is stored at this branch.
  if (entry.overridden || opts.drafting)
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

type ScopePart = Pick<SettingsScopeOption, "kind" | "selector" | "name" | "type" | "path">;

const within = (path: string, above: string) => path === above || path.startsWith(`${above}.`);

/**
 * The academy's level right below the edited scope (a node type such as "branch"), from the nodes
 * the settings service offers; null when there is none, so the field never promises a level the
 * academy does not have. The academy's word for it comes from `useScopeLabel`.
 */
export function childLevelOf(
  selector: SettingsScopeSelector,
  scopes: readonly ScopePart[],
): string | null {
  const me = selector === "tenant" ? null : scopes.find((s) => s.selector === selector);
  if (selector !== "tenant" && !me?.path) return null;
  let best: ScopePart | null = null;
  for (const s of scopes) {
    if (s.kind !== "node" || !s.path || !s.type) continue;
    if (me?.path && (s.path === me.path || !within(s.path, me.path))) continue;
    if (!best?.path || s.path.split(".").length < best.path.split(".").length) best = s;
  }
  return best?.type ?? null;
}

/** What a node's own value goes back to when it is dropped. */
export type ParentOf = { kind: "academy" } | { kind: "node"; name: string };

/**
 * The nearest scope above a node among the offered ones: the node it inherits from when its own
 * value goes (a team's branch), else the academy. Null when that is not known (the node is not
 * offered, or nothing above it is): the action then says "the inherited value", never a guess.
 */
export function parentOf(
  selector: SettingsScopeSelector,
  scopes: readonly ScopePart[],
): ParentOf | null {
  const me = scopes.find((s) => s.kind === "node" && s.selector === selector);
  if (!me?.path) return null;
  let best: ScopePart | null = null;
  for (const s of scopes) {
    if (s.kind !== "node" || !s.path || s.path === me.path || !within(me.path, s.path)) continue;
    if (!best?.path || s.path.length > best.path.length) best = s;
  }
  if (best) return best.name ? { kind: "node", name: best.name } : null;
  return scopes.some((s) => s.kind === "tenant") ? { kind: "academy" } : null;
}

/** The row-state chips a field drops when its inheritance line already says the same. */
export const SAID_BY_LINE: Readonly<Record<InheritanceId, readonly string[]>> = {
  academyMayDiffer: ["setByAcademy"],
  inherited: ["setByAcademy", "setBySource"],
  own: ["different"],
};
