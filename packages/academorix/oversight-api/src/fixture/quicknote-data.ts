import type { OfficialKey } from "./base";
import type { FixtureState } from "./runtime";

/*
 * The inspector's quick notes as the demo keeps them (`FixtureState.quickNotes`, by visit id).
 * Kept apart from ./quicknote.ts so other fixture files can read them without a cycle.
 */

/** A note as the demo keeps it. */
export interface StoredQuickNote {
  id: string;
  inspectionId: string;
  by: OfficialKey;
  text: string;
  photo?: string;
  photoFileId?: string;
  date: string;
  savedAt: string;
  /** Order of saving across the demo, so the newest note is first. */
  seq: number;
}

export const notesOf = (state: FixtureState, by: OfficialKey) =>
  Object.values(state.quickNotes ?? {})
    .flat()
    .filter((n) => n.by === by);
