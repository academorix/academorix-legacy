/*
 * The reason to open a child's medical record in the console (ACA-3500 / ACA-3960 / ACA-3465). One
 * model for both places that ask: the session card's reason step (`session-medical-card.tsx`, a
 * child's card from a session's register) and the medical page's profile reason step
 * (`medical-view.tsx`, /health/medical). Pure and plain: no React, no fetch, no cache.
 *
 * The console used to send a fixed note ("Console medical page") with every profile read, so the
 * child's access log never said why a profile was opened. Now medical staff pick one of the server's
 * listed reasons (`@academorix/domain` read-reason); the console sends its code (`reasonKind`),
 * never free text, and the server logs its own words for it ("Medical staff · Pre-session check")
 * in the audit log and the family's Who viewed.
 *
 * Who must give a reason is the server's call (rule 5): with `care.medicalReadReason` on (or its
 * store unreadable), a medical staff read of someone else's child answers
 * `medical_read_reason_required`, and the console asks. The medical page also asks before the first
 * read when the roster's answer says this reader is medical staff (`clinical`), so the reason is
 * logged even while the flag is off. Everyone else reads without being asked; the server drops a
 * code it does not need. Both places word each code with the same keys (`medical.reason`
 * namespace, the phone's reviewed words), so a reason reads the same everywhere.
 */
import { stableErrorCode } from "@academorix/api";
import {
  MEDICAL_READ_REASONS,
  isMedicalReadReason,
  type Immunisation,
  type MedicalReadReason,
} from "@academorix/domain";

import type { ConsoleMessageKey } from "@/components/i18n/message-key";

import { daysBetween } from "./medical-model";

/** The server's refusal that asks for a reason (`services/care/medical` `pickedReadReason`). */
export const READ_REASON_REQUIRED = "medical_read_reason_required";

/** The console's word for each reason (the phone's reviewed words; the log keeps the server's). */
export const READ_REASON_WORD: Readonly<Record<MedicalReadReason, ConsoleMessageKey>> = {
  pre_session_check: "console.medicalReason.reasons.preSessionCheck",
  injury_follow_up: "console.medicalReason.reasons.injuryFollowUp",
  clearance_review: "console.medicalReason.reasons.clearanceReview",
  emergency: "console.medicalReason.reasons.emergency",
  family_request: "console.medicalReason.reasons.familyRequest",
};

/** Whether a failed read is the server asking for a reason. */
export function needsReadReason(error: unknown): boolean {
  return error != null && stableErrorCode(error) === READ_REASON_REQUIRED;
}

/** The picker's options, in the server's order. */
export const READ_REASON_OPTIONS: readonly MedicalReadReason[] = MEDICAL_READ_REASONS;

/** A picked value as a listed reason, or null (anything else is dropped, never sent). */
export function readReasonValue(value: unknown): MedicalReadReason | null {
  return isMedicalReadReason(value) ? value : null;
}

/** The picker's options, in the server's order, each in the reader's language. */
export function readReasonOptions(
  t: (key: ConsoleMessageKey) => string,
): { id: MedicalReadReason; label: string }[] {
  return READ_REASON_OPTIONS.map((r) => ({ id: r, label: t(READ_REASON_WORD[r]) }));
}

/** What the profile drawer does next: ask for a reason, or read (with the picked code, if any). */
export type ReadReasonStep =
  | { step: "ask" }
  | { step: "read"; reasonKind: MedicalReadReason | null };

/**
 * The profile drawer's next step. It asks before the first read when the roster says the reader is
 * medical staff (`askFirst`), and again when the server refused a read for a missing reason; once a
 * reason is picked it reads with it.
 *
 * @param facts.askFirst - the roster's `clinical` answer for this reader.
 * @param facts.refused - the server answered `medical_read_reason_required`.
 * @param facts.picked - the reason the reader picked, or null.
 */
export function readReasonStep(facts: {
  askFirst: boolean;
  refused: boolean;
  picked: MedicalReadReason | null;
}): ReadReasonStep {
  if (facts.picked) return { step: "read", reasonKind: facts.picked };
  if (facts.askFirst || facts.refused) return { step: "ask" };
  return { step: "read", reasonKind: null };
}

/** An immunisation's due state, in words on a chip: past its date, or due within `within` days. */
export type ImmunisationDue = "overdue" | "due_soon" | null;

/**
 * The due chip of an immunisation row (board MedicalProfile, Immunisations table). Dates are the
 * server's; nothing is due without a next date.
 *
 * @param i - the immunisation as the server sent it.
 * @param today - the academy's calendar day.
 * @param within - how many days ahead counts as due soon.
 */
export function immunisationDue(
  i: Pick<Immunisation, "dueOn">,
  today: string,
  within = 30,
): ImmunisationDue {
  if (!i.dueOn) return null;
  const d = daysBetween(today, i.dueOn);
  if (d < 0) return "overdue";
  return d <= within ? "due_soon" : null;
}
