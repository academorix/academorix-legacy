import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { AuditDraft } from "../../audit/functions/audit";

/*
 * The backend rules of the inspection spine that the second check left open (INSPECTION-WAVE-1 "Notes
 * from the second check", items 2 to 8; ACA-883, IN-22). CTO decision of 26 Nov, final: settle them
 * protectively. Pure: no store, no clock, no secret. The presence, handshake and visit endpoints call
 * these when they move into this service; nothing here widens what an official already reads.
 *
 *   1. Bound devices: reach never widens (`deviceInReach`, `mayDecideRebind`).
 *   2. Offline challenges: at most five single-use challenges per purpose in a visit pack, the pack is
 *      never cached (`offlineChallengePlan`, `VISIT_PACK_CACHEABLE`, `challengeRefusal`).
 *   3. Retention: coordinates (stamps, proposed places, help requests) are kept 12 months
 *      (`COORDINATE_RETENTION_MONTHS`, `coordinatesPurgeBefore`).
 *   4. Refusals: one code per family, so a refusal never says why (`challengeRefusal`,
 *      `HANDSHAKE_CODE_REFUSAL`); every handshake refusal is provisional until the authority settles it
 *      (`provisionalRefusal`, `settleRefusal`).
 *   5. `stampVisit.silent`: false unless the server's own visit is a mystery visit, a client hint never
 *      raises it, and a silent stamp is audited (`resolveStampSilent`, `silentStampAudit`).
 *   6. Public handshake tokens: 256 random bits, stored only as an HMAC-SHA256 under a server key
 *      (`newPublicHandshakeToken`, `publicTokenDigest`, `publicTokenMatches`).
 *   The seventh, default-deny principal guards, is route-guards.ts.
 */

// ---------------------------------------------------------------------------------------------------
// 1. Bound devices: reach never widens.

/** An official's reach, as the authority principal carries it (lib/auth-data.ts `AuthorityPrincipal`). */
export interface OfficialReach {
  userID: string;
  allReach: boolean;
  officeIDs: readonly string[];
  areaIDs: readonly string[];
  /** null = every sport. */
  sports: readonly string[] | null;
}

const within = (inner: readonly string[], outer: readonly string[]) =>
  inner.every((v) => outer.includes(v));

/**
 * Whether `caller` may read (and, with `mayDecideRebind`, act on) a device of `owner`. Always for the
 * caller's own devices. Otherwise only when the owner's whole reach lies inside the caller's: a
 * whole-jurisdiction caller sees everyone; a caller limited to offices or areas sees an official only
 * when every office, area and sport of that official is also the caller's. An official with no
 * office or area recorded (reach unknown) is seen by a whole-jurisdiction caller only. Areas are
 * compared by id, never by a wider area above them, so a regional reviewer never reaches another
 * office's inspector.
 */
export function deviceInReach(caller: OfficialReach, owner: OfficialReach): boolean {
  if (caller.userID === owner.userID) return true;
  if (caller.allReach) return true;
  if (owner.allReach) return false;
  if (owner.officeIDs.length === 0 && owner.areaIDs.length === 0) return false;
  if (!within(owner.officeIDs, caller.officeIDs)) return false;
  if (!within(owner.areaIDs, caller.areaIDs)) return false;
  if (caller.sports !== null) {
    if (owner.sports === null || !within(owner.sports, caller.sports)) return false;
  }
  return true;
}

/**
 * Whether `caller` may approve or decline a rebind of `owner`'s device: the server says the caller is
 * an approver (`approver`), the owner is in reach, and it is not the caller's own device (nobody
 * approves their own new key).
 */
export function mayDecideRebind(
  caller: OfficialReach,
  owner: OfficialReach,
  approver: boolean,
): boolean {
  return approver && caller.userID !== owner.userID && deviceInReach(caller, owner);
}

/** `listBoundDevices({ scope: "authority" })` keeps the devices in reach, never more. */
export function devicesInReach<D extends { owner: OfficialReach }>(
  caller: OfficialReach,
  devices: readonly D[],
): D[] {
  return devices.filter((d) => deviceInReach(caller, d.owner));
}

// ---------------------------------------------------------------------------------------------------
// 2. Offline challenges: at most five single-use challenges per purpose.

/** The contract's ChallengePurpose words (`@academorix/oversight-api`, contracts/presence.ts). */
export const CHALLENGE_PURPOSES = ["start", "evidence", "close", "handshake"] as const;
export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number];

/**
 * The purposes a visit pack carries challenges for. `handshake` needs the academy at the door and the
 * network, so it is issued online only (`issuePresenceChallenge`), never pre-issued.
 */
export const OFFLINE_CHALLENGE_PURPOSES: readonly ChallengePurpose[] = [
  "start",
  "evidence",
  "close",
];

export const MAX_OFFLINE_CHALLENGES_PER_PURPOSE = 5;

/** A pre-issued challenge lives a day at most: the pack is for the visit's day. */
export const OFFLINE_CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000;

/** The pack holds single-use secrets, so it is withheld from every cache (like `issuePresenceChallenge`). */
export const VISIT_PACK_CACHEABLE = false;

/**
 * How many challenges a pack gets per offline purpose: what was asked, at least one, at most five.
 * A purpose the pack may not carry (`handshake`, an unknown word) gets none.
 */
export function offlineChallengePlan(
  requested: Partial<Record<string, number>> = {},
): Record<ChallengePurpose, number> {
  const plan = { start: 0, evidence: 0, close: 0, handshake: 0 } as Record<
    ChallengePurpose,
    number
  >;
  for (const purpose of OFFLINE_CHALLENGE_PURPOSES) {
    const asked = requested[purpose];
    const n =
      typeof asked === "number" && Number.isFinite(asked)
        ? Math.trunc(asked)
        : MAX_OFFLINE_CHALLENGES_PER_PURPOSE;
    plan[purpose] = Math.min(MAX_OFFLINE_CHALLENGES_PER_PURPOSE, Math.max(1, n));
  }
  return plan;
}

/** 256 random bits, base64url: the bytes the device signs. */
export function newChallengeBytes(): string {
  return randomBytes(32).toString("base64url");
}

/** What the server keeps of a challenge: its SHA-256, never the bytes. */
export function challengeDigest(challenge: string): string {
  return createHash("sha256").update(challenge, "utf8").digest("hex");
}

/** A stored challenge, as the store reads it back. */
export interface StoredChallenge {
  purpose: ChallengePurpose;
  inspectionId: string;
  deviceId: string;
  expiresAt: string;
  usedAt: string | null;
}

/** The one refusal every unusable challenge answers (`failed_precondition`), whatever the cause. */
export const CHALLENGE_REFUSAL = "challenge_used";

/**
 * Whether a challenge may sign this stamp: null when it may, else `CHALLENGE_REFUSAL`. Unknown, used,
 * expired, for another purpose, another visit or another device all answer the same code, so a reply
 * never tells a caller which of them it was.
 */
export function challengeRefusal(
  stored: StoredChallenge | null,
  use: { purpose: ChallengePurpose; inspectionId: string; deviceId: string },
  now: Date,
): typeof CHALLENGE_REFUSAL | null {
  if (!stored) return CHALLENGE_REFUSAL;
  if (stored.usedAt !== null) return CHALLENGE_REFUSAL;
  if (stored.purpose !== use.purpose) return CHALLENGE_REFUSAL;
  if (stored.inspectionId !== use.inspectionId) return CHALLENGE_REFUSAL;
  if (stored.deviceId !== use.deviceId) return CHALLENGE_REFUSAL;
  const expires = Date.parse(stored.expiresAt);
  if (!Number.isFinite(expires) || expires <= now.getTime()) return CHALLENGE_REFUSAL;
  return null;
}

// ---------------------------------------------------------------------------------------------------
// 3. Retention: coordinates are kept 12 months.

/** Coordinates in stamps, `proposeVisitPlace` and `requestHelp` are kept 12 months, then purged. */
export const COORDINATE_RETENTION_MONTHS = 12;

/** The instant before which coordinates are purged: 12 calendar months before `now`, in UTC. */
export function coordinatesPurgeBefore(now: Date): Date {
  const d = new Date(now.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCFullYear(d.getUTCFullYear() - COORDINATE_RETENTION_MONTHS / 12);
  d.setUTCMonth(d.getUTCMonth() - (COORDINATE_RETENTION_MONTHS % 12));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** Whether coordinates recorded at `recordedAt` are past retention at `now`. */
export function coordinatesExpired(recordedAt: string, now: Date): boolean {
  const at = Date.parse(recordedAt);
  if (!Number.isFinite(at)) return true;
  return at < coordinatesPurgeBefore(now).getTime();
}

// ---------------------------------------------------------------------------------------------------
// 4. Refusals: uniform codes, provisional handshake refusals.

/**
 * The one answer to a handshake code that cannot be used: unknown, expired, consumed, or another
 * academy's. The academy's screen learns nothing about which.
 */
export const HANDSHAKE_CODE_REFUSAL = { code: "not_found", stable: "handshake_not_found" } as const;

/** The contract's HandshakeRefusalReason words. */
export const HANDSHAKE_REFUSAL_REASONS = [
  "not_expected",
  "cannot_verify",
  "no_one_available",
  "other",
] as const;
export type HandshakeRefusalReason = (typeof HANDSHAKE_REFUSAL_REASONS)[number];

export interface RecordedRefusal {
  reason: HandshakeRefusalReason;
  /** Every refusal starts provisional; only the authority settles it. Never `obstruction` on arrival. */
  recordedAs: "provisional" | "obstruction" | "cleared";
}

/**
 * How a refusal is recorded when the academy sends it: the same for every reason, `provisional`. An
 * academy that declines an unverified visitor at a children's venue is never counted as obstructing
 * on its word alone.
 */
export function provisionalRefusal(reason: HandshakeRefusalReason): RecordedRefusal {
  return { reason, recordedAs: "provisional" };
}

/**
 * The authority settles a provisional refusal once it has confirmed who the visitor was: `obstruction`
 * or `cleared`. A settled refusal is never settled again (corrections are a new decision); `null`
 * means the change is refused.
 */
export function settleRefusal(
  refusal: RecordedRefusal,
  outcome: "obstruction" | "cleared",
): RecordedRefusal | null {
  if (refusal.recordedAs !== "provisional") return null;
  return { reason: refusal.reason, recordedAs: outcome };
}

/**
 * The audit lines of a refusal: the academy's provisional refusal (written by the system, the academy
 * is not an official) and the authority's settlement (written by the official who settled it).
 */
export function refusalAudit(input: {
  academyRef: string;
  settledBy?: { userId: string; role: string; outcome: "obstruction" | "cleared" };
}): AuditDraft {
  if (!input.settledBy)
    return {
      actor: { kind: "system" },
      kind: "inspection",
      what: { key: "oversight.audit.text.handshake_refused_provisional", params: {} },
      academy: { kind: "one", academyRef: input.academyRef },
    };
  const { userId, role, outcome } = input.settledBy;
  return {
    actor: { kind: "official", userId, role },
    kind: "decision",
    what: { key: "oversight.audit.text.handshake_refusal_settled", params: { outcome } },
    academy: { kind: "one", academyRef: input.academyRef },
  };
}

// ---------------------------------------------------------------------------------------------------
// 5. `stampVisit.silent`: default false, derived by the server, audited.

/**
 * The stamp's real `silent`: true only when the server's own visit is a mystery visit. The client's
 * `silent` is a hint and never raises it; `hintIgnored` says the hint disagreed (it is audited).
 */
export function resolveStampSilent(input: { hint?: boolean; visitIsMystery?: boolean }): {
  silent: boolean;
  hintIgnored: boolean;
} {
  const silent = input.visitIsMystery === true;
  const hintIgnored = input.hint !== undefined && input.hint !== silent;
  return { silent, hintIgnored };
}

/**
 * The audit line for a silent stamp, or for a hint the server ignored; null for an ordinary stamp.
 * The academy is `hidden` (a mystery visit names no academy in the log before it is revealed).
 */
export function silentStampAudit(input: {
  actor: { userId: string; role: string };
  stampId: string;
  silent: boolean;
  hintIgnored: boolean;
}): AuditDraft | null {
  if (!input.silent && !input.hintIgnored) return null;
  return {
    actor: { kind: "official", userId: input.actor.userId, role: input.actor.role },
    kind: "inspection",
    what: { key: "oversight.audit.text.stamp_silent", params: { stamp: input.stampId } },
    detail: input.hintIgnored
      ? { key: "oversight.audit.text.stamp_silent_hint_ignored", params: {} }
      : null,
    academy: { kind: "hidden" },
    reference: null,
  };
}

// ---------------------------------------------------------------------------------------------------
// 6. Public handshake tokens: 256 random bits, HMAC-stored.

/** Bytes of randomness in a public token (256 bits). */
export const PUBLIC_TOKEN_BYTES = 32;
const PUBLIC_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A new public token for the academy's handshake page: 256 random bits, base64url (43 characters). */
export function newPublicHandshakeToken(): string {
  return randomBytes(PUBLIC_TOKEN_BYTES).toString("base64url");
}

/** Whether a string has the shape of a public token (checked before any lookup). */
export const isPublicTokenShape = (token: string): boolean => PUBLIC_TOKEN.test(token);

/**
 * What the server stores of a public token: HMAC-SHA256 under a server-held key, bound to the
 * handshake, hex. The token itself is never stored, logged or cached.
 */
export function publicTokenDigest(key: string, handshakeId: string, token: string): string {
  if (key.length < 32) throw new Error("the public token key is too short");
  return createHmac("sha256", key).update(`${handshakeId}\n${token}`, "utf8").digest("hex");
}

/** Constant-time check of a presented token against the stored digest. */
export function publicTokenMatches(
  key: string,
  handshakeId: string,
  token: string,
  storedDigest: string,
): boolean {
  if (!isPublicTokenShape(token)) return false;
  const got = Buffer.from(publicTokenDigest(key, handshakeId, token), "hex");
  const want = Buffer.from(storedDigest, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}
