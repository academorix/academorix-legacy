/**
 * Medical & clearances (M11) — the API contract. Special-category data.
 *
 * - The medical profile extends safety's medical card with immunisations, an emergency
 *   plan and clinical notes (medical staff only).
 * - Clearances: pre-participation feeds athlete eligibility; return-to-play closes an
 *   injury. Injury status (`available` / `injured` / `cleared`) feeds Coach Studio.
 * - Access reuses safety's on-duty window: medical staff (restricted `medical.profile.read`)
 *   and guardians read the full profile, an on-duty coach the emergency subset during the
 *   session window, `medical.status.read` holders only status words. Owner / admin hold no
 *   restricted key. **Every read is audited** (`record.viewed`) and shows in the family's
 *   access log.
 */
import type {
  AvatarConfigWire,
  Clearance,
  ClearanceDraft,
  EmergencyPlan,
  Id,
  Immunisation,
  Injury,
  InjuryEntry,
  InjuryEntryKind,
  InjuryStatusView,
  MedicalCard,
  MedicalCardScope,
  MedicalClearance,
  MedicalProfile,
  MedicalProfileAccess,
  MedicalReadReason,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

export interface MedicalRosterRow {
  athleteId: Id<"athlete">;
  name: string;
  teamName: string | null;
  /** The eligibility input (pre-participation clearance). */
  clearance: MedicalClearance;
  clearanceExpiresOn: string | null;
  status: InjuryStatusView;
  openInjuries: number;
  /** Clinical view only (null otherwise): immunisations due in 30 days / overdue. */
  immunisationsDue: number | null;
  /** Clinical view only (null otherwise): a severe allergy or anaphylaxis on file. */
  severeAllergy: boolean | null;
  /** The server's rule for recording a clearance or injury for this athlete. */
  canManageClearances: boolean;
  /** The athlete's character avatar (preset ids); absent / null = their default. */
  avatar?: AvatarConfigWire | null;
}

export interface MedicalRoster {
  rows: readonly MedicalRosterRow[];
  counts: { injured: number; cleared: number; clearanceExpired: number; noClearance: number };
  /** Medical staff: full profiles, clinical notes, recording clearances. */
  clinical: boolean;
}

export interface ClearanceView extends Clearance {
  issuedByName: string;
  injuryLabel: string | null;
  /** The server's word: its expiry date has passed (FU-W9-7); screens never read the clock. */
  expired: boolean;
  /**
   * The server's word: the newer clearance that took this one's place (the next pre-participation
   * one, or the next return-to-play one for the same injury), or null while it is the latest.
   */
  replacedBy: Id<"clearance"> | null;
  /** The server's word: the latest of its line, cleared and not expired. */
  inForce: boolean;
}

export interface MedicalProfileView {
  athleteId: Id<"athlete">;
  athleteName: string;
  access: MedicalProfileAccess;
  /** Null unless the scope is `full` or `emergency`; clinical notes blank unless clinical. */
  profile: MedicalProfile | null;
  /**
   * D6 (ACA-2107): "emergency" = the card part holds allergies and emergency contacts only;
   * conditions, medication and blood type are held back (no Medical sharing consent), not empty.
   */
  cardScope: MedicalCardScope;
  status: InjuryStatusView;
  clearance: MedicalClearance;
  /** Status-scope viewers see clearances without references; emergency / none see []. */
  clearances: readonly ClearanceView[];
  injuries: readonly Injury[];
  /** Recovery timeline (row 12.5), oldest first; clinical kinds only for clinical viewers. */
  injuryEntries: readonly InjuryEntry[];
  canEditProfile: boolean;
  canManageClearances: boolean;
  /** The date the server's clearance word is decided from (pre-participation), or null. */
  clearanceExpiresOn: string | null;
  /**
   * ACA-3500: the reason this read logged for a medical staff reader (what the family sees in Who
   * viewed); null for any other read and for a write's answer.
   */
  readReason: MedicalReadReason | null;
}

export interface TeamMedicalStatus {
  athleteId: Id<"athlete">;
  name: string;
  status: InjuryStatusView;
  clearance: MedicalClearance;
  /** The athlete's character avatar (preset ids); absent / null = their default. */
  avatar?: AvatarConfigWire | null;
}

export interface MedicalApi {
  /** Status-level list (needs `medical.status.read`); clinical columns for medical staff. */
  medicalRoster(query?: { q?: string; teamId?: string }): Promise<MedicalRoster>;
  /** Every call is audited as `record.viewed`; coaches pass the session for the window. */
  medicalProfile(
    athleteId: Id<"athlete">,
    query?: {
      eventId?: Id<"event">;
      reason?: string;
      /**
       * ACA-3500: the listed reason a medical staff reader picked. With `care.medicalReadReason` on,
       * their read without one is refused `medical_read_reason_required` (the phone then asks).
       */
      reasonCode?: MedicalReadReason;
    },
  ): Promise<MedicalProfileView>;
  /**
   * Medical staff: the whole profile (the card part writes through to safety's card).
   * `expectedVersion` is the `MedicalProfile.version` the form loaded, and a `card` needs
   * `expectedCardVersion` (`MedicalProfile.cardVersion`): a stale save is `aborted`, nothing is
   * replaced.
   */
  updateMedicalProfile(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      card?: Pick<
        MedicalCard,
        "allergies" | "conditions" | "medications" | "emergencyContacts" | "bloodType"
      >;
      immunisations: readonly Immunisation[];
      emergencyPlan: EmergencyPlan | null;
      clinicalNotes: string;
      expectedVersion: number;
      expectedCardVersion?: number;
    },
  ): Promise<MedicalProfileView>;
  recordClearance(
    input: Idempotent & ClearanceDraft & { athleteId: Id<"athlete"> },
  ): Promise<MedicalProfileView>;
  recordInjury(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      label: string;
      occurredOn: string;
      incidentId?: string | null;
    },
  ): Promise<MedicalProfileView>;
  /** One step on an injury's recovery timeline (row 12.5); clinical kinds need medical staff. */
  addInjuryEntry(
    input: Idempotent & {
      injuryId: Id<"injury">;
      kind: InjuryEntryKind;
      body: string;
      fileId?: Id<"file"> | null;
      enteredOn: string;
    },
  ): Promise<MedicalProfileView>;
  /** Coach roster / Studio: status words for a team the caller coaches. */
  teamMedicalStatus(teamId: string): Promise<readonly TeamMedicalStatus[]>;
}
