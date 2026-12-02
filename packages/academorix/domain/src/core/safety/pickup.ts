/**
 * Safe pickup: who may collect a child, one-time pickup codes, and the
 * release decision a coach makes at the gate. Unknown person ⇒ blocked, the
 * pickup lead is alerted and the child stays with the coach.
 */
import type { Id, Iso, IsoDate } from "../ids";

export type PickupRelationship =
  | "parent"
  | "grandparent"
  | "sibling"
  | "relative"
  | "nanny"
  | "driver"
  | "family_friend";

export const PICKUP_RELATIONSHIPS: readonly PickupRelationship[] = [
  "parent",
  "grandparent",
  "sibling",
  "relative",
  "nanny",
  "driver",
  "family_friend",
];

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** A person a guardian authorises to collect their child. */
export interface PickupAuthorisation {
  id: string; // pka_…
  athleteId: Id<"athlete">;
  name: string;
  relationship: PickupRelationship;
  phone: string | null;
  /** Object-storage reference to the photo the coach compares against. Never a public URL. */
  photoRef: string | null;
  /** A guardian on the athlete's record (always authorised while `canPickUp`). */
  isGuardian: boolean;
  validFrom: IsoDate;
  /** Inclusive; null = until revoked. */
  validUntil: IsoDate | null;
  /** Restrict to these weekdays (0 = Sunday); null = any day. */
  days: readonly Weekday[] | null;
  addedBy: Id<"user">;
  addedAt: Iso;
  revokedAt: Iso | null;
  /**
   * Set when the guardian who added this person lost their link to the child (removed, suspended
   * or erased; ACA-2769): the person is off the desk list, their codes are refused and their photo
   * is not served until a remaining guardian confirms them again. Absent or null = not suspended.
   */
  suspendedAt?: Iso | null;
}

export type AuthorisationState =
  | "active"
  | "scheduled"
  | "expired"
  | "revoked"
  | "suspended"
  | "wrong_day";

export function authorisationState(a: PickupAuthorisation, now: Date): AuthorisationState {
  if (a.revokedAt) return "revoked";
  if (a.suspendedAt) return "suspended";
  const day = localDate(now);
  if (day < a.validFrom) return "scheduled";
  if (a.validUntil !== null && day > a.validUntil) return "expired";
  if (a.days && !a.days.includes(now.getDay() as Weekday)) return "wrong_day";
  return "active";
}

export function validatePickupAuthorisation(
  a: Pick<
    PickupAuthorisation,
    "name" | "relationship" | "validFrom" | "validUntil" | "days" | "phone"
  >,
): string | null {
  if (a.name.trim().length < 2) return "Enter the person's full name";
  if (a.name.trim().length > 100) return "Keep the name under 100 characters";
  if (!PICKUP_RELATIONSHIPS.includes(a.relationship)) return "Choose how they're related";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.validFrom)) return "Choose a start date";
  if (a.validUntil !== null && a.validUntil < a.validFrom)
    return "The end date must be after the start date";
  if (a.days && a.days.length === 0) return "Pick at least one day, or allow any day";
  if (a.phone !== null && a.phone.replace(/[^\d]/g, "").length < 7)
    return "Enter a valid phone number";
  return null;
}

// --- one-time codes ---------------------------------------------------------------

export interface PickupCode {
  code: string;
  athleteId: Id<"athlete">;
  /** The authorised person the code was issued for; null = the guardian themselves. */
  authorisationId: string | null;
  issuedBy: Id<"user">;
  issuedAt: Iso;
  expiresAt: Iso;
  usedAt: Iso | null;
  cancelledAt: Iso | null;
}

/** How long a code lives by default. The pickup policy may shorten or lengthen it. */
export const DEFAULT_PICKUP_CODE_TTL_MINUTES = 240;
export const PICKUP_CODE_LENGTH = 6;

/*
 * The pickup QR carries the same one-time code, nothing else — no name, no athlete id — so a
 * photographed QR is exactly as sensitive as the 6 digits printed under it. The server still
 * makes the release decision.
 */
const PICKUP_QR_PREFIX = "academorix://pickup?code=";

/** The QR payload for a pickup code. */
export function pickupQrPayload(code: string): string {
  return `${PICKUP_QR_PREFIX}${code}`;
}

/** The code inside a scanned QR (our payload, or a bare 6-digit code); null for anything else. */
export function parsePickupQr(data: string): string | null {
  const raw = data.trim();
  const code = raw.startsWith(PICKUP_QR_PREFIX) ? raw.slice(PICKUP_QR_PREFIX.length) : raw;
  return new RegExp(`^\\d{${PICKUP_CODE_LENGTH}}$`).test(code) ? code : null;
}

/** A 6-digit code, never one currently live for the same academy. */
export function generatePickupCode(
  live: ReadonlySet<string>,
  rand: () => number = Math.random,
): string {
  for (let i = 0; i < 50; i++) {
    const code = String(Math.floor(rand() * 10 ** PICKUP_CODE_LENGTH)).padStart(
      PICKUP_CODE_LENGTH,
      "0",
    );
    // Reject trivially guessable codes (000000, 123456, 111111 …).
    if (/^(\d)\1+$/.test(code) || code === "123456" || code === "654321") continue;
    if (!live.has(code)) return code;
  }
  throw new Error("Could not generate a unique pickup code");
}

export function issuePickupCode(input: {
  athleteId: Id<"athlete">;
  authorisationId: string | null;
  issuedBy: Id<"user">;
  now: Date;
  ttlMinutes?: number;
  live: ReadonlySet<string>;
  rand?: () => number;
}): PickupCode {
  const ttl = input.ttlMinutes ?? DEFAULT_PICKUP_CODE_TTL_MINUTES;
  if (ttl < 5 || ttl > 24 * 60)
    throw new Error("A pickup code lives between 5 minutes and 24 hours");
  return {
    code: generatePickupCode(input.live, input.rand),
    athleteId: input.athleteId,
    authorisationId: input.authorisationId,
    issuedBy: input.issuedBy,
    issuedAt: input.now.toISOString(),
    expiresAt: new Date(input.now.getTime() + ttl * 60_000).toISOString(),
    usedAt: null,
    cancelledAt: null,
  };
}

export type PickupCodeState = "live" | "used" | "expired" | "cancelled";

export function pickupCodeState(c: PickupCode, now: Date): PickupCodeState {
  if (c.cancelledAt) return "cancelled";
  if (c.usedAt) return "used";
  if (now.toISOString() >= c.expiresAt) return "expired";
  return "live";
}

// --- the release decision -----------------------------------------------------------

/** What the coach has in front of them at the gate. */
export type PickupPresentation =
  | { kind: "code"; code: string }
  | { kind: "person"; authorisationId: string }
  | { kind: "unknown"; description: string };

export type PickupMethod = "code" | "list" | "unknown";

export interface PickupDecision {
  outcome: "released" | "blocked";
  reason: string;
  method: PickupMethod;
  authorisation: PickupAuthorisation | null;
  /** The code consumed by this release (mark it used). */
  code: PickupCode | null;
  /** Blocked pickups alert the pickup lead and the guardians. */
  alert: boolean;
}

export interface PickupPolicy {
  /** Non-guardians must present a live code, not just be on the list. */
  requireCodeForNonGuardians: boolean;
  codeTtlMinutes: number;
  /** The user alerted on a blocked pickup (the pickup lead); null = the DSL rota. */
  alertUserId: Id<"user"> | null;
}

export const DEFAULT_PICKUP_POLICY: PickupPolicy = {
  requireCodeForNonGuardians: true,
  codeTtlMinutes: DEFAULT_PICKUP_CODE_TTL_MINUTES,
  alertUserId: null,
};

/**
 * The desk's whole answer for a code that can no longer release the child (ACA-2769): cancelled,
 * issued by someone who is no longer a linked guardian, or issued for a suspended person. No reason
 * and no name: the desk never learns that a guardian was removed, or who. Catalogue key
 * `error.code.safety_pickup_code_no_longer_valid`.
 */
export const PICKUP_CODE_NO_LONGER_VALID = "Code no longer valid";

/**
 * The answer when the child's current guardians can't be read from people (the source of truth):
 * nothing is released and the lead is alerted, as for an unknown code. Catalogue key
 * `error.code.safety_pickup_check_unavailable`.
 */
export const PICKUP_CHECK_UNAVAILABLE =
  "Pickup can't be checked right now. Keep the child and call the pickup lead.";

/** The answer for someone not (or no longer) on the child's pickup list; no name. */
export const PICKUP_NOT_ON_LIST = "Not on this athlete's pickup list";

export function decidePickup(input: {
  athleteId: Id<"athlete">;
  presented: PickupPresentation;
  authorisations: readonly PickupAuthorisation[];
  codes: readonly PickupCode[];
  /**
   * The users who are CURRENTLY linked guardians of the athlete (people's answer, the source of
   * truth, intersected with an unrevoked own pickup row here): only their codes release, and only
   * their own guardian rows count on the list (ACA-2769). null = people couldn't be asked: every
   * code and list release is refused (fail closed).
   */
  linkedGuardians: readonly string[] | null;
  /**
   * Of `linkedGuardians`, those the academy lets collect the child themself (people's `canPickUp`
   * on the link, read at decision time; ACA-2769 d1b). A code made out to the guardian themself
   * (no `authorisationId`) releases only when its issuer is here. The caller also keeps the guardian
   * rows of everyone else off `authorisations`, so the list and the person path refuse them, and a
   * code made out to such a row answers neutrally. A code made out to a non-guardian person also
   * releases only while its issuer is here (ACA-2769 d1v), and the caller marks a person whose
   * adder is not here as suspended. null = people couldn't be asked: refused.
   */
  collectingGuardians: readonly string[] | null;
  policy: PickupPolicy;
  now: Date;
}): PickupDecision {
  const { presented, now, policy, linkedGuardians, collectingGuardians } = input;
  const mine = input.authorisations.filter((a) => a.athleteId === input.athleteId);
  const blocked = (
    reason: string,
    method: PickupMethod,
    authorisation: PickupAuthorisation | null = null,
  ): PickupDecision => ({
    outcome: "blocked",
    reason,
    method,
    authorisation,
    code: null,
    alert: true,
  });

  if (presented.kind === "unknown")
    return blocked(
      `Not on the pickup list (${presented.description.trim() || "no description"})`,
      "unknown",
    );

  if (linkedGuardians === null || collectingGuardians === null)
    return blocked(PICKUP_CHECK_UNAVAILABLE, presented.kind === "code" ? "code" : "list");

  if (presented.kind === "code") {
    const entered = presented.code.replace(/\s/g, "");
    const code = input.codes.find((c) => c.code === entered && c.athleteId === input.athleteId);
    if (!code) return blocked("That code isn't valid for this athlete", "code");
    const state = pickupCodeState(code, now);
    // Cancelled (by a guardian, or because its issuer lost the link) or issued by someone who is
    // no longer a linked guardian: one neutral answer, no person attached (no name, no photo).
    if (state === "cancelled" || !linkedGuardians.includes(code.issuedBy))
      return blocked(PICKUP_CODE_NO_LONGER_VALID, "code");
    if (state !== "live") return blocked(`That code is ${state}`, "code");
    // A code made out to the guardian themself: they must be allowed to collect (canPickUp).
    if (!code.authorisationId && !collectingGuardians.includes(code.issuedBy))
      return blocked(PICKUP_CODE_NO_LONGER_VALID, "code");
    const auth = code.authorisationId
      ? (mine.find((a) => a.id === code.authorisationId) ?? null)
      : null;
    // The person it names is off the list (a guardian whose link ended or whose pickup is off) or
    // suspended: the same neutral answer, no person attached.
    if (code.authorisationId && (!auth || authorisationState(auth, now) === "suspended"))
      return blocked(PICKUP_CODE_NO_LONGER_VALID, "code");
    // A code made out to someone who is not a guardian releases the child on the issuer's word: it
    // stands only while the issuer may collect the child themself (ACA-2769 d1v, the CTO's "a
    // guardian with pickup off is never released, by any path": delegating is a path). Not
    // cancelled: the issuer's pickup can come back on.
    if (auth && !auth.isGuardian && !collectingGuardians.includes(code.issuedBy))
      return blocked(PICKUP_CODE_NO_LONGER_VALID, "code");
    if (auth && authorisationState(auth, now) !== "active")
      return blocked("The person this code was issued for is no longer authorised", "code", auth);
    return {
      outcome: "released",
      reason: auth ? `Code verified — ${auth.name}` : "Code verified",
      method: "code",
      authorisation: auth,
      code,
      alert: false,
    };
  }

  const auth = mine.find((a) => a.id === presented.authorisationId);
  if (!auth) return blocked(PICKUP_NOT_ON_LIST, "list");
  const state = authorisationState(auth, now);
  // A suspended person is off the list: no name and no photo go back to the desk.
  if (state === "suspended") return blocked(PICKUP_NOT_ON_LIST, "list");
  if (state !== "active")
    return blocked(`${auth.name}'s authorisation is ${state.replace("_", " ")}`, "list", auth);
  if (!auth.isGuardian && policy.requireCodeForNonGuardians)
    return blocked(`${auth.name} is on the list but needs today's pickup code`, "list", auth);
  return {
    outcome: "released",
    reason: `On the pickup list — ${auth.name}`,
    method: "list",
    authorisation: auth,
    code: null,
    alert: false,
  };
}

/** A recorded release or block — append-only. */
export interface PickupEvent {
  id: string; // pke_…
  athleteId: Id<"athlete">;
  eventId: Id<"event"> | null;
  outcome: "released" | "blocked";
  method: PickupMethod;
  /** Name of the collector, or the description given for an unknown person. */
  collectorName: string;
  authorisationId: string | null;
  code: string | null;
  verifiedBy: Id<"user">;
  at: Iso;
  reason: string;
}

function localDate(d: Date): IsoDate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
