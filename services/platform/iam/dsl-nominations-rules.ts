/**
 * @file dsl-nominations-rules.ts
 * @description The rules of naming the safeguarding lead (ACA-2881), pure so each one is tested
 * on its own. An owner or admin asks ANOTHER active staff member to be the academy's designated
 * safeguarding lead (the restricted `dsl` role); the role is given only when that person accepts.
 * The person asking never gains a safeguarding permission, and the role never travels back to
 * someone it came from:
 *
 *   self          the nominee is the person asking.
 *   round trip    the nominee is upstream of the person asking: they asked the person asking
 *                 (in any offer, open or closed), or asked someone who asked them, and so on up the
 *                 chain of who asked whom (`isUpstream`). "A asks B, then B asks A" is refused, and
 *                 so is "A asks B, B asks C, C asks A". Also refused: the nominee has an open offer
 *                 of their own out (they are a pending nominator), whoever they asked.
 *   open offer    the academy already has an open offer: cancel it first (one at a time).
 *
 * The same round-trip rule guards a direct `dsl` grant through iam (`createGrant`, endpoints.ts): a
 * lead who also manages access can't give the role back up the chain either.
 *
 * Out of scope (an open owner question): a one-person academy whose owner is the only adult. No
 * path here lets anyone name themself.
 *
 * Purpose: the pure rules (self, round trip, one open offer, expiry, active staff, already a lead).
 * Boundary: no database, client or Encore import, so every rule is tested on its own.
 * Runtime: any (iam service and vitest).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c).
 */

/** The restricted role a nominee receives on acceptance. */
export const DSL_ROLE = "dsl";

/** How long an offer stays open. */
export const NOMINATION_DAYS = 7;

const DAY_MS = 86_400_000;

/** How far up the chain of who asked whom the round-trip rule walks (cycles are cut anyway). */
export const LINEAGE_MAX_DEPTH = 64;

/** What an offer is now. `expired`: still `pending` in storage, past its end. */
export type NominationStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

/** One offer, as the rules read it (public user ids). */
export interface NominationFact {
  id: string;
  nominatedBy: string;
  nomineeUserId: string;
  status: NominationStatus;
  expiresAt: Date;
}

/** Why a nomination is refused, or null when it may go ahead. */
export type NominationRefusal = "self" | "round_trip" | "pending_exists";

/** When an offer made at `createdAt` ends. */
export function expiresAtFrom(createdAt: Date): Date {
  return new Date(createdAt.getTime() + NOMINATION_DAYS * DAY_MS);
}

/** An offer's status at `now`: a pending one past its end is expired. */
export function effectiveStatus(
  n: Pick<NominationFact, "status" | "expiresAt">,
  now: Date,
): NominationStatus {
  return n.status === "pending" && n.expiresAt.getTime() <= now.getTime() ? "expired" : n.status;
}

/** True while the offer can still be accepted, declined or cancelled. */
export const isOpen = (n: Pick<NominationFact, "status" | "expiresAt">, now: Date): boolean =>
  effectiveStatus(n, now) === "pending";

/**
 * Whether `candidate` is upstream of `user`: walking back from `user` through every offer that
 * named someone (whatever became of it), from the person asked to the person who asked, `candidate`
 * is reached. Cycles and depth are bounded.
 */
export function isUpstream(
  candidate: string,
  user: string,
  nominations: readonly Pick<NominationFact, "nominatedBy" | "nomineeUserId">[],
): boolean {
  const askedBy = new Map<string, string[]>();
  for (const n of nominations) {
    const list = askedBy.get(n.nomineeUserId);
    if (list) list.push(n.nominatedBy);
    else askedBy.set(n.nomineeUserId, [n.nominatedBy]);
  }
  const seen = new Set<string>([user]);
  let level = [user];
  for (let depth = 0; depth < LINEAGE_MAX_DEPTH && level.length > 0; depth++) {
    const next: string[] = [];
    for (const u of level)
      for (const by of askedBy.get(u) ?? []) {
        if (by === candidate) return true;
        if (!seen.has(by)) {
          seen.add(by);
          next.push(by);
        }
      }
    level = next;
  }
  return false;
}

/**
 * Whether giving the safeguarding lead role to `subject` would send it back up the chain to
 * someone it came from, as `giver`: the subject is upstream of the giver, or has an open offer of
 * their own out. Used by the nomination and by a direct `dsl` grant alike.
 */
export function isRoundTrip(input: {
  giver: string;
  subject: string;
  nominations: readonly NominationFact[];
  now: Date;
}): boolean {
  const pendingNominator = input.nominations.some(
    (n) => n.nominatedBy === input.subject && isOpen(n, input.now),
  );
  return pendingNominator || isUpstream(input.subject, input.giver, input.nominations);
}

/**
 * Why `nominator` may not ask `nominee` now, or null. Checked in this order: self, round trip,
 * an open offer already in the academy.
 */
export function nominationRefusal(input: {
  nominator: string;
  nominee: string;
  nominations: readonly NominationFact[];
  now: Date;
}): NominationRefusal | null {
  if (input.nominator === input.nominee) return "self";
  if (
    isRoundTrip({
      giver: input.nominator,
      subject: input.nominee,
      nominations: input.nominations,
      now: input.now,
    })
  )
    return "round_trip";
  if (input.nominations.some((n) => isOpen(n, input.now))) return "pending_exists";
  return null;
}

/** A grant, as the staff check reads it. */
export interface GrantFact {
  role: string | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

/** Roles that are a family, not staff (as `isStaffRole` in founder.ts and lib/staff-role.ts). */
const FAMILY_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

/** A grant in force at `now` (started, not ended, not revoked). */
export const inForce = (g: GrantFact, now: Date): boolean =>
  !g.revokedAt &&
  (!g.startsAt || g.startsAt.getTime() <= now.getTime()) &&
  (!g.expiresAt || g.expiresAt.getTime() > now.getTime());

/** An active staff member: holds a staff role (not a family role) in force in the academy. */
export function isActiveStaff(grants: readonly GrantFact[], now: Date): boolean {
  return grants.some((g) => !!g.role && !FAMILY_ROLES.has(g.role) && inForce(g, now));
}

/** Already a safeguarding lead: holds the `dsl` role in force. */
export function holdsDslRole(grants: readonly GrantFact[], now: Date): boolean {
  return grants.some((g) => g.role === DSL_ROLE && inForce(g, now));
}
