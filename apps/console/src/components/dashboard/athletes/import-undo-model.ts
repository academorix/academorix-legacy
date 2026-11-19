/*
 * Undo an athletes import (ACA-688): which batch the "Undo this import" action means, and what an
 * undo answered, from the server's own answers. Pure: import-undo-model.test.ts.
 */

export interface ImportBatchLike {
  id: string;
  createdAt: string;
  athleteCount: number;
  stillActive: number;
  undoneAt: string | null;
}

/**
 * The batch "Undo this import" acts on: the newest one not undone that still has active
 * athletes. A queued import's result carries no batch id, so the newest batch is the one just
 * made; one with nothing left to archive offers no undo.
 */
export function latestUndoable<T extends ImportBatchLike>(batches: readonly T[]): T | null {
  let best: T | null = null;
  for (const b of batches) {
    if (b.undoneAt !== null || b.stillActive <= 0) continue;
    if (!best || b.createdAt > best.createdAt) best = b;
  }
  return best;
}

/** How many batches the "Recent imports" list shows. */
export const RECENT_IMPORTS_SHOWN = 5;

/** The "Recent imports" list: the newest batches first, at most RECENT_IMPORTS_SHOWN. */
export function recentImports<T extends ImportBatchLike>(batches: readonly T[]): T[] {
  return [...batches]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, RECENT_IMPORTS_SHOWN);
}

/** Whether a batch in the "Recent imports" list may still be undone. */
export const canUndo = (b: ImportBatchLike): boolean => b.undoneAt === null && b.stillActive > 0;

export type UndoOutcome = "done" | "partly" | "nothing";

/** How an undo went, from the server's counts: all archived, some failed, or nothing to do. */
export function undoOutcome(r: {
  archived: number;
  skipped: number;
  failed: readonly unknown[];
}): UndoOutcome {
  if (r.failed.length > 0) return "partly";
  return r.archived > 0 ? "done" : "nothing";
}
