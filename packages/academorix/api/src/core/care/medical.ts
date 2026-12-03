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
  /**
   * Status words only, for every reader (CTO ruling R1, 3 Dec): an injury reads "Not cleared to
   * play", never its diagnosis. The roster carries no clinical value (allergy, immunisations);
   * clinical detail opens one athlete at a time through the read reason step (ACA-3500).
   */
  status: InjuryStatusView;
  openInjuries: number;
  /** The server's rule for recording a clearance or injury for this athlete. */
  canManageClearances: boolean;
  /** The athlete's character avatar (preset ids); absent / null = their default. */
  avatar?: AvatarConfigWire | null;
}

export interface MedicalRoster {
  rows: readonly MedicalRosterRow[];
  counts: { injured: number; cleared: number; clearanceExpired: number; noClearance: number };
  /**
   * The READER is medical staff: they may open full profiles (one athlete at a time, with a
   * reason) and record clearances. Says nothing about any child; the rows stay status words.
   */
  clinical: boolean;
}

/**
 * What a medical write answers (ACA-3500, rule-4 review). Without a picked reason: the ids and
 * the status words only (never a diagnosis), `view` null, and no read is logged; a save or a
 * no-op resave is never a reasonless read. With a listed `reasonKind`: also the profile, read
 * and logged (`record.viewed`, the family's Who viewed) with that reason like a profile read.
 */
export interface MedicalWriteAck {
  athleteId: Id<"athlete">;
  /** The clearance, injury or timeline entry the write made (the same on a replay); null for a profile save. */
  recordId: string | null;
  status: InjuryStatusView;
  clearance: MedicalClearance;
  view: MedicalProfileView | null;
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

/** A recovery-timeline entry as a profile read answers it (ACA-3992). */
export interface InjuryEntryView extends InjuryEntry {
  /**
   * A `media` entry's scan / photo, signed by medical inside this read (reason-gated, audited,
   * in the family's Who viewed) for the clinical reader only; short-lived, so open it from a fresh
   * read. Null for every other entry and reader, and while the file can't be signed. The generic
   * file download never signs an attached scan.
   */
  mediaUrl: string | null;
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
  injuryEntries: readonly InjuryEntryView[];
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
  /** Status-level list (needs `medical.status.read`): status words only, for every reader (R1). */
  medicalRoster(query?: { q?: string; teamId?: string }): Promise<MedicalRoster>;
  /**
   * Every call is audited as `record.viewed`; coaches pass the session for the window. ACA-4042: a
   * GET query carries ids and the listed `reasonKind` only, never free text.
   */
  medicalProfile(
    athleteId: Id<"athlete">,
    query?: {
      eventId?: Id<"event">;
      /**
       * ACA-3500: the listed reason a medical staff reader picked. With `care.medicalReadReason` on,
       * their read without one is refused `medical_read_reason_required` (the phone then asks).
       */
      reasonKind?: MedicalReadReason;
    },
  ): Promise<MedicalProfileView>;
  /**
   * Medical staff: the whole profile (the card part writes through to safety's card).
   * `expectedVersion` is the `MedicalProfile.version` the form loaded, and a `card` needs
   * `expectedCardVersion` (`MedicalProfile.cardVersion`): a stale save is `aborted`, nothing is
   * replaced. Answers an acknowledgement (`MedicalWriteAck`); the profile only with `reasonKind`.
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
      reasonKind?: MedicalReadReason;
    },
  ): Promise<MedicalWriteAck>;
  /** Answers an acknowledgement (`MedicalWriteAck`); the profile only with `reasonKind`. */
  recordClearance(
    input: Idempotent &
      ClearanceDraft & { athleteId: Id<"athlete">; reasonKind?: MedicalReadReason },
  ): Promise<MedicalWriteAck>;
  /** Answers an acknowledgement (`MedicalWriteAck`); the profile only with `reasonKind`. */
  recordInjury(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      label: string;
      occurredOn: string;
      incidentId?: string | null;
      reasonKind?: MedicalReadReason;
    },
  ): Promise<MedicalWriteAck>;
  /**
   * One step on an injury's recovery timeline (row 12.5); clinical kinds need medical staff.
   * Answers an acknowledgement (`MedicalWriteAck`); the profile only with `reasonKind`.
   */
  addInjuryEntry(
    input: Idempotent & {
      injuryId: Id<"injury">;
      kind: InjuryEntryKind;
      body: string;
      fileId?: Id<"file"> | null;
      enteredOn: string;
      reasonKind?: MedicalReadReason;
    },
  ): Promise<MedicalWriteAck>;
  /** Coach roster / Studio: status words for a team the caller coaches. */
  teamMedicalStatus(teamId: string): Promise<readonly TeamMedicalStatus[]>;
}
