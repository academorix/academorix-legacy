/*
 * Ownership of an academy, read from its grants (ACA-2774). Pure, so the rules that decide who owns
 * an academy, who may receive it, which grants an accepted transfer changes and how the owner role
 * is guarded everywhere else are tested on their own (ownership-grants.test.ts).
 *
 *   owner      an active `owner` role grant on the academy's root. Direct (given here: the founder,
 *              an accepted transfer) or through the academy's organization (`origin_account_id`).
 *   admin      an active `admin` role grant on the root, either way.
 *
 * The owner role is guarded on every grant path (api.ts): only an owner gives it (a co-owner) or
 * changes or takes one away, never with an end date or conditions, and never the academy's last one;
 * an admin, who may give every other grant, can do none of it. Handing ownership over is an accepted
 * ownership transfer (ownership-transfer.ts); an organization's owners hold it through the
 * organization (organization.ts). The owner-only permission (`settings.ownership.transfer`) is never
 * a grant of its own (@academorix/iam role-only.ts).
 */

/** The fields of a grant these rules read (an iam `grants` row). */
export interface GrantFact {
  id: string;
  subjectUserId: string;
  role: string | null;
  permission: string | null;
  scopeId: string;
  scopePath: string;
  originAccountId: string | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

/** In force at `now`: not revoked, started, not ended. */
export function grantInForce(g: GrantFact, now: Date): boolean {
  if (g.revokedAt) return false;
  if (g.startsAt && g.startsAt.getTime() > now.getTime()) return false;
  if (g.expiresAt && g.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

const rootRole = (g: GrantFact, role: string, rootId: string, now: Date) =>
  g.role === role && g.scopeId === rootId && grantInForce(g, now);

/** The users who own the academy at `now` (an owner grant on the root, either way). */
export function ownersAt(grants: readonly GrantFact[], rootId: string, now: Date): Set<string> {
  return new Set(
    grants.filter((g) => rootRole(g, "owner", rootId, now)).map((g) => g.subjectUserId),
  );
}

/** How `userId` owns the academy at `now`. */
export function ownershipOf(
  grants: readonly GrantFact[],
  userId: string,
  rootId: string,
  now: Date,
): { direct: boolean; viaOrganization: boolean } {
  const mine = grants.filter(
    (g) => g.subjectUserId === userId && rootRole(g, "owner", rootId, now),
  );
  return {
    direct: mine.some((g) => g.originAccountId === null),
    viaOrganization: mine.some((g) => g.originAccountId !== null),
  };
}

/** Whether `userId` holds the admin role over the whole academy at `now`. */
export function adminOf(
  grants: readonly GrantFact[],
  userId: string,
  rootId: string,
  now: Date,
): boolean {
  return grants.some((g) => g.subjectUserId === userId && rootRole(g, "admin", rootId, now));
}

/** Permissions that travel with the owner role and move with it (billing contacts are their holders). */
export const MOVES_WITH_OWNERSHIP: readonly string[] = [
  "settings.ownership.transfer",
  "settings.billing.manage",
];

/** What an accepted transfer does to the grants of the person who offered it. */
export interface AcceptPlan {
  /** Their grants to revoke (ids). */
  revoke: string[];
  /** Whether to give them a direct admin grant on the root (they keep admin and hold none yet). */
  giveAdmin: boolean;
}

/**
 * The grant changes for the person who offered ownership (`offererId`), from their grants in the
 * academy. Only grants given here are touched (an organization's grants are the organization's):
 *
 *   - every not-revoked direct `owner` grant on the root, whatever its dates;
 *   - every not-revoked direct grant of a permission that moves with ownership (billing contacts
 *     follow the owner role), anywhere;
 *   - leave: every other not-revoked direct grant too (they leave the staff; a family persona, which
 *     is not a grant, stays);
 *   - admin: a direct admin grant on the root unless they already hold admin there.
 */
export function acceptPlan(input: {
  grants: readonly GrantFact[];
  offererId: string;
  rootId: string;
  afterwards: "admin" | "leave";
  now: Date;
}): AcceptPlan {
  const mine = input.grants.filter(
    (g) => g.subjectUserId === input.offererId && !g.revokedAt && g.originAccountId === null,
  );
  const revoke = mine
    .filter((g) => {
      if (input.afterwards === "leave") return true;
      if (g.role === "owner" && g.scopeId === input.rootId) return true;
      return g.permission !== null && MOVES_WITH_OWNERSHIP.includes(g.permission);
    })
    .map((g) => g.id);
  const giveAdmin =
    input.afterwards === "admin" &&
    !adminOf(input.grants, input.offererId, input.rootId, input.now);
  return { revoke, giveAdmin };
}

/** Why a change to an owner grant (or the owner-only permission) is refused. */
export type OwnerGrantRefusal =
  /** The owner-only permission is never a grant of its own: it comes with the owner role. */
  | "owner_by_transfer_only"
  /** Only an owner may give, change or take away an owner grant. */
  | "owner_change_needs_owner"
  /** An owner grant never gets an end date or conditions: ownership ends only by a transfer. */
  | "owner_never_ends"
  /** Taking it away would leave the academy without an owner. */
  | "last_owner";

/**
 * A new grant. The owner-only permission is never a grant of its own (it comes with the owner role).
 * The owner role is given only by an owner (a co-owner, never by an admin, who holds
 * `iam.grants.manage` but not ownership), with no end date or conditions; handing ownership over
 * is the transfer's job.
 */
export function ownerGrantGiveProblem(g: {
  role: string | null;
  permission: string | null;
  callerOwns: boolean;
  expiresAt: string | null;
  conditions: readonly string[];
}): OwnerGrantRefusal | null {
  if (g.permission === "settings.ownership.transfer") return "owner_by_transfer_only";
  if (g.role !== "owner") return null;
  if (!g.callerOwns) return "owner_change_needs_owner";
  if (g.expiresAt !== null || g.conditions.length > 0) return "owner_never_ends";
  return null;
}

/** An edit of an existing grant (its end date, note or conditions). */
export function ownerGrantEditProblem(g: {
  role: string | null;
  callerOwns: boolean;
  expiresAt: Date | null;
  conditions: readonly string[];
}): OwnerGrantRefusal | null {
  if (g.role !== "owner") return null;
  if (!g.callerOwns) return "owner_change_needs_owner";
  if (g.expiresAt !== null || g.conditions.length > 0) return "owner_never_ends";
  return null;
}

/**
 * Taking a grant away. An owner grant on the root: only by an owner, and never when its holder is
 * the academy's only owner (they hand it over first). An owner grant elsewhere (a branch, which no
 * longer can be given) still needs an owner.
 */
export function ownerGrantRevokeProblem(g: {
  role: string | null;
  onRoot: boolean;
  callerOwns: boolean;
  /** The academy's owners at this moment, the grant's holder included. */
  owners: ReadonlySet<string>;
  holderId: string;
  /** Whether the holder still owns the academy through another grant once this one goes. */
  holderOwnsOtherwise: boolean;
}): OwnerGrantRefusal | null {
  if (g.role !== "owner") return null;
  if (!g.callerOwns) return "owner_change_needs_owner";
  if (!g.onRoot || g.holderOwnsOtherwise) return null;
  const others = [...g.owners].filter((u) => u !== g.holderId);
  return others.length === 0 ? "last_owner" : null;
}
