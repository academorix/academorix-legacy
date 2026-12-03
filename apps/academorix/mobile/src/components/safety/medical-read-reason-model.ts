import { stableErrorCode } from "@academorix/api";
import {
  MEDICAL_READ_REASONS,
  isMedicalReadReason,
  type MedicalClearance,
  type InjuryStatus,
  type MedicalReadReason,
} from "@academorix/domain";

import type { MobileMessageKey } from "@/src/types/message.type";

/*
 * The reason to open a medical profile (ACA-3500, board MobileSafetyMedical frames 8, 10 and 11).
 * The server decides who must give one: with `care.medicalReadReason` on, a medical staff read of
 * someone else's child answers `medical_read_reason_required`, and only then does the phone ask. The
 * list of reasons and the words logged for each are the server's (`@academorix/domain` read-reason);
 * the phone words each code in the reader's language.
 */

/** The server's refusal that asks for a reason (`services/care/medical` `pickedReadReason`). */
export const READ_REASON_REQUIRED = "medical_read_reason_required";

/** The phone's word for each reason. */
export const READ_REASON_WORD: Readonly<Record<MedicalReadReason, MobileMessageKey>> = {
  pre_session_check: "mobile.medicalAccess.reasons.preSessionCheck",
  injury_follow_up: "mobile.medicalAccess.reasons.injuryFollowUp",
  clearance_review: "mobile.medicalAccess.reasons.clearanceReview",
  emergency: "mobile.medicalAccess.reasons.emergency",
  family_request: "mobile.medicalAccess.reasons.familyRequest",
};

/** Whether a failed profile read is the server asking for a reason. */
export function needsReadReason(error: unknown): boolean {
  return stableErrorCode(error) === READ_REASON_REQUIRED;
}

/** A picked value as a listed reason, or undefined (anything else is dropped, never sent). */
export function readReasonParam(value: unknown): MedicalReadReason | undefined {
  return isMedicalReadReason(value) ? value : undefined;
}

/**
 * How long a reason handed over in the app waits for the next screen to take it. Navigation
 * opens that screen at once; a stale hand-over is never used.
 */
export const READ_REASON_HANDOFF_MS = 60_000;

let handoff: { athleteId: string; reason: MedicalReadReason; at: number } | null = null;

/**
 * The reader picked a reason on this screen and opens another one for the same child (the profile's
 * "Record clearance"): the reason travels IN THE APP, never in the URL (rule-4 review nit). A deep
 * link carrying `?reason=` therefore never pre-fills or logs a reason the reader did not pick here.
 *
 * @param athleteId - the child the next screen opens.
 * @param reason - the reason the server logged for this read.
 * @param now - the moment of hand-over (tests pass it).
 */
export function handOverReadReason(
  athleteId: string,
  reason: MedicalReadReason,
  now: number = Date.now(),
): void {
  handoff = { athleteId, reason, at: now };
}

/**
 * The reason handed over for this child, taken once: undefined when nothing was handed over in the
 * app, when it was for another child, or when it is older than `READ_REASON_HANDOFF_MS`.
 *
 * @param athleteId - the child this screen opens.
 * @param now - the moment the screen opens (tests pass it).
 */
export function takeReadReason(
  athleteId: string,
  now: number = Date.now(),
): MedicalReadReason | undefined {
  const h = handoff;
  handoff = null;
  if (!h || h.athleteId !== athleteId || now - h.at > READ_REASON_HANDOFF_MS) return undefined;
  return h.reason;
}

/** The picker's options, in the server's order, each in the reader's language. */
export function readReasonOptions(
  t: (key: MobileMessageKey) => string,
): { value: MedicalReadReason; label: string }[] {
  return MEDICAL_READ_REASONS.map((r) => ({ value: r, label: t(READ_REASON_WORD[r]) }));
}

/** The medical team list's status filter (frame 8): every row, the injured, or expired clearances. */
export type TeamStatusFilter = "any" | "injured" | "expired";

/** The filter's chips, in order. */
export const TEAM_STATUS_FILTERS: readonly { value: TeamStatusFilter; label: MobileMessageKey }[] =
  [
    { value: "any", label: "mobile.medicalAccess.team.any" },
    { value: "injured", label: "mobile.medicalAccess.team.injured" },
    { value: "expired", label: "mobile.medicalAccess.team.expired" },
  ];

/**
 * Whether a row shows under a filter. It reads the server's own words (status, clearance); the
 * phone decides nothing about the child.
 */
export function matchesTeamFilter(
  row: { status: { status: InjuryStatus }; clearance: MedicalClearance },
  filter: TeamStatusFilter,
): boolean {
  if (filter === "injured") return row.status.status === "injured";
  if (filter === "expired") return row.clearance === "expired";
  return true;
}
