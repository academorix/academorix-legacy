import type { OfficialKey } from "./base";
import type { FixtureState } from "./runtime";

/*
 * The inspector's quick notes as the demo keeps them (`FixtureState.quickNotes`, by visit id),
 * and what the device does with them: a note typed offline waits on it, and goes when the device
 * is online again. Kept apart from ./quicknote.ts so ./field.ts can count them without a cycle.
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
  pending?: true;
}

export const notesOf = (state: FixtureState, by: OfficialKey) =>
  Object.values(state.quickNotes ?? {})
    .flat()
    .filter((n) => n.by === by);

/** Notes kept on the inspector's device and not sent yet. */
export const pendingNotes = (state: FixtureState, by: OfficialKey) =>
  notesOf(state, by).filter((n) => n.pending).length;

/** The device is online again: every kept note goes. Answers how many went. */
export function sendNotes(state: FixtureState, by: OfficialKey): number {
  let sent = 0;
  for (const n of notesOf(state, by))
    if (n.pending) {
      delete n.pending;
      sent += 1;
    }
  return sent;
}
