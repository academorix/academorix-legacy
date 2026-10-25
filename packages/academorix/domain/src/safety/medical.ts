/**
 * Medical card: allergies, conditions, medication and emergency contacts. A
 * coach sees it only while on duty for a session the athlete is in, and only
 * inside the session window; every read is access-logged. Guardians always
 * see their own child's card; medical staff with a medical grant always may.
 */
import type { Id, Iso } from "../ids";
import type { Role } from "../people";

export type AllergySeverity = "mild" | "moderate" | "severe" | "anaphylaxis";

export interface Allergy {
  name: string;
  severity: AllergySeverity;
  /** What to do, e.g. "Adrenaline pen in the front pocket of the kit bag". */
  action: string;
}

export interface MedicalCondition {
  name: string;
  notes: string;
}

export interface EmergencyContact {
  name: string;
  relationship: string;
  phone: string;
}

export interface MedicalCard {
  athleteId: Id<"athlete">;
  allergies: readonly Allergy[];
  conditions: readonly MedicalCondition[];
  medications: readonly string[];
  emergencyContacts: readonly EmergencyContact[];
  bloodType: string | null;
  updatedAt: Iso;
  updatedBy: Id<"user">;
}

export function validateMedicalCard(
  c: Pick<MedicalCard, "allergies" | "conditions" | "emergencyContacts">,
): string | null {
  if (c.emergencyContacts.length === 0) return "Add at least one emergency contact";
  for (const e of c.emergencyContacts) {
    if (e.name.trim().length < 2) return "Every emergency contact needs a name";
    if (e.phone.replace(/[^\d]/g, "").length < 7)
      return `Enter a phone number for ${e.name || "the contact"}`;
  }
  for (const a of c.allergies) {
    if (!a.name.trim()) return "Name every allergy";
    if ((a.severity === "severe" || a.severity === "anaphylaxis") && !a.action.trim())
      return `Say what to do for ${a.name}`;
  }
  for (const k of c.conditions) if (!k.name.trim()) return "Name every condition";
  return null;
}

/** The eight ABO/Rh blood types a medical card may record (MOB-021). */
export const BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

/** A typed blood type as one of BLOOD_TYPES ("0+" → "O+", "ab −" → "AB-"), else null. */
export function normalizeBloodType(raw: string): BloodType | null {
  const s = raw
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/0/g, "O")
    .replace(/[−–—]/g, "-");
  return (BLOOD_TYPES as readonly string[]).includes(s) ? (s as BloodType) : null;
}

/** Minutes before the start and after the end that the window stays open. */
export const MEDICAL_WINDOW = { beforeMinutes: 30, afterMinutes: 30 } as const;

export interface DutySession {
  eventId: Id<"event">;
  startsAt: Iso;
  endsAt: Iso;
  onDutyUserIds: readonly string[];
  athleteIds: readonly string[];
}

export type MedicalAccessBasis = "guardian" | "medical_staff" | "on_duty" | "none";

export interface MedicalAccessDecision {
  allowed: boolean;
  basis: MedicalAccessBasis;
  reason: string;
  eventId: Id<"event"> | null;
  /** When the window opens/closes (for the on-duty basis, or the next one when locked). */
  window: { opensAt: Iso; closesAt: Iso } | null;
}

export function medicalWindow(s: Pick<DutySession, "startsAt" | "endsAt">): {
  opensAt: Iso;
  closesAt: Iso;
} {
  return {
    opensAt: new Date(
      new Date(s.startsAt).getTime() - MEDICAL_WINDOW.beforeMinutes * 60_000,
    ).toISOString(),
    closesAt: new Date(
      new Date(s.endsAt).getTime() + MEDICAL_WINDOW.afterMinutes * 60_000,
    ).toISOString(),
  };
}

export function medicalAccess(input: {
  viewerUserId: string;
  viewerRoles: readonly Role[];
  isGuardian: boolean;
  athleteId: string;
  now: Date;
  sessions: readonly DutySession[];
}): MedicalAccessDecision {
  if (input.isGuardian)
    return {
      allowed: true,
      basis: "guardian",
      reason: "Your child's card",
      eventId: null,
      window: null,
    };
  if (input.viewerRoles.includes("medical"))
    return {
      allowed: true,
      basis: "medical_staff",
      reason: "Medical staff",
      eventId: null,
      window: null,
    };
  const nowIso = input.now.toISOString();
  const mine = input.sessions
    .filter(
      (s) => s.onDutyUserIds.includes(input.viewerUserId) && s.athleteIds.includes(input.athleteId),
    )
    .map((s) => ({ s, w: medicalWindow(s) }))
    .sort((a, b) => a.w.opensAt.localeCompare(b.w.opensAt));
  const open = mine.find(({ w }) => w.opensAt <= nowIso && nowIso <= w.closesAt);
  if (open)
    return {
      allowed: true,
      basis: "on_duty",
      reason: "On duty for this session",
      eventId: open.s.eventId,
      window: open.w,
    };
  const next = mine.find(({ w }) => w.opensAt > nowIso);
  return {
    allowed: false,
    basis: "none",
    reason: next
      ? "The medical card opens 30 minutes before your next session with this athlete"
      : "Only the on-duty coach can open the medical card, during the session",
    eventId: next?.s.eventId ?? null,
    window: next?.w ?? null,
  };
}
