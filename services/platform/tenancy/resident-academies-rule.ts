/*
 * Resident academies, "rent not hire" (ACA-1497, ADR 0077) — the owner's three-point rule
 * (20 Nov 2026), pure so the endpoints, the isolation test and a later booking path share it:
 *
 *   1. The host academy sees only the booking: the slot, the pitch and the resident academy's
 *      public name.
 *   2. Each academy keeps its own members. No member, guardian or athlete data crosses between
 *      academies.
 *   3. An athlete's record is shared with another academy only with that athlete's guardian's
 *      consent for that academy, recorded with who, when and the wording version.
 *
 * Nothing here reads a database or an Encore primitive.
 */

/** Which side of an agreement an academy's own row describes. */
export type ResidentRole = "host" | "resident";

/** invited → active (the resident accepts) | declined (the resident says no); either side ends. */
export type ResidentStatus = "invited" | "active" | "declined" | "ended";

export type ResidentAction = "accept" | "decline" | "end";

export const RESIDENT_STATUSES: readonly ResidentStatus[] = [
  "invited",
  "active",
  "declined",
  "ended",
];

/** Statuses an agreement can still move out of. */
export const OPEN_STATUSES: readonly ResidentStatus[] = ["invited", "active"];

/**
 * The next status for `action` taken by the academy on `role`, or null when that side can't take
 * it from `current`: only the resident accepts or declines an invitation; either side ends an
 * invitation or an active agreement; a declined or ended agreement never reopens (a new
 * invitation is a new agreement).
 */
export function nextResidentStatus(
  current: ResidentStatus,
  action: ResidentAction,
  role: ResidentRole,
): ResidentStatus | null {
  if (action === "accept") return role === "resident" && current === "invited" ? "active" : null;
  if (action === "decline") return role === "resident" && current === "invited" ? "declined" : null;
  return current === "invited" || current === "active" ? "ended" : null;
}

/** What the server knows about an academy from the registry, for an invitation. */
export interface ResidentAcademyFacts {
  tenantId: string;
  status: string;
  /** A sandbox copy of a live academy (`tenants.sandbox_of`). */
  sandbox: boolean;
  demo: boolean;
  dataRegion: string;
}

export type InviteProblem = "not_found" | "same_academy" | "other_region";

/**
 * Whether `host` may invite `resident`. An academy that isn't active, a sandbox, or a demo / live
 * mismatch answers `not_found` (no existence leak); the same academy and a different data region
 * (an academy's data stays in its own region, row 20.35) are named.
 */
export function inviteProblem(
  host: ResidentAcademyFacts,
  resident: ResidentAcademyFacts | null,
): InviteProblem | null {
  if (!resident || resident.status !== "active" || resident.sandbox || host.sandbox)
    return "not_found";
  if (resident.demo !== host.demo) return "not_found";
  if (resident.tenantId === host.tenantId) return "same_academy";
  if (resident.dataRegion !== host.dataRegion) return "other_region";
  return null;
}

// --- Rule 1: the host sees only the booking ------------------------------------------------

/** All the host academy is ever shown of a resident academy's booking. */
export interface HostBookingView {
  startsAt: string;
  endsAt: string;
  /** The pitch (the host's own space). */
  pitchId: string;
  pitchName: string;
  /** The resident academy's public name. */
  residentName: string;
}

export const HOST_BOOKING_FIELDS = [
  "startsAt",
  "endsAt",
  "pitchId",
  "pitchName",
  "residentName",
] as const satisfies readonly (keyof HostBookingView)[];

/**
 * The host's view of a booking: exactly the slot, the pitch and the resident's public name. Every
 * other field the booking carries (the resident's team, coach, athletes, counts, notes) is
 * dropped here, whatever the caller passes in.
 */
export function hostBookingView(b: HostBookingView & Record<string, unknown>): HostBookingView {
  return {
    startsAt: String(b.startsAt),
    endsAt: String(b.endsAt),
    pitchId: String(b.pitchId),
    pitchName: String(b.pitchName),
    residentName: String(b.residentName),
  };
}

// --- Rule 2: no member data crosses --------------------------------------------------------

/** Public id prefixes that name a member, a guardian, an athlete or another person. */
export const MEMBER_ID_PREFIXES = [
  "ath_",
  "usr_",
  "per_",
  "stf_",
  "mem_",
  "gst_",
  "psp_",
  "led_",
  "rgn_",
] as const;

/** Field names that hold a person's details. */
const PERSON_FIELDS =
  /^(?:email|phone|phoneNumber|mobile|dob|dateOfBirth|birthDate|firstName|lastName|fullName|displayName|preferredName|guardian|guardians|athlete|athletes|athleteId|athleteIds|userId|userIds|personId|members|medical|address)$/i;

/**
 * Where `value` (an answer about to reach the OTHER academy) carries member data: a member id
 * (`ath_…`, `usr_…`, …) anywhere in a string, or a field that holds a person's details. Paths of
 * every hit; empty when nothing crosses. Depth-limited (a booking is shallow).
 */
export function memberDataIn(value: unknown, path = "$", depth = 0): string[] {
  if (depth > 8 || value === null || value === undefined) return [];
  if (typeof value === "string")
    return MEMBER_ID_PREFIXES.some((p) => new RegExp(`(?:^|[^a-z])${p}[A-Za-z0-9]`).test(value))
      ? [path]
      : [];
  if (Array.isArray(value))
    return value.flatMap((v, i) => memberDataIn(v, `${path}[${i}]`, depth + 1));
  if (typeof value === "object")
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      PERSON_FIELDS.test(k) && v !== null && v !== undefined
        ? [`${path}.${k}`]
        : memberDataIn(v, `${path}.${k}`, depth + 1),
    );
  return [];
}

// --- Rule 3: an athlete's record crosses only with the guardian's consent for that academy --

/** The consent sentence's version; any change to `residentConsentText` bumps it. */
export const RESIDENT_CONSENT_VERSION = "2026-11-28.v1";

/** The sentence a guardian agrees to (the console shows the same words, translated). */
export const residentConsentText = (resident: string, host: string): string =>
  `I agree that my child's athlete record at ${resident} is shared with ${host}, where ${resident} ` +
  `trains as a resident academy. Only ${host} receives it, and I can withdraw this at any time.`;

/** One recorded consent: who, for which child and which academy, when, and the wording version. */
export interface ResidentRecordConsent {
  athleteId: string;
  guardianUserId: string;
  hostTenantId: string;
  textVersion: string;
  givenAt: string;
  withdrawnAt: string | null;
}

/** What a consent record is missing (who, when, the wording version, the child, the academy). */
export function consentRecordProblems(c: Partial<ResidentRecordConsent>): string[] {
  const out: string[] = [];
  if (!c.guardianUserId) out.push("who");
  if (!c.givenAt || Number.isNaN(Date.parse(c.givenAt))) out.push("when");
  if (!c.textVersion) out.push("wordingVersion");
  if (!c.athleteId) out.push("athlete");
  if (!c.hostTenantId) out.push("academy");
  return out;
}

export type ShareDecision =
  | { allowed: true; reason: "consented"; consent: ResidentRecordConsent }
  | {
      allowed: false;
      reason: "no_agreement" | "agreement_not_active" | "no_consent" | "withdrawn";
    };

/**
 * Whether the resident academy may share `athleteId`'s record with `hostTenantId` now: the two
 * academies' agreement is active AND the newest consent a guardian gave for THIS child and THIS
 * academy is a complete record that hasn't been withdrawn. A consent for another academy, or for
 * another child, never counts; neither does one given before a withdrawal.
 */
export function mayShareAthleteRecord(input: {
  athleteId: string;
  hostTenantId: string;
  agreementStatus: ResidentStatus | null;
  consents: readonly ResidentRecordConsent[];
}): ShareDecision {
  if (!input.agreementStatus) return { allowed: false, reason: "no_agreement" };
  if (input.agreementStatus !== "active") return { allowed: false, reason: "agreement_not_active" };
  const mine = input.consents
    .filter(
      (c) =>
        c.athleteId === input.athleteId &&
        c.hostTenantId === input.hostTenantId &&
        consentRecordProblems(c).length === 0,
    )
    .sort((p, q) => Date.parse(q.givenAt) - Date.parse(p.givenAt));
  const newest = mine[0];
  if (!newest) return { allowed: false, reason: "no_consent" };
  if (newest.withdrawnAt) return { allowed: false, reason: "withdrawn" };
  return { allowed: true, reason: "consented", consent: newest };
}
