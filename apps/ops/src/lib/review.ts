/*
 * Review console form rules (row 17.5). The server re-checks all of them; this only keeps a
 * reviewer from sending a decision it will refuse.
 */

export const NOTES_MAX = 500;

export type DecisionProblem = "action" | "reason" | "notes";

export function decisionProblem(
  form: { action: string | null; reasonCode: string | null; notes: string },
  allowed: (action: string) => readonly string[],
): DecisionProblem | null {
  if (!form.action) return "action";
  if (!form.reasonCode || !allowed(form.action).includes(form.reasonCode)) return "reason";
  if (form.notes.trim().length > NOTES_MAX) return "notes";
  return null;
}

/** Review codes the person never sees (internal / anti-fraud): not in verification `REASONS`. */
const SUBJECT_HIDDEN = new Set([
  "documents_consistent",
  "appeal_upheld",
  "appeal_denied",
  "suspected_fraud",
  "needs_senior_review",
]);

export const hiddenFromSubject = (code: string): boolean => SUBJECT_HIDDEN.has(code);
