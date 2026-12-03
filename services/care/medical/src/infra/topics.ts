import { Topic } from "encore.dev/pubsub";

/*
 * Events medical publishes. Subscribers import only the Topic. No clinical detail ever leaves
 * medical: status words, the eligibility input and an alert flag only.
 */

/**
 * `medical.medical-status-changed` v1 — an athlete's medical status moved (a clearance or injury
 * was recorded, or the card changed). People / eligibility read `clearance`; Studio and rosters
 * read `status` + `statusNote` (coach-safe words); safety keeps `hasAlert` for the session roster.
 */
export interface MedicalStatusChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  /** available | injured | cleared */
  status: string;
  /**
   * Coach-safe words: "Not cleared to play" while injured, the return-to-play restrictions once
   * cleared. Never a diagnosis: an injury's label never leaves medical here (ACA-3992).
   */
  statusNote: string | null;
  /** valid | expired | unknown — the pre-participation clearance (eligibility). */
  clearance: string;
  clearanceExpiresOn: string | null;
  /**
   * A severe / anaphylaxis allergy on the card or an emergency plan in the profile (a flag, no
   * detail). Emergency information only (ACA-2151, D6): a condition or medication never sets it.
   */
  hasAlert: boolean;
  cause: "clearance" | "injury" | "card" | "profile";
  occurredAt: string;
}

export const medicalStatusChanged = new Topic<MedicalStatusChangedV1>("medical-status-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `medical.medical-accessed` v1 — someone other than a guardian read an athlete's medical card /
 * profile. Safety appends it to the family's "who viewed my child's data" log (the audit chain
 * already has `record.viewed` from medical).
 */
export interface MedicalAccessedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  reason: string;
  eventId: string | null;
  occurredAt: string;
}

export const medicalAccessed = new Topic<MedicalAccessedV1>("medical-accessed", {
  deliveryGuarantee: "at-least-once",
});
