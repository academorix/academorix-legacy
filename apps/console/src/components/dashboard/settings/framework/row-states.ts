import type { EffectiveSettingEntry, SettingFormMeta } from "@academorix/api";

/*
 * R1-25 (finding N18): the nine phrases for "where a value comes from" become four, plus the
 * three states that are not about origin (read only, plan, different here). A pure model so
 * scripts can test it: it returns what a row shows (an id, an icon name and an i18n key); the
 * row draws the chip, always with an icon and a word (colour is never the only signal).
 *
 *   Set by your academy       the value comes from the academy (a branch or a person inherits it)
 *   Set by Academorix         it comes from the platform, or only Academorix may change it
 *   Applies to all N branches the academy locked it for the levels below
 *   Different here            a value is stored at this level
 *   Read only / Needs a plan  the caller may not change it, and why
 */

type Kind = "platform" | "tenant" | "node" | "user";

export type RowStateId =
  | "setByAcademy"
  | "setByAcademorix"
  | "setBySource"
  | "appliesAll"
  | "different"
  | "readOnly"
  | "plan";

export type RowStateIcon = "lock" | "pencil" | "eye" | "star" | "circleCheck";

export interface RowState {
  id: RowStateId;
  /** Catalogue key under `console.settings.r125.state.`. */
  key: string;
  icon: RowStateIcon;
  tone: "default" | "accent" | "warning";
  values?: Record<string, string | number>;
}

export interface RowStateInput {
  entry: Pick<
    EffectiveSettingEntry,
    | "source"
    | "overridden"
    | "locked"
    | "clamped"
    | "enforced"
    | "editable"
    | "planBlocked"
    | "planGate"
  >;
  meta: Pick<SettingFormMeta, "operatorOnly">;
  kind: Kind;
  /** How many branches sit below the selected level (the "N" of "Applies to all N branches"). */
  branchCount: number;
  /** The words for a source that is neither the academy nor the platform (a branch name). */
  sourceName: string;
}

const key = (id: string) => `console.settings.r125.state.${id}`;

/** The level a value was set at, as the people reading the row say it. */
function origin(source: string): "setByAcademy" | "setByAcademorix" | "setBySource" | null {
  if (source === "tenant") return "setByAcademy";
  if (source === "platform") return "setByAcademorix";
  if (source === "node" || source === "user") return "setBySource";
  return null;
}

/**
 * The chips of one row, in reading order. At most one of "different here" and an origin (a stored
 * value here is not inherited); a lock, an operator-only key or a clamp shows the lock icon.
 */
export function rowStates(input: RowStateInput): RowState[] {
  const { entry, meta, kind, branchCount, sourceName } = input;
  const out: RowState[] = [];
  const stored = entry.overridden && !entry.clamped && entry.source === kind;
  const locked = entry.locked !== null || entry.clamped;
  const from = origin(entry.source);

  if (stored) {
    out.push({ id: "different", key: key("different"), icon: "pencil", tone: "accent" });
  } else if (from) {
    out.push({
      id: from,
      key: key(from),
      icon: locked ? "lock" : "circleCheck",
      tone: locked ? "warning" : "default",
      ...(from === "setBySource" ? { values: { source: sourceName } } : {}),
    });
  }
  // An operator-only key nobody at the academy can change reads "Set by Academorix", locked.
  if (meta.operatorOnly && !entry.editable && !out.some((s) => s.id === "setByAcademorix")) {
    out.push({ id: "setByAcademorix", key: key("setByAcademorix"), icon: "lock", tone: "warning" });
  }
  if (entry.enforced) {
    out.push({
      id: "appliesAll",
      key: key(branchCount > 0 ? "appliesAll" : "appliesEvery"),
      icon: "lock",
      tone: "default",
      ...(branchCount > 0 ? { values: { count: branchCount } } : {}),
    });
  }
  if (entry.planBlocked && entry.planGate) {
    out.push({
      id: "plan",
      key: key("plan"),
      icon: "star",
      tone: "warning",
      values: { plan: entry.planGate },
    });
  } else if (!entry.editable && !locked && !meta.operatorOnly) {
    out.push({ id: "readOnly", key: key("readOnly"), icon: "eye", tone: "default" });
  }
  return out;
}

/** The levels a screen may name (finding N13): never scope, node, structure or "Me". */
export const LEVEL_WORDS = {
  platform: "console.settings.r125.level.platform",
  tenant: "console.settings.r125.level.academy",
  node: "console.settings.r125.level.branch",
  user: "console.settings.r125.level.you",
  device: "console.settings.r125.level.device",
} as const;
