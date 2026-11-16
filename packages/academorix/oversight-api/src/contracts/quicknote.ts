import type { AcademyRef, ClockTime, Idempotent, InspectionKind, IsoDate } from "./common";
import type { FieldDevice } from "./field";

/*
 * INSPECTIONS domain, the inspector's quick note (design canvas, board CcInspectorPhone): a few
 * words and, if wanted, one photo of a place, put on the record of a visit without opening its
 * checklist.
 *
 * - A note belongs to one of the caller's own visits (today's, or one of the next): another
 *   visit, or one outside reach, is `not_found`. Only an inspector (`can.conductInspections`) has
 *   notes; anyone else is `permission_denied`.
 * - The words are the inspector's. The app says beside the field never to write a child's name;
 *   no field here can hold one. The photo is the file name of a place, checked like every photo
 *   of a visit: one a person may be in is refused (`invalid_argument`, field `photo`).
 * - While the device is offline a note is kept on it (`pending`) and counts as waiting in the
 *   outbox; back online it goes with the rest.
 */

/** A visit the inspector can leave a note on: today's, and the next ones. */
export interface QuickNoteTarget {
  inspectionId: string;
  academy: AcademyRef;
  kind: InspectionKind;
  date: IsoDate;
  time: ClockTime;
  today: boolean;
  /** The visit is on site now: the picker starts here. */
  onSite: boolean;
}

export interface QuickNote {
  id: string;
  inspectionId: string;
  academy: AcademyRef;
  /** What the inspector wrote. Never a child's name. */
  text: string;
  /** The file name of a photo of a place. Never a picture of a person. */
  photo?: string;
  /** The uploaded photo (open it with `createDownload`). */
  photoFileId?: string;
  date: IsoDate;
  savedAt: ClockTime;
  /** Kept on the device, not sent yet. */
  pending: boolean;
}

export interface QuickNotes {
  /** The visits a note can go on, today's first. */
  targets: readonly QuickNoteTarget[];
  /** The caller's notes, newest first. */
  notes: readonly QuickNote[];
  device: FieldDevice;
}

export interface SaveQuickNoteInput extends Idempotent {
  inspectionId: string;
  /** 1 to 500 characters. */
  text: string;
  photo?: string;
  /**
   * The uploaded photo (purpose `quick_note_photo`, `clean`): the note keeps the file, and its
   * name becomes `photo`. A photo the server's check refuses is `invalid_argument` at
   * `photoFileId` with reason `photo_refused`. Sent instead of `photo`; both is `invalid_argument`.
   */
  photoFileId?: string;
}

export interface QuickNoteApi {
  /** The visits a note can go on and the caller's notes. Needs `can.conductInspections`. */
  getQuickNotes(): Promise<QuickNotes>;
  /** Puts a note on a visit's record. */
  saveQuickNote(input: SaveQuickNoteInput): Promise<QuickNote>;
}
