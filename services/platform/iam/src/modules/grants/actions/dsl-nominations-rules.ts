/**
 * @file dsl-nominations-rules.ts
 * @description The rules of naming the safeguarding lead (ACA-2881) and of giving the role at all
 * (ACA-2885 hardening), pure so each one is tested on its own. An owner or admin asks ANOTHER
 * active staff member to be the academy's designated safeguarding lead (the restricted `dsl`
 * role); the role is given only when that person accepts. The person asking never gains a
 * safeguarding permission, and the role never travels back to someone it came from:
 *
 *   self          the nominee is the person asking.
 *   round trip    the nominee is upstream of the person asking: walking back from the person
 *                 asking through every link of who handed the role to whom, they are reached
 *                 (`isUpstream`). A link is an offer (the asker to the person asked, open or
 *                 closed) or, since ACA-2885, a `dsl` grant given directly (its giver to its
 *                 holder, revoked or not): so "A asks B, B gives C dsl, C gives A dsl" is refused
 *                 like "A asks B, B asks A". Also refused: the nominee has an open offer of their
 *                 own out (they are a pending nominator), whoever they asked.
 *   open offer    the academy already has an open offer for that position (lead or deputy), or
 *                 the person is already asked in another open offer: cancel it first.
 *   90 days       (ACA-2885) any `dsl` grant, through iam or through an acceptance, to someone who
 *                 asked anyone to be the lead or cancelled a request in the last 90 days needs a
 *                 DIFFERENT academy-wide owner to confirm it first: never the person giving it,
 *                 the person receiving it, nor whoever asked them (`excludedConfirmers`). A
 *                 confirmation is for one grantee, one giver and one path, used once, 7 days.
 *                 Anyone else joining the rota is not affected. Since ACA-2894 an owner one of
 *                 those people made in the last 90 days is not a different owner either
 *                 (`selfMadeOwners`, behind the `iam.ownerRank` flag).
 *
 * The same round-trip rule guards a direct `dsl` grant through iam (`createGrant`, endpoints.ts): a
 * lead who also manages access can't give the role back up the chain either. Candidates
 * (`eligibleCandidates`) are active members of the academy (identity's membership, ACA-2885) who
 * hold a staff role in force; notices go to academy-wide owners and admins only (`academyWide`).
 *
 * ACA-2886 (the drawer's section C items):
 *   deputy        a request is for the lead or the deputy (`DslPosition`). Both accept the same way
 *                 and receive the same `dsl` grant: the deputy covers when the lead is away, so they
 *                 need the same access, and a second restricted role would split the rota. The
 *                 position is a marker on the request; who holds each one is `currentHolder`.
 *   training      only staff with in-date safeguarding training (a verified `safeguarding_training`
 *                 credential, valid or expiring, from care/safety) are offered, asked or accepted;
 *                 everyone else is shown with why (`trainingExclusion`, `splitByTraining`).
 *   change        a new request for a position replaces its current holder only when the new person
 *                 accepts: the acceptance revokes the grant the holder's own accepted request gave
 *                 (`replacedGrant`); until then the holder stays.
 *
 * Out of scope (an open owner question): a one-person academy whose owner is the only adult. No
 * path here lets anyone name themself.
 *
 * ACA-2885 s2 (owner ruling 30 Nov): in an academy with exactly ONE academy-wide owner there is no
 * different owner to ask, so an Academorix Ops operator confirms instead (`opsConfirmRefusal`;
 * endpoint dsl-ops-confirm.ts). Never someone in the grant or an owner of the academy, never with
 * two or more owners (the different-owner rule stays), and the confirmation is usable only while the
 * academy still has one owner and the operator is still on the roster (`usableConfirmation`'s
 * `opsConfirmers`).
 *
 * ACA-2910 (from the ACA-2885 b3 verify): a lead or deputy is an academy-wide, unconditioned `dsl`
 * grant in force (`isDslHolderGrant`); a conditioned or branch one never counts as a holder. And a
 * restricted grant's conditions change only with the right to give it, never to widen it
 * (`conditionChangeRefusal`, iam's `updateGrant`).
 *
 * Purpose: the pure rules (self, round trip, one open offer per position, expiry, active staff,
 * already a lead, the 90-day confirmation, more time on a grant (B2), candidates, notice
 * recipients, the deputy, the training filter, replacing a holder, who counts as a holder and
 * changing a restricted grant's conditions).
 * Boundary: no database, client or Encore import, so every rule is tested on its own.
 * Runtime: any (iam service and vitest).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c); ACA-2885 (hardening);
 * ACA-2886 (deputy, training filter, Change); ACA-2910 (holders, condition changes).
 */

import {
  isSafeguardingLeadGrant,
  SAFEGUARDING_LEAD_ROLE,
  type SafeguardingScopeNode,
} from "@academorix/iam";

/** The restricted role a nominee receives on acceptance (the shared lead rule's role, ACA-3088). */
export const DSL_ROLE = SAFEGUARDING_LEAD_ROLE;

/** How long an offer stays open. */
export const NOMINATION_DAYS = 7;

const DAY_MS = 86_400_000;

/** How far up the chain of who asked whom the round-trip rule walks (cycles are cut anyway). */
export const LINEAGE_MAX_DEPTH = 64;

/** What an offer is now. `expired`: still `pending` in storage, past its end. */
export type NominationStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

/** Which seat a request is for (ACA-2886): the safeguarding lead, or the deputy who covers. */
export type DslPosition = "lead" | "deputy";

/** Every position, lead first. */
export const DSL_POSITIONS: readonly DslPosition[] = ["lead", "deputy"];

/** One offer, as the rules read it (public user ids). */
export interface NominationFact {
  id: string;
  nominatedBy: string;
  nomineeUserId: string;
  /** The seat asked for (ACA-2886; every request before it was for the lead). */
  position: DslPosition;
  /** The `dsl` grant its acceptance gave (`grant_…`), or null. */
  grantId: string | null;
  status: NominationStatus;
  createdAt: Date;
  expiresAt: Date;
  /** Who accepted, declined or cancelled it (null while open or when it ran out). */
  decidedBy: string | null;
  decidedAt: Date | null;
}

/** A `dsl` grant someone gave someone directly (revoked ones too: history), as the lineage reads it. */
export interface DslGrantEdge {
  /** Who gave it (the grant's `created_by`). */
  givenBy: string;
  /** Who held it. */
  subject: string;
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
 * Every link of who handed the role to whom: each offer (the asker to the person asked) and each
 * `dsl` grant given directly (its giver to its holder). A link from someone to themself is no link.
 */
export function lineageLinks(
  nominations: readonly Pick<NominationFact, "nominatedBy" | "nomineeUserId">[],
  dslGrants: readonly DslGrantEdge[],
): Pick<NominationFact, "nominatedBy" | "nomineeUserId">[] {
  return [
    ...nominations.map((n) => ({ nominatedBy: n.nominatedBy, nomineeUserId: n.nomineeUserId })),
    ...dslGrants
      .filter((g) => g.givenBy !== g.subject)
      .map((g) => ({ nominatedBy: g.givenBy, nomineeUserId: g.subject })),
  ];
}

/**
 * Whether giving the safeguarding lead role to `subject` would send it back up the chain to
 * someone it came from, as `giver`: the subject is upstream of the giver (through offers and
 * direct `dsl` grants alike), or has an open offer of their own out. Used by the nomination and by
 * a direct `dsl` grant alike.
 */
export function isRoundTrip(input: {
  giver: string;
  subject: string;
  nominations: readonly NominationFact[];
  dslGrants: readonly DslGrantEdge[];
  now: Date;
}): boolean {
  const pendingNominator = input.nominations.some(
    (n) => n.nominatedBy === input.subject && isOpen(n, input.now),
  );
  return (
    pendingNominator ||
    isUpstream(input.subject, input.giver, lineageLinks(input.nominations, input.dslGrants))
  );
}

/**
 * Why `nominator` may not ask `nominee` for `position` now, or null. Checked in this order: self,
 * round trip, an open offer already waiting for that position or for that person (ACA-2886: a lead
 * and a deputy request may wait side by side, never two for one seat or one person).
 */
export function nominationRefusal(input: {
  nominator: string;
  nominee: string;
  /** The seat asked for; the lead when not said (every request before ACA-2886). */
  position?: DslPosition;
  nominations: readonly NominationFact[];
  dslGrants: readonly DslGrantEdge[];
  now: Date;
}): NominationRefusal | null {
  if (input.nominator === input.nominee) return "self";
  if (
    isRoundTrip({
      giver: input.nominator,
      subject: input.nominee,
      nominations: input.nominations,
      dslGrants: input.dslGrants,
      now: input.now,
    })
  )
    return "round_trip";
  const position = input.position ?? "lead";
  if (
    input.nominations.some(
      (n) => isOpen(n, input.now) && (n.position === position || n.nomineeUserId === input.nominee),
    )
  )
    return "pending_exists";
  return null;
}

/** A grant, as the staff and lead checks read it. */
export interface GrantFact {
  role: string | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  /** The node the grant sits on (ltree path). */
  scopePath: string;
  /** The grant's own conditions (`own-records` …); a conditioned grant is never academy-wide. */
  conditions: readonly string[];
}

/** Roles that are a family, not staff (as `isStaffRole` in founder.ts and lib/staff-role.ts). */
const FAMILY_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

/** A grant in force at `now` (started, not ended, not revoked). */
export const inForce = (
  g: Pick<GrantFact, "startsAt" | "expiresAt" | "revokedAt">,
  now: Date,
): boolean =>
  !g.revokedAt &&
  (!g.startsAt || g.startsAt.getTime() <= now.getTime()) &&
  (!g.expiresAt || g.expiresAt.getTime() > now.getTime());

/** An active staff member: holds a staff role (not a family role) in force in the academy. */
export function isActiveStaff(grants: readonly GrantFact[], now: Date): boolean {
  return grants.some((g) => !!g.role && !FAMILY_ROLES.has(g.role) && inForce(g, now));
}

/**
 * A grant that makes its holder a safeguarding lead or deputy for `node` (ACA-2910, ACA-3088): the
 * `dsl` role, in force, its node covering `node` (iam's scope subtree), every condition holding by
 * iam's own evaluator. The drawer and the accept path ask the academy-wide question, so they pass the
 * academy root: there a branch or conditioned `dsl` grant is never a holder (it can't stand in for
 * the lead, never blocks naming that person "already a lead", never makes an acceptance give
 * nothing, never counts in the drawer's holders). The rota asks at each grant's own node, so a branch
 * lead is on it for their branch (`isRotaLeadGrant`).
 *
 * ACA-3088: this is the shared lead rule (`isSafeguardingLeadGrant`, @academorix/iam), the same
 * function safety decides with (`holdsDslNow`, case access, routing), so iam and safety can never
 * disagree. Never re-implement it here.
 */
export const isDslHolderGrant = (g: GrantFact, node: SafeguardingScopeNode, now: Date): boolean =>
  isSafeguardingLeadGrant(g, node, now);

/** A grant that puts its holder on the rota: a lead at its own node (ACA-3088). */
export const isRotaLeadGrant = (g: GrantFact, now: Date): boolean =>
  isDslHolderGrant(g, { scopePath: g.scopePath }, now);

/** Already the academy's safeguarding lead: a `dsl` grant leading the academy root, in force. */
export function holdsDslRole(grants: readonly GrantFact[], rootPath: string, now: Date): boolean {
  return grants.some((g) => isDslHolderGrant(g, { scopePath: rootPath }, now));
}

// --- ACA-2910: changing the conditions of a restricted grant ------------------------------------

/** Why a change to a restricted grant's conditions is refused (both answer `iam_you_cannot_give`). */
export type ConditionChangeRefusal =
  /** The caller does not hold, at the grant's node, a restricted permission the grant gives. */
  | { kind: "unheld"; permission: string }
  /** The change removes a condition: the grant would reach further than it was given. */
  | { kind: "widened"; permission: string };

/** Two condition lists name the same conditions (order and repeats ignored). */
const sameConditions = (a: readonly string[], b: readonly string[]): boolean => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((c) => y.has(c));
};

/**
 * Whether a change to a grant's conditions may go ahead (ACA-2910, from the ACA-2885 b3 verify).
 * `conferred` is what the grant gives once its own conditions are set aside (`restrictedConferred`,
 * grants.ts): for a `dsl`, `owner`, `admin` or `medical` grant, changing its conditions needs the
 * same right as giving it (rank-bounded granting, as `unheldConferred` for a new grant), so someone
 * who does not hold those permissions at the grant's node can't swap `own-records` for `own-teams`
 * on it. And no one widens it: the conditions of a grant are all required at once, so removing one
 * (alone, or swapped for another) lets it reach further than it was given, without who may give it,
 * the round-trip and the 90-day rules; that is refused for a holder too (revoke it and give a new
 * grant). Adding a condition (narrowing) stays allowed to a holder. Unchanged conditions, or a grant
 * that confers nothing restricted, are never refused here. The authority answers first.
 */
export function conditionChangeRefusal<P extends string>(input: {
  conferred: readonly P[];
  before: readonly string[];
  after: readonly string[];
  giverHolds: (permission: P) => boolean;
}): ConditionChangeRefusal | null {
  const [first] = input.conferred;
  if (first === undefined || sameConditions(input.before, input.after)) return null;
  const unheld = unheldConferred(input.conferred, input.giverHolds);
  if (unheld) return { kind: "unheld", permission: unheld };
  const kept = new Set(input.after);
  if (input.before.some((c) => !kept.has(c))) return { kind: "widened", permission: first };
  return null;
}

// --- ACA-2885: the 90-day confirmation ---------------------------------------------------------

/** How far back asking or cancelling makes a `dsl` grant need another owner's confirmation. */
export const CONFIRM_WINDOW_DAYS = 90;

/** How long a confirmation request (asked for, or given) stays usable. */
export const CONFIRMATION_DAYS = 7;

/** When a confirmation request made at `createdAt` ends. */
export function confirmationExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + CONFIRMATION_DAYS * DAY_MS);
}

/**
 * Whether `user` asked anyone to be the safeguarding lead, or cancelled a request, in the last 90
 * days (strictly inside the window: exactly 90 days ago no longer counts). Any outcome of the
 * offer they made counts; a cancel counts by who cancelled it.
 */
export function recentlyNominatedOrCancelled(
  user: string,
  nominations: readonly NominationFact[],
  now: Date,
): boolean {
  const since = now.getTime() - CONFIRM_WINDOW_DAYS * DAY_MS;
  return nominations.some(
    (n) =>
      (n.nominatedBy === user && n.createdAt.getTime() > since) ||
      (n.status === "cancelled" &&
        n.decidedBy === user &&
        n.decidedAt !== null &&
        n.decidedAt.getTime() > since),
  );
}

/** Which way the `dsl` grant is being given. */
export type ConfirmationVia = "grant" | "nomination";

/** requested: refused, waiting for an owner; confirmed: an owner confirmed it; used: spent. */
export type ConfirmationStatus = "requested" | "confirmed" | "used";

/** One confirmation request, as the rules read it (public ids). */
export interface ConfirmationFact {
  id: string;
  /** Who would receive the role. */
  subject: string;
  /** Who gives it: the `createGrant` caller, or the person who asked (an acceptance). */
  grantor: string;
  via: ConfirmationVia;
  /** The offer being accepted (`via: "nomination"`), else null. */
  nominationId: string | null;
  status: ConfirmationStatus;
  expiresAt: Date;
  confirmedBy: string | null;
}

/** True while a request can still be confirmed or used (not spent, not run out). */
export const confirmationOpen = (c: Pick<ConfirmationFact, "status" | "expiresAt">, now: Date) =>
  c.status !== "used" && c.expiresAt.getTime() > now.getTime();

/**
 * The people in a `dsl` grant, who may never confirm it: the person giving it, the person receiving
 * it, the person who asked them (the offer being accepted), and anyone who asked them in the window.
 */
export function partyConfirmers(input: {
  subject: string;
  grantor: string;
  nominator: string | null;
  nominations: readonly NominationFact[];
  now: Date;
}): Set<string> {
  const since = input.now.getTime() - CONFIRM_WINDOW_DAYS * DAY_MS;
  const out = new Set<string>([input.subject, input.grantor]);
  if (input.nominator) out.add(input.nominator);
  for (const n of input.nominations)
    if (n.nomineeUserId === input.subject && n.createdAt.getTime() > since) out.add(n.nominatedBy);
  return out;
}

/**
 * An academy-wide `owner` grant with who gave it and when (ACA-2894): the self-made owner rule
 * reads where an owner's rank came from. `createdBy` is null for a grant no member gave (the
 * founder's own, an organization's).
 */
export interface OwnerGrantFact extends HeldGrantFact {
  createdBy: string | null;
  createdAt: Date;
}

/**
 * Owners made by one of `makers` in the last 90 days (ACA-2894): an owner whose every academy-wide
 * `owner` grant in force was given by one of them, strictly inside the window, is not a different
 * owner. Applied until nothing changes, so an owner made by such an owner is not one either (the
 * chain "A makes B owner, B makes C owner, C confirms A's grant" closes too). An owner who also holds
 * an owner grant from anyone else, or one given 90 days ago or more, or by no member, still counts.
 * Only academy-wide owner grants in force are read (`academyWide`'s test); others never make an
 * owner.
 */
export function selfMadeOwners(input: {
  makers: ReadonlySet<string>;
  ownerGrants: readonly OwnerGrantFact[];
  rootPath: string;
  now: Date;
}): Set<string> {
  const since = input.now.getTime() - CONFIRM_WINDOW_DAYS * DAY_MS;
  const byOwner = new Map<string, OwnerGrantFact[]>();
  for (const g of input.ownerGrants)
    if (
      g.role === "owner" &&
      g.scopePath === input.rootPath &&
      g.conditions.length === 0 &&
      inForce(g, input.now)
    )
      byOwner.set(g.userId, [...(byOwner.get(g.userId) ?? []), g]);
  const tainted = new Set(input.makers);
  const out = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const [owner, grants] of byOwner) {
      if (tainted.has(owner)) continue;
      const made = grants.every(
        (g) => g.createdBy !== null && tainted.has(g.createdBy) && g.createdAt.getTime() > since,
      );
      if (made) {
        tainted.add(owner);
        out.add(owner);
        changed = true;
      }
    }
  }
  return out;
}

/**
 * Who may never confirm a `dsl` grant to `subject`: the people in it (`partyConfirmers`) and, since
 * ACA-2894, any owner one of them made in the last 90 days (`selfMadeOwners`). `ownerGrants` is
 * empty while the `iam.ownerRank` flag is off (the caller reads it).
 */
export function excludedConfirmers(input: {
  subject: string;
  grantor: string;
  nominator: string | null;
  nominations: readonly NominationFact[];
  ownerGrants: readonly OwnerGrantFact[];
  rootPath: string;
  now: Date;
}): Set<string> {
  const parties = partyConfirmers(input);
  return new Set([...parties, ...selfMadeOwners({ ...input, makers: parties })]);
}

/** Why `confirmer` may not confirm `c` now, or null. */
export type ConfirmRefusal = "closed" | "not_owner" | "excluded";

/**
 * Whether `confirmer` may confirm at all, whatever the request's state: an academy-wide owner now,
 * and not one of the excluded people.
 */
export function confirmerRefusal(input: {
  confirmer: string;
  owners: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
}): Exclude<ConfirmRefusal, "closed"> | null {
  if (!input.owners.has(input.confirmer)) return "not_owner";
  if (input.excluded.has(input.confirmer)) return "excluded";
  return null;
}

/**
 * Checked in this order: the request is still waiting (not confirmed, used or run out); the
 * confirmer is an academy-wide owner now; the confirmer is not one of the excluded people.
 */
export function confirmRefusal(input: {
  confirmer: string;
  confirmation: Pick<ConfirmationFact, "status" | "expiresAt">;
  owners: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  now: Date;
}): ConfirmRefusal | null {
  if (input.confirmation.status !== "requested" || !confirmationOpen(input.confirmation, input.now))
    return "closed";
  return confirmerRefusal(input);
}

/**
 * The confirmation that lets this grant go ahead, or null: confirmed, not spent or run out, for
 * this grantee, this giver and this path (and this offer), confirmed by someone who is still an
 * academy-wide owner and is not excluded.
 */
export function usableConfirmation(input: {
  confirmations: readonly ConfirmationFact[];
  subject: string;
  grantor: string;
  via: ConfirmationVia;
  nominationId: string | null;
  owners: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  /**
   * ACA-2885 s2: confirmers who are Academorix Ops operators on the roster now (read by the caller
   * only for confirmers who are not owners). Their confirmation counts only while the academy has
   * exactly one owner; absent or empty, only an owner's counts.
   */
  opsConfirmers?: ReadonlySet<string>;
  now: Date;
}): ConfirmationFact | null {
  return (
    input.confirmations.find(
      (c) =>
        c.status === "confirmed" &&
        confirmationOpen(c, input.now) &&
        c.subject === input.subject &&
        c.grantor === input.grantor &&
        c.via === input.via &&
        (input.via !== "nomination" || c.nominationId === input.nominationId) &&
        c.confirmedBy !== null &&
        confirmerCounts(c.confirmedBy, input.owners, input.opsConfirmers) &&
        !input.excluded.has(c.confirmedBy),
    ) ?? null
  );
}

/**
 * Whether a confirmation by `confirmedBy` still counts: an academy-wide owner now, or (ACA-2885 s2)
 * an Ops operator on the roster while the academy has exactly one owner, who is not that owner.
 */
export function confirmerCounts(
  confirmedBy: string,
  owners: ReadonlySet<string>,
  opsConfirmers: ReadonlySet<string> | undefined,
): boolean {
  if (owners.has(confirmedBy)) return true;
  return owners.size === 1 && (opsConfirmers?.has(confirmedBy) ?? false);
}

// --- ACA-2885 s2 (owner ruling 30 Nov): Academorix Ops confirms in a one-owner academy ----------

/** Why an Ops operator may not confirm a request now, or null. */
export type OpsConfirmRefusal = "in_grant" | "not_single_owner" | "closed";

/** A request as the Ops rule reads it (`requestedBy`: who was refused). */
export type OpsConfirmationFact = Pick<
  ConfirmationFact,
  "status" | "expiresAt" | "subject" | "grantor"
> & { requestedBy: string };

/**
 * An Academorix Ops operator confirms a waiting `dsl` grant only in an academy with exactly ONE
 * academy-wide owner (there is no different owner to ask). Checked in this order:
 *
 *   in_grant          the operator is the grantee, the giver, the person refused, someone excluded
 *                     (whoever asked them, a self-made owner) or an owner of the academy: the owner
 *                     never confirms their own change, whatever hat they wear;
 *   not_single_owner  the academy has no owner, or two or more: the different-owner rule stays and
 *                     Ops can't confirm there;
 *   closed            the request is no longer waiting (confirmed, used or run out).
 *
 * Who may act as an operator (roster, step-up, reason) is checked before this, by the endpoint.
 */
export function opsConfirmRefusal(input: {
  operator: string;
  confirmation: OpsConfirmationFact;
  owners: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  now: Date;
}): OpsConfirmRefusal | null {
  const c = input.confirmation;
  if (
    input.operator === c.subject ||
    input.operator === c.grantor ||
    input.operator === c.requestedBy ||
    input.excluded.has(input.operator) ||
    input.owners.has(input.operator)
  )
    return "in_grant";
  if (input.owners.size !== 1) return "not_single_owner";
  if (c.status !== "requested" || !confirmationOpen(c, input.now)) return "closed";
  return null;
}

/** Why the operator gate refuses an Ops confirmation, or null (ACA-2885 s2). */
export type OpsGateRefusal = "not_operator" | "step_up" | "reason";

/**
 * The operator gate of an Ops confirmation, in this order (dsl-ops-gate.ts throws the matching
 * refusal): an Academorix Ops operator in their own session, never under support access
 * (`not_operator`: answered as not found); a second factor proved in the step-up window (`step_up`,
 * the shared operator rule, ACA-2707); a typed reason within `reasonMin`..`reasonMax` characters once
 * trimmed (`reason`). `freshFactor` is lib/step-up.ts `hasFreshSecondFactor`, read by the caller.
 */
export function opsGateRefusal(input: {
  operator: boolean;
  underSupport: boolean;
  freshFactor: boolean;
  reason: string | null | undefined;
  reasonMin: number;
  reasonMax: number;
}): OpsGateRefusal | null {
  if (!input.operator || input.underSupport) return "not_operator";
  if (!input.freshFactor) return "step_up";
  const r = (input.reason ?? "").trim();
  if (r.length < input.reasonMin || r.length > input.reasonMax) return "reason";
  return null;
}

/**
 * The confirmers of `confirmations` an Ops roster read must settle (ACA-2885 s2): confirmed, still
 * open, by someone who is not an owner, in an academy with exactly one owner. Empty: no roster read.
 */
export function opsConfirmerCandidates(
  confirmations: readonly ConfirmationFact[],
  owners: ReadonlySet<string>,
  now: Date,
): string[] {
  if (owners.size !== 1) return [];
  const out = new Set<string>();
  for (const c of confirmations)
    if (
      c.status === "confirmed" &&
      confirmationOpen(c, now) &&
      c.confirmedBy !== null &&
      !owners.has(c.confirmedBy)
    )
      out.add(c.confirmedBy);
  return [...out];
}

/** A request still waiting for an owner for the same grantee, giver and path (reused, not doubled). */
export function waitingRequest(input: {
  confirmations: readonly ConfirmationFact[];
  subject: string;
  grantor: string;
  via: ConfirmationVia;
  nominationId: string | null;
  now: Date;
}): ConfirmationFact | null {
  return (
    input.confirmations.find(
      (c) =>
        c.status === "requested" &&
        confirmationOpen(c, input.now) &&
        c.subject === input.subject &&
        c.grantor === input.grantor &&
        c.via === input.via &&
        c.nominationId === input.nominationId,
    ) ?? null
  );
}

/** What the 90-day rule says about one `dsl` grant. */
export type DslGrantCheck =
  | { kind: "clear" }
  | { kind: "confirmed"; confirmationId: string }
  | { kind: "confirm_required"; waitingId: string | null };

/**
 * The 90-day rule for one `dsl` grant (the round trip is checked first, on its own): clear when
 * the grantee neither asked nor cancelled in the window; otherwise a usable confirmation lets it
 * go, and without one it needs an owner's confirmation (an existing waiting request is reused).
 */
export function dslGrantCheck(input: {
  subject: string;
  grantor: string;
  nominator: string | null;
  via: ConfirmationVia;
  nominationId: string | null;
  nominations: readonly NominationFact[];
  confirmations: readonly ConfirmationFact[];
  owners: ReadonlySet<string>;
  /** Academy-wide owner grants with their giver (ACA-2894); empty while the flag is off. */
  ownerGrants: readonly OwnerGrantFact[];
  /** ACA-2885 s2: Ops operators whose confirmation counts in a one-owner academy. */
  opsConfirmers?: ReadonlySet<string>;
  rootPath: string;
  now: Date;
}): DslGrantCheck {
  if (!recentlyNominatedOrCancelled(input.subject, input.nominations, input.now))
    return { kind: "clear" };
  const excluded = excludedConfirmers(input);
  const ok = usableConfirmation({ ...input, excluded });
  if (ok) return { kind: "confirmed", confirmationId: ok.id };
  return { kind: "confirm_required", waitingId: waitingRequest(input)?.id ?? null };
}

/**
 * Whether a change of a grant's end gives it more time (ACA-2885 B2): an open end where it had one,
 * or a later end. `null` is no end. Bringing back an expired grant always gives it more time, since
 * the new end is open or later than the old one. Ending it sooner, keeping the end, or a grant that
 * never had an end is not more time. A restricted grant (`dsl`, `owner`, `admin`, `medical`) given
 * more time would skip who may give it and the round-trip and 90-day rules, so iam refuses it
 * (`restrictedExtension`, grants.ts) and a new grant is given instead.
 */
export function extendsInTime(before: Date | null, after: Date | null): boolean {
  if (before === null) return false;
  if (after === null) return true;
  return after.getTime() > before.getTime();
}

// --- ACA-2885: candidates and notice recipients ------------------------------------------------

/** A grant with its holder and node, as the recipient and owner checks read it. */
export interface HeldGrantFact extends GrantFact {
  userId: string;
}

/**
 * Distinct holders of one of `roles` on the academy root itself, in force and without conditions
 * (never a branch, never a grant narrowed by a condition: ACA-2885 B1, so a conditioned `owner`
 * grant can't confirm a `dsl` grant or hear about the lead).
 */
export function academyWide(
  grants: readonly HeldGrantFact[],
  roles: readonly string[],
  rootPath: string,
  now: Date,
): string[] {
  const out = new Set<string>();
  for (const g of grants)
    if (
      g.role &&
      roles.includes(g.role) &&
      g.scopePath === rootPath &&
      g.conditions.length === 0 &&
      inForce(g, now)
    )
      out.add(g.userId);
  return [...out];
}

/**
 * Who the drawer offers: active members of the academy (identity's answer, `activeMembers`) who
 * hold a staff role in force, are not the caller, are not a lead already, are not already asked in
 * an open request (ACA-2886), and would not send the role back up the chain. A removed member
 * whose grant is still in force is never listed. The training filter is applied after this
 * (`splitByTraining`), so the drawer can say why the others are not offered.
 */
export function eligibleCandidates(input: {
  caller: string;
  grantsByUser: ReadonlyMap<string, readonly GrantFact[]>;
  activeMembers: ReadonlySet<string>;
  nominations: readonly NominationFact[];
  dslGrants: readonly DslGrantEdge[];
  /** The academy root: only an academy-wide, unconditioned `dsl` grant makes a lead (ACA-2910). */
  rootPath: string;
  now: Date;
}): string[] {
  return [...input.grantsByUser.entries()]
    .filter(
      ([id, grants]) =>
        input.activeMembers.has(id) &&
        id !== input.caller &&
        isActiveStaff(grants, input.now) &&
        !holdsDslRole(grants, input.rootPath, input.now) &&
        !input.nominations.some((n) => n.nomineeUserId === id && isOpen(n, input.now)) &&
        !isRoundTrip({
          giver: input.caller,
          subject: id,
          nominations: input.nominations,
          dslGrants: input.dslGrants,
          now: input.now,
        }),
    )
    .map(([id]) => id);
}

// --- ACA-2886: the deputy, Change and the training filter ---------------------------------------

/**
 * Who holds `position` now: the latest accepted request for it, while that person still holds the
 * `dsl` role (`holdsDsl`). A holder who was replaced is no longer the latest; one whose access was
 * taken back in Users and roles no longer holds the role. Never falls back to an older holder.
 */
export function currentHolder(
  position: DslPosition,
  nominations: readonly NominationFact[],
  holdsDsl: (userId: string) => boolean,
): NominationFact | null {
  let latest: NominationFact | null = null;
  for (const n of nominations) {
    if (n.position !== position || n.status !== "accepted" || !n.decidedAt) continue;
    if (!latest?.decidedAt || n.decidedAt.getTime() > latest.decidedAt.getTime()) latest = n;
  }
  return latest && holdsDsl(latest.nomineeUserId) ? latest : null;
}

/**
 * The grant a new holder's acceptance takes back (Change, ACA-2886): the one the current holder's
 * own accepted request gave, never anything else they hold. Null when there is no current holder,
 * when it is the same person, or when their acceptance gave no grant (they already held one).
 */
export function replacedGrant(current: NominationFact | null, newHolder: string): string | null {
  if (!current || current.nomineeUserId === newHolder) return null;
  return current.grantId;
}

/** A safeguarding training credential's status word (care/safety's `credentialStatus`). */
export type TrainingStatus = "valid" | "expiring" | "expired" | "missing" | "unverified";

/** Why a staff member is not offered: no training recorded, it ran out, or nobody verified it. */
export type TrainingExclusion = "training_missing" | "training_expired" | "training_unverified";

/**
 * Null when the training is in date (verified, valid or expiring soon), else why not. An
 * unverified record proves nothing, so it does not count.
 */
export function trainingExclusion(status: TrainingStatus): TrainingExclusion | null {
  if (status === "valid" || status === "expiring") return null;
  if (status === "expired") return "training_expired";
  if (status === "unverified") return "training_unverified";
  return "training_missing";
}

/** One person's safeguarding training, as safety answers it (a date only, never a document). */
export interface TrainingFact {
  status: TrainingStatus;
  /** The latest record's end date (`YYYY-MM-DD`), or null when there is none. */
  expiresOn: string | null;
}

/**
 * Split the people who could be asked into those offered (in-date training, with its end date) and
 * those left out with why. Someone safety does not know reads as no training recorded. Order kept.
 */
export function splitByTraining(
  userIds: readonly string[],
  training: ReadonlyMap<string, TrainingFact>,
): {
  offered: { userId: string; validTo: string }[];
  excluded: { userId: string; reason: TrainingExclusion }[];
} {
  const offered: { userId: string; validTo: string }[] = [];
  const excluded: { userId: string; reason: TrainingExclusion }[] = [];
  for (const userId of userIds) {
    const t = training.get(userId) ?? { status: "missing", expiresOn: null };
    const reason = trainingExclusion(t.status);
    if (reason === null && t.expiresOn !== null) offered.push({ userId, validTo: t.expiresOn });
    else excluded.push({ userId, reason: reason ?? "training_missing" });
  }
  return { offered, excluded };
}

// --- r10 (ACA-2885 w1, CTO Ops-confirm ruling): what a direct grant answers first ---------------

/**
 * No escalation (ACA-2885 B1): the first restricted permission a grant would confer that the giver
 * does not hold at that node, or null. iam's `createGrant` refuses it (`iam_you_cannot_give`)
 * BEFORE the round-trip and 90-day checks, the stricter order: a give that could never go ahead
 * never writes a confirmation request, never tells the owners or Ops, and no confirmation (by a
 * different owner or by Ops) ever lets someone give a permission they don't hold.
 *
 * An owner never holds `safeguarding.cases.read` (only `dsl` does), so an owner's direct `dsl` grant
 * answers here. An owner names the lead through a request instead (`nominateSafeguardingLead`): the
 * nominee's acceptance is where the 90-day rule asks for a confirmation (`iam_dsl_confirm_required`),
 * by a different owner, or by Academorix Ops in a one-owner academy (`opsConfirmRefusal`).
 */
export function unheldConferred<P extends string>(
  conferred: readonly P[],
  giverHolds: (permission: P) => boolean,
): P | null {
  for (const p of conferred) if (!giverHolds(p)) return p;
  return null;
}

// --- ACA-2926: where an owner who tried to give the lead role directly goes next ----------------

/**
 * The next step a refused give carries in the error details (`nextStep`) when the permission the
 * giver does not hold is one only the safeguarding lead role confers: the console links to its
 * "Name the safeguarding lead" action. The error code stays `iam_you_cannot_give`.
 */
export const NAME_LEAD_NEXT_STEP = "name_safeguarding_lead";

/** What a no-escalation refusal says and where it points (written out, never a computed type). */
export interface UnheldGiveRefusal {
  /** The English message the error carries (the console shows its own catalogue copy per locale). */
  readonly message: string;
  /** `name_safeguarding_lead` when only the lead role confers the permission, else null. */
  readonly nextStep: "name_safeguarding_lead" | null;
}

/**
 * The words for a refused give (`unheldConferred` answered a permission): when the permission is one
 * only the `dsl` role confers (`rolesConferring` is exactly that role, decided by what the permission
 * is and not by the role name the owner picked), the message points to "Name the safeguarding lead",
 * the path that works (the owner names someone, they accept, Ops confirms in a one-owner academy).
 * Otherwise the plain refusal. Words and the pointer only: the decision stays `unheldConferred`'s,
 * and neither writes or sends anything.
 *
 * @param permission - The first permission the giver does not hold (`unheldConferred`'s answer).
 * @param rolesConferring - Every role that confers `permission` (`academorixIam.rolesWith`).
 * @returns The message and the next step, if any.
 */
export function unheldGiveRefusal(
  permission: string,
  rolesConferring: readonly string[],
): UnheldGiveRefusal {
  if (rolesConferring.length === 1 && rolesConferring[0] === DSL_ROLE)
    return {
      message:
        'Only the safeguarding lead can give this access, and an owner doesn\'t hold it. Use "Name the safeguarding lead" instead: you name someone, they accept, and Academorix Ops confirms when the academy has one owner.',
      nextStep: NAME_LEAD_NEXT_STEP,
    };
  return { message: `you can't give ${permission}`, nextStep: null };
}
