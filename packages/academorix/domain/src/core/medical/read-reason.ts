/**
 * Why a staff member opens a child's medical profile (ACA-3500, board MobileSafetyMedical frame 10).
 *
 * Medical staff hold the restricted `medical.profile.read`, so the server opens the whole profile for
 * them. With `care.medicalReadReason` on, the server also asks them to pick one of these reasons before
 * it answers (`medical_read_reason_required`); the reason it logs is its own words for the picked code,
 * after the basis ("Medical staff · Pre-session check"), never free text. The family sees that line in
 * Who viewed. A guardian, an adult athlete reading their own profile and the on-duty coach (whose basis
 * is the session) are never asked.
 */
import type { MedicalProfileDecision } from "./medical";

/** A reason a staff member may give for opening a medical profile. Written out (Encore reads it). */
export type MedicalReadReason =
  | "pre_session_check"
  | "injury_follow_up"
  | "clearance_review"
  | "emergency"
  | "family_request";

/** Every reason, in the order the phone lists them. */
export const MEDICAL_READ_REASONS = [
  "pre_session_check",
  "injury_follow_up",
  "clearance_review",
  "emergency",
  "family_request",
] as const satisfies readonly MedicalReadReason[];

/**
 * The words the server writes into the audit log and the family's access log for each reason. They
 * are the server's own (English, like the basis words); screens word the reason in the reader's
 * language from the code.
 */
export const MEDICAL_READ_REASON_LOG: Readonly<Record<MedicalReadReason, string>> = {
  pre_session_check: "Pre-session check",
  injury_follow_up: "Injury follow-up",
  clearance_review: "Clearance review",
  emergency: "Emergency",
  family_request: "The family asked",
};

/** Whether a value is one of the listed reasons (a query string from a client, say). */
export function isMedicalReadReason(value: unknown): value is MedicalReadReason {
  return typeof value === "string" && (MEDICAL_READ_REASONS as readonly string[]).includes(value);
}

/**
 * Whether this read needs a picked reason: a medical staff read of someone else's child. A staff
 * member who is also the child's guardian, or the adult athlete themself, reads as family.
 *
 * @param access - the server's decision for this read.
 * @param reader - whether the reader is one of the child's guardians, or the athlete themself.
 * @returns true when the read must carry a reason.
 */
export function medicalReadReasonNeeded(
  access: Pick<MedicalProfileDecision, "basis" | "scope">,
  reader: { isGuardian: boolean; isSelf: boolean },
): boolean {
  return (
    access.basis === "medical_staff" &&
    access.scope === "full" &&
    !reader.isGuardian &&
    !reader.isSelf
  );
}

/**
 * The basis written to the logs, with the picked reason after it when there is one.
 *
 * @param basis - the server's basis words ("Medical staff").
 * @param picked - the reason the reader picked, or null.
 * @returns e.g. "Medical staff · Pre-session check".
 */
export function basisWithReadReason(basis: string, picked: MedicalReadReason | null): string {
  return picked ? `${basis} · ${MEDICAL_READ_REASON_LOG[picked]}` : basis;
}
