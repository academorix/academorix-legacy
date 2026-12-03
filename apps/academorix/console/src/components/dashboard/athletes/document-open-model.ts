import {
  checkDocumentOpen,
  DOCUMENT_OPEN_NOTE_MAX,
  DOCUMENT_OPEN_REASONS,
  isDocumentOpenReason,
  type DocumentOpenReason,
} from "@academorix/domain";

/*
 * Opening a child's document, reason first (ACA-3225, board DocumentCheck section 2). The pure
 * part of the console's reason step: the three choices in the board's order, their words, what
 * the dialog still needs before it may ask the server, and what it sends. The server checks the
 * same rule again (`checkDocumentOpen`) and builds the family's line itself; the console only
 * presents.
 */

/** The words of each choice, under the documents namespace (`console.documents.open.reason.*`). */
export const OPEN_REASON_KEYS = {
  checking_upload: "console.documents.open.reason.checkingUpload",
  family_asked: "console.documents.open.reason.familyAsked",
  other: "console.documents.open.reason.other",
} as const satisfies Record<DocumentOpenReason, string>;

/** The choices, in the order the dialog shows them. */
export const OPEN_REASON_CHOICES: readonly DocumentOpenReason[] = DOCUMENT_OPEN_REASONS;

/** The note's limit, as the server caps it. */
export const OPEN_NOTE_MAX = DOCUMENT_OPEN_NOTE_MAX;

/** What the dialog still needs: a choice, then (for Other) a few words; null when it may open. */
export function openStepMissing(reason: string | null, note: string): "reason" | "note" | null {
  if (!reason || !isDocumentOpenReason(reason)) return "reason";
  return checkDocumentOpen(reason, note) ? "note" : null;
}

/** The request the dialog sends: the note only with Other, trimmed. */
export function openRequest(
  reason: DocumentOpenReason,
  note: string,
): { reason: DocumentOpenReason; note?: string } {
  const words = note.trim();
  return reason === "other" && words ? { reason, note: words } : { reason };
}

/** A first name for "It goes in Sara's access log": the first word of the athlete's name. */
export function firstNameOf(athleteName: string): string {
  return athleteName.trim().split(/\s+/)[0] ?? athleteName;
}
