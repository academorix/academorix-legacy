/**
 * Security finding F-11 (ACA-2214): the reason written into the family's access log for a medical
 * read is never the client's text as-is. The log always leads with the server's own basis (on duty,
 * medical staff, the access rule's reason); whatever the client sent is cleaned (control and
 * formatting characters dropped, whitespace collapsed), capped and shown in quotes after a fixed
 * label, so a family never reads a staff member's free text as the official reason.
 */

/** Longest client note kept, in characters (code points). */
export const READ_NOTE_MAX = 80;

/** The client's note cleaned and capped, or undefined when nothing is left. */
export function cleanReadNote(note: string | undefined): string | undefined {
  if (!note) return undefined;
  const flat = note
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/["“”]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return undefined;
  const chars = [...flat];
  return chars.length > READ_NOTE_MAX ? `${chars.slice(0, READ_NOTE_MAX - 1).join("")}…` : flat;
}

/** The reason recorded for a read: the server's basis first, the client's note marked as such. */
export function readReason(basis: string, note: string | undefined): string {
  const clean = cleanReadNote(note);
  return clean ? `${basis} · note from the reader: "${clean}"` : basis;
}
