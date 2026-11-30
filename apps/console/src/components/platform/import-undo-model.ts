/*
 * Undo for an import (ACA-688, MS-1e): which import "Undo" means, what the confirmation says and how an undo went, all read from
 * the server's own answers (it decides who may and what goes; nothing here recomputes it). Pure: import-undo-model.test.ts.
 */

/** An athletes import as the server lists it (ids and counts only). */
export interface AthleteImportLike {
  id: string;
  createdAt: string;
  count: number;
  stillActive: number;
  undoneAt: string | null;
}

/** How many imports the "Recent imports" list shows. */
export const RECENT_IMPORTS_SHOWN = 5;

/** Whether an import in the list may still be offered an undo: not undone, with athletes left to archive. */
export const canOfferUndo = (b: AthleteImportLike): boolean =>
  b.undoneAt === null && b.stillActive > 0;

/** The "Recent imports" list: newest first, at most RECENT_IMPORTS_SHOWN; the server's list is left as it was. */
export function recentImports<T extends AthleteImportLike>(batches: readonly T[]): T[] {
  return [...batches]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, RECENT_IMPORTS_SHOWN);
}

/** What the row says next to an import that is not offered an undo. */
export type RowState = "undoable" | "undone" | "noneActive";

export const rowState = (b: AthleteImportLike): RowState =>
  b.undoneAt !== null ? "undone" : b.stillActive > 0 ? "undoable" : "noneActive";

/** One line of the confirmation's body: which sentence and its count. Lines with nothing to say are left out. */
export interface BodyLine<K extends string = string> {
  key: K;
  count: number;
}

export type AthleteLine = "willArchive" | "placementsEnding" | "inUse" | "alreadyArchived";
export type HistoryLine = "willRemove" | "willKeep";

/** The athlete undo's confirmation: what is archived, what stays, which team places end. */
export function athleteConfirmLines(p: {
  willArchive: number;
  inUse: number;
  alreadyArchived: number;
  placementsEnding: number;
}): BodyLine<AthleteLine>[] {
  const lines: BodyLine<AthleteLine>[] = [{ key: "willArchive", count: p.willArchive }];
  if (p.placementsEnding > 0) lines.push({ key: "placementsEnding", count: p.placementsEnding });
  if (p.inUse > 0) lines.push({ key: "inUse", count: p.inUse });
  if (p.alreadyArchived > 0) lines.push({ key: "alreadyArchived", count: p.alreadyArchived });
  return lines;
}

/** A history undo's confirmation: what is removed and what stays. */
export function historyConfirmLines(p: {
  willRemove: number;
  willKeep: number;
}): BodyLine<HistoryLine>[] {
  const lines: BodyLine<HistoryLine>[] = [{ key: "willRemove", count: p.willRemove }];
  if (p.willKeep > 0) lines.push({ key: "willKeep", count: p.willKeep });
  return lines;
}

/** Whether a confirmation has anything to confirm: an undo that would change nothing is told, not confirmed. */
export const changesSomething = (lines: readonly BodyLine[]): boolean => (lines[0]?.count ?? 0) > 0;

export type UndoOutcome = "done" | "partly" | "nothing";

/** How an athlete undo went: all archived, some stayed (refused or worked on since), or nothing to do. */
export function athleteOutcome(r: { archived: number; kept: number; inUse: number }): UndoOutcome {
  if (r.archived === 0) return "nothing";
  return r.kept > 0 || r.inUse > 0 ? "partly" : "done";
}

/** How a history undo went: all removed, some stayed, or nothing to do. */
export function historyOutcome(r: { removed: number; kept: number }): UndoOutcome {
  if (r.removed === 0) return "nothing";
  return r.kept > 0 ? "partly" : "done";
}
