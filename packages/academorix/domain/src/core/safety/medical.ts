/**
 * Medical card: allergies, conditions, medication and emergency contacts. A
 * coach sees it only while on duty for a session the athlete is in, and only
 * inside the session window; every read is access-logged. Guardians always
 * see their own child's card; medical staff with a medical grant always may.
 *
 * Owner decision D6 (operating rules v1, 23 Nov 2026, ACA-2107): the on-duty
 * coach ALWAYS sees the emergency information (allergies with what to do, the
 * emergency contacts, and the emergency plan in the medical profile). The rest
 * of the card (conditions, medication, blood type) only while the guardian's
 * "Medical sharing" consent is granted. Consent is opt-in: no decision is not
 * granted. The server strips the card with `cardForScope` before it leaves.
 */
import type { Id, Iso } from "../ids";
import type { Role } from "../people/people";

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
  /**
   * ACA-3195: the number as an on-duty coach's screen shows it (`maskPhone`), set by the server
   * for an on-duty read only (`contactsForDuty`). `phone` stays, so the call button can dial it.
   * Absent for guardians, an adult athlete and medical staff, who see the number in full.
   */
  phoneMasked?: string;
}

/**
 * ACA-3195: a phone number as an on-duty coach's screen shows it. The country and area digits
 * (five for an international "+" number, three for a local one) and the last two stay, every
 * other digit is a bullet and the separators are kept: "+971 50 123 4511" reads
 * "+971 50 ••• ••11". A number too short to keep its head and still hide three digits shows its
 * last two only. Never adds or reorders a digit.
 */
export function maskPhone(raw: string): string {
  const text = raw.trim();
  const digits = text.replace(/\D/g, "").length;
  const lead = text.startsWith("+") ? 5 : 3;
  const head = digits - 2 - lead >= 3 ? lead : 0;
  let seen = 0;
  return text.replace(/\d/g, (d) => {
    seen += 1;
    return seen <= head || seen > digits - 2 ? d : "•";
  });
}

/**
 * ACA-3195: the card as an on-duty coach receives it: every emergency contact carries
 * `phoneMasked` for the screen. The server applies this to on-duty reads only (the profile's
 * `emergency` scope, the card's `on_duty` basis); guardians, an adult athlete and medical staff
 * get the contacts as stored. Generic, so a server wire card keeps its own type.
 */
export function contactsForDuty<C extends { emergencyContacts: readonly EmergencyContact[] }>(
  card: C,
): C {
  return {
    ...card,
    emergencyContacts: card.emergencyContacts.map((c) => ({
      name: c.name,
      relationship: c.relationship,
      phone: c.phone,
      phoneMasked: maskPhone(c.phone),
    })),
  };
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
  /** Optimistic-lock version (0 before the first save): a save sends it as `expectedVersion`. */
  version: number;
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

/**
 * How much of the card a decision shows: the whole card, the emergency information only
 * (allergies and emergency contacts), or nothing.
 */
export type MedicalCardScope = "full" | "emergency" | "none";

export interface MedicalAccessDecision {
  allowed: boolean;
  basis: MedicalAccessBasis;
  reason: string;
  eventId: Id<"event"> | null;
  /** When the window opens/closes (for the on-duty basis, or the next one when locked). */
  window: { opensAt: Iso; closesAt: Iso } | null;
}

/** The server-side decision: also how much of the card it shows (D6). */
export interface MedicalCardDecision extends MedicalAccessDecision {
  /** D6: an on-duty coach sees the whole card only with the guardian's Medical sharing consent. */
  cardScope: MedicalCardScope;
}

/** The card fields a scope may see; the server applies this before a card leaves it. */
export type MedicalCardFields = Pick<
  MedicalCard,
  "allergies" | "conditions" | "medications" | "emergencyContacts" | "bloodType"
>;

/**
 * Strip a card to what `scope` may see (D6). "emergency" keeps the allergies (with what to do)
 * and the emergency contacts, and empties conditions, medication and blood type; "none" answers
 * null. Never adds anything. Generic over the fields it empties only, so a server wire card
 * (plain-string allergy severity) strips the same way and keeps its own type.
 */
export function cardForScope<
  C extends Pick<MedicalCardFields, "conditions" | "medications" | "bloodType">,
>(card: C, scope: MedicalCardScope): C | null {
  if (scope === "full") return card;
  if (scope === "none") return null;
  return { ...card, conditions: [], medications: [], bloodType: null };
}

/**
 * The roster's "Medical alert" flag (ACA-2151, D6). It is shown to coaches and reception whatever
 * the guardian's Medical sharing consent, so it reflects the emergency information only: a severe
 * or anaphylaxis allergy, or an emergency plan in the medical profile. Conditions and medication
 * never set it (without consent they are held back, and the flag would reveal that one exists).
 * Computed by medical on the server; the flag carries no detail.
 */
export function hasEmergencyAlert(
  card: { allergies: readonly { severity: string }[] } | null,
  emergencyPlan: unknown,
): boolean {
  if (emergencyPlan != null) return true;
  return (
    !!card && card.allergies.some((x) => x.severity === "severe" || x.severity === "anaphylaxis")
  );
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
  /**
   * The guardian's "Medical sharing" consent for this athlete is granted (D6). Opt-in: leave it
   * out or false when there is no decision; the on-duty coach then sees the emergency
   * information only.
   */
  medicalSharing?: boolean;
}): MedicalCardDecision {
  if (input.isGuardian)
    return {
      allowed: true,
      basis: "guardian",
      reason: "Your child's card",
      eventId: null,
      window: null,
      cardScope: "full",
    };
  if (input.viewerRoles.includes("medical"))
    return {
      allowed: true,
      basis: "medical_staff",
      reason: "Medical staff",
      eventId: null,
      window: null,
      cardScope: "full",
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
      cardScope: input.medicalSharing === true ? "full" : "emergency",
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
    cardScope: "none",
  };
}
