import { stableErrorCode } from "@academorix/api";
import { MEDICAL_READ_REASONS, type MedicalReadReason } from "@academorix/domain";

import type { ConsoleMessageKey } from "@/components/i18n/message-key";

/*
 * The reason to open a child's medical card in the console (ACA-3500 / ACA-3960). The server
 * decides who must give one: with `care.medicalReadReason` on (or its store unreadable), a medical
 * staff read of someone else's child answers `medical_read_reason_required`, and only then does
 * the console ask. The list of reasons and the words logged for each are the server's
 * (`@academorix/domain` read-reason); the console words each code in the reader's language.
 */

/** The server's refusal that asks for a reason (`services/care/medical` `pickedReadReason`). */
export const READ_REASON_REQUIRED = "medical_read_reason_required";

/** The console's word for each reason (the phone's reviewed words). */
export const READ_REASON_WORD: Readonly<Record<MedicalReadReason, ConsoleMessageKey>> = {
  pre_session_check: "console.medicalReason.reasons.preSessionCheck",
  injury_follow_up: "console.medicalReason.reasons.injuryFollowUp",
  clearance_review: "console.medicalReason.reasons.clearanceReview",
  emergency: "console.medicalReason.reasons.emergency",
  family_request: "console.medicalReason.reasons.familyRequest",
};

/** Whether a failed card read is the server asking for a reason. */
export function needsReadReason(error: unknown): boolean {
  return stableErrorCode(error) === READ_REASON_REQUIRED;
}

/** The picker's options, in the server's order. */
export const READ_REASON_OPTIONS: readonly MedicalReadReason[] = MEDICAL_READ_REASONS;
