/*
 * The pure part of DecisionDialog: whether a decision's note blocks it, and the note that
 * is sent (trimmed). Kept apart so the rule is tested without a browser.
 */

/** True when a required note is empty or only spaces. */
export function noteMissing(required: boolean, text: string): boolean {
  return required && !text.trim();
}

/** The note as recorded on the audit trail. */
export function noteToSend(text: string): string {
  return text.trim();
}
