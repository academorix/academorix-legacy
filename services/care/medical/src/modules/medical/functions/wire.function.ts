/*
 * medical's wire types — field for field with `@academorix/api`'s medical contract and safety's
 * medical-card part, widened to plain strings (Encore parses these).
 */

export interface AllergyWire {
  name: string;
  severity: string;
  action: string;
}

export interface ConditionWire {
  name: string;
  notes: string;
}

export interface ContactWire {
  name: string;
  relationship: string;
  phone: string;
  /**
   * ACA-3195: the number as the on-duty coach's screen shows it ("+971 50 ••• ••11"); set on an
   * on-duty read only. `phone` stays for the call button.
   */
  phoneMasked?: string;
}

export interface CardFieldsWire {
  allergies: AllergyWire[];
  conditions: ConditionWire[];
  medications: string[];
  emergencyContacts: ContactWire[];
  bloodType: string | null;
}

export interface MedicalCardWire extends CardFieldsWire {
  athleteId: string;
  updatedAt: string;
  updatedBy: string;
  /** Optimistic lock (0 = never saved): pass it back as `expectedVersion`. */
  version: number;
}

export interface AccessWindowWire {
  opensAt: string;
  closesAt: string;
}

export interface MedicalAccessWire {
  allowed: boolean;
  basis: string;
  reason: string;
  eventId: string | null;
  window: AccessWindowWire | null;
}

export interface MedicalProfileAccessWire extends MedicalAccessWire {
  scope: string;
  clinical: boolean;
}

export interface MedicalCardViewWire {
  athleteId: string;
  athleteName: string;
  access: MedicalAccessWire;
  /** Null when access is denied — the card never leaves the server then. */
  card: MedicalCardWire | null;
  /**
   * D6 (ACA-2107): how much of the card this answer holds. "emergency" = the on-duty coach
   * without the guardian's Medical sharing consent: allergies and emergency contacts only; the
   * empty conditions, medication and blood type are HELD BACK, not "none recorded".
   */
  cardScope: "full" | "emergency" | "none";
  canEdit: boolean;
  /**
   * ACA-3500 / ACA-3960: the listed reason this read logged for a medical staff reader (what the
   * family sees in Who viewed); null for any other read.
   */
  readReason: string | null;
}

export interface ImmunisationWire {
  name: string;
  givenOn: string | null;
  dueOn: string | null;
}

export interface EmergencyPlanWire {
  summary: string;
  steps: string[];
  hospital: string | null;
}

export interface MedicalProfileWire {
  card: CardFieldsWire;
  immunisations: ImmunisationWire[];
  emergencyPlan: EmergencyPlanWire | null;
  clinicalNotes: string;
  /** Optimistic lock of immunisations, plan and clinical notes: pass it back as `expectedVersion`. */
  version: number;
  /** The card's own version: pass it back as `expectedCardVersion` when the save sends a card. */
  cardVersion: number;
}

export interface StatusWire {
  status: string;
  note: string | null;
}

export interface ClearanceViewWire {
  id: string;
  athleteId: string;
  kind: string;
  outcome: string;
  restrictions: string | null;
  issuedOn: string;
  expiresOn: string | null;
  issuedBy: string;
  reference: string | null;
  injuryId: string | null;
  recordedAt: string;
  issuedByName: string;
  injuryLabel: string | null;
  /**
   * Whether its expiry date has passed, read on the server's day (the same day as the profile's
   * eligibility word), so no screen decides it from the browser's clock (FU-W9-7).
   */
  expired: boolean;
  /**
   * The newer clearance that took this one's place (the next pre-participation one, or the next
   * return-to-play one for the same injury), or null while it is the latest (N6-3).
   */
  replacedBy: string | null;
  /** The latest of its line, cleared (with or without restrictions) and not expired (N6-3). */
  inForce: boolean;
}

export interface InjuryWire {
  id: string;
  athleteId: string;
  label: string;
  occurredOn: string;
  incidentId: string | null;
  status: string;
  resolvedBy: string | null;
  resolvedOn: string | null;
  recordedBy: string;
}

export interface InjuryEntryWire {
  id: string;
  injuryId: string;
  kind: string;
  body: string;
  fileId: string | null;
  enteredOn: string;
  recordedBy: string;
  recordedAt: string;
  /**
   * ACA-3992: a `media` entry's scan / photo, signed by medical inside this read (reason-gated and
   * audited like the profile) for the clinical reader only, short-lived; null for every other
   * entry and reader, and while the file can't be signed. The files service never signs an
   * attached `medical_media` file through its own route.
   */
  mediaUrl: string | null;
}

export interface MedicalProfileViewWire {
  athleteId: string;
  athleteName: string;
  access: MedicalProfileAccessWire;
  profile: MedicalProfileWire | null;
  /**
   * D6 (ACA-2107): how much of the card this answer holds. "emergency" = the on-duty coach
   * without the guardian's Medical sharing consent: allergies and emergency contacts only; the
   * empty conditions, medication and blood type are HELD BACK, not "none recorded".
   */
  cardScope: "full" | "emergency" | "none";
  status: StatusWire;
  clearance: string;
  clearances: ClearanceViewWire[];
  injuries: InjuryWire[];
  /** Recovery timeline, oldest first; clinical kinds only for clinical viewers. */
  injuryEntries: InjuryEntryWire[];
  canEditProfile: boolean;
  canManageClearances: boolean;
  /** The date the server's clearance word is decided from (pre-participation), or null. */
  clearanceExpiresOn: string | null;
  /**
   * ACA-3500: the listed reason (`@academorix/domain` MedicalReadReason) this read logged for a medical
   * staff reader, so the screen can say what the family sees in Who viewed; null for any other read
   * and for a write's answer.
   */
  readReason: string | null;
}

/**
 * ACA-3500 (rule-4 review): what a medical write answers. Without a picked reason: the ids and the
 * status words only (never a diagnosis), `view` null. With a listed `reasonKind`: also the profile,
 * read and logged with that reason like a profile read.
 */
export interface MedicalWriteAckWire {
  athleteId: string;
  /** The clearance, injury or timeline entry the write made (the same on a replay); null for a profile save. */
  recordId: string | null;
  status: StatusWire;
  clearance: string;
  view: MedicalProfileViewWire | null;
}

/**
 * One roster row (CTO ruling R1, 3 Dec): counts and status words only, for every reader. No
 * clinical value (allergy, immunisation, diagnosis) is ever on it; detail opens per athlete.
 */
export interface MedicalRosterRowWire {
  athleteId: string;
  name: string;
  teamName: string | null;
  clearance: string;
  clearanceExpiresOn: string | null;
  status: StatusWire;
  openInjuries: number;
  /** The server's own rule for recording a clearance or injury for this athlete (same scope). */
  canManageClearances: boolean;
}

export interface MedicalRosterWire {
  rows: MedicalRosterRowWire[];
  counts: { injured: number; cleared: number; clearanceExpired: number; noClearance: number };
  /** The READER may open full profiles (medical staff), one athlete at a time; no child's data. */
  clinical: boolean;
}

export interface TeamMedicalStatusWire {
  athleteId: string;
  name: string;
  status: StatusWire;
  clearance: string;
}
