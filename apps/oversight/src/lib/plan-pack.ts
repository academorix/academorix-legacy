import type { LocalizedText } from "@academorix/oversight-api";

/*
 * The supervisor's changes to a visit's pack, as the plan sheet keeps them before the press: a module added or
 * taken out, each with a reason that is required. Pure: the person-in-text check and the limits are passed in
 * (`holdsAPerson` and `MODULE_REASON` come from the package), so the node test runs this file as it is.
 *
 * The diff is read from two proposals the server made, one without the changes and one with them (the preview
 * asks the same call with `addModules` / `removeModules`), so the words never rest on a guess of the app.
 */

export interface PendingChange {
  kind: "add" | "remove";
  moduleKey: string;
  /** The reason, trimmed: 10 to 500 characters, no person. */
  reason: string;
}

export type ReasonProblem = "empty" | "short" | "long" | "person";

/** Why a reason cannot be kept yet, or `null`. The server checks again and has the last word. */
export function reasonProblemOf(
  reason: string,
  rules: { min: number; max: number; holdsAPerson: (text: string) => boolean },
): ReasonProblem | null {
  const text = reason.trim();
  if (!text) return "empty";
  if (text.length < rules.min) return "short";
  if (text.length > rules.max) return "long";
  if (rules.holdsAPerson(text)) return "person";
  return null;
}

/**
 * A change asked for, against the list so far. Adding a module that this sheet took out, or taking out one it
 * added, undoes that change instead of recording its opposite (the pack is the same as the proposal again).
 */
export function applyChange(
  list: readonly PendingChange[],
  change: PendingChange,
): PendingChange[] {
  const opposite = list.find((c) => c.moduleKey === change.moduleKey && c.kind !== change.kind);
  if (opposite) return list.filter((c) => c !== opposite);
  return [...list.filter((c) => c.moduleKey !== change.moduleKey), change];
}

export const undoChange = (list: readonly PendingChange[], moduleKey: string): PendingChange[] =>
  list.filter((c) => c.moduleKey !== moduleKey);

/** What `planInspection` takes (`modules`), or nothing when there is no change. */
export function modulesInput(list: readonly PendingChange[]):
  | {
      add?: readonly { moduleKey: string; reason: string }[];
      remove?: readonly { moduleKey: string; reason: string }[];
    }
  | undefined {
  if (list.length === 0) return undefined;
  const pick = (kind: PendingChange["kind"]) =>
    list.filter((c) => c.kind === kind).map((c) => ({ moduleKey: c.moduleKey, reason: c.reason }));
  const add = pick("add");
  const remove = pick("remove");
  return { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) };
}

/** The keys a preview asks for (no reason is needed to preview). */
export const previewKeys = (list: readonly PendingChange[]) => ({
  addModules: list.filter((c) => c.kind === "add").map((c) => c.moduleKey),
  removeModules: list.filter((c) => c.kind === "remove").map((c) => c.moduleKey),
});

/** The part of a proposal a diff reads. */
export interface ProposalLike {
  modules: readonly { key: string; title: LocalizedText; items: number }[];
  items: { readonly length: number };
  onFile: number;
  onSite: number;
  estMinutes: number;
}

export interface PackDiff {
  added: readonly { key: string; title: LocalizedText; items: number }[];
  removed: readonly { key: string; title: LocalizedText; items: number }[];
  items: { from: number; to: number };
  onSite: { from: number; to: number };
  minutes: { from: number; to: number };
  changed: boolean;
}

/** What the changes do to the pack, from the proposal without them and the one with them. */
export function packDiff(base: ProposalLike, next: ProposalLike): PackDiff {
  const had = new Set(base.modules.map((m) => m.key));
  const has = new Set(next.modules.map((m) => m.key));
  const added = next.modules.filter((m) => !had.has(m.key));
  const removed = base.modules.filter((m) => !has.has(m.key));
  return {
    added,
    removed,
    items: { from: base.items.length, to: next.items.length },
    onSite: { from: base.onSite, to: next.onSite },
    minutes: { from: base.estMinutes, to: next.estMinutes },
    changed: added.length > 0 || removed.length > 0,
  };
}

/** Modules a supervisor may still add: the server's list without those this sheet already added. */
export const addableAfter = <T extends { key: string }>(
  addable: readonly T[],
  list: readonly PendingChange[],
): T[] => addable.filter((m) => !list.some((c) => c.kind === "add" && c.moduleKey === m.key));
