/**
 * @file owner-rank.ts
 * @description Only an owner gives the owner role (ACA-2894, CTO ruling 30 Nov). Built-in roles had
 * no rank bound: an admin holds `iam.grants.manage`, so an admin could give a plain `owner` grant
 * at the root, and that new owner then counted as a "different owner" for the 90-day safeguarding
 * lead confirmation (ACA-2885), reopening the chain that rule closed. Now a grant that gives owner
 * rank (the `owner` role, a permission only the owner role holds, or a custom role holding one) is
 * given only by someone who holds the `owner` role themself over that node: in force, with no
 * condition, at the node or above it, and in their own session (never a support session). An admin
 * never can, at any node, for built-in and custom roles alike.
 *
 * Purpose: the pure owner-rank rule `createGrant` applies (endpoints.ts), and the flag key it reads.
 * Boundary: pure; no database, client or Encore import. The caller's grants come from AuthData.
 * Runtime: any (iam service, vitest).
 * Governing contract: Linear ACA-2894; services/platform/iam/AGENTS.md.
 */
import { isWithin } from "@academorix/domain";
import { academorixIam, grantStatus, type AcademorixGrant } from "@academorix/iam";

/**
 * The platform flag behind the ACA-2894 guards (this rule and the self-made owner rule of the
 * 90-day confirmation, dsl-nominations-rules.ts `selfMadeOwners`): on in development and staging,
 * OFF in production until the staging run (owner law, FIG-88 30 Nov: HIGH items ship flag off).
 * Read per request by iam (`ownerRankOn`, owner-rank-flag.ts).
 */
export const OWNER_RANK_FLAG = "iam.ownerRank";

/** The role that carries owner rank. */
export const OWNER_ROLE = "owner";

/** Why a grant is refused under the owner-rank rule. */
export type OwnerRankRefusal = "owner_needs_owner";

/** A grant of `role` at the root, as the catalogue expands it (to read what a role confers). */
const roleGrant = (role: string): AcademorixGrant =>
  ({ id: "owner-rank", subjectId: "owner-rank", role, scopePath: "root" }) as AcademorixGrant;

let ownerOnlyCache: ReadonlySet<string> | null = null;

/**
 * Permissions the owner role holds and the admin role doesn't (today billing and handing the
 * academy over), read from the catalogue so a new owner-only permission is covered without a
 * change here.
 */
export function ownerOnlyPermissions(): ReadonlySet<string> {
  if (ownerOnlyCache) return ownerOnlyCache;
  const owner = academorixIam.permissionsOf(roleGrant(OWNER_ROLE));
  const admin = academorixIam.permissionsOf(roleGrant("admin"));
  ownerOnlyCache = new Set([...owner.keys()].filter((p) => !admin.has(p)));
  return ownerOnlyCache;
}

/** Whether a permission pattern (`x.y`, `x.*`, `*`) reaches `permission`. */
function reaches(pattern: string, permission: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith(".*")) return permission.startsWith(pattern.slice(0, -1));
  return pattern === permission;
}

/**
 * Whether a grant gives owner rank: the `owner` role, a direct grant of an owner-only permission,
 * or a custom role (its permissions in `customPermissions`) that holds one.
 */
export function givesOwnerRank(g: {
  role: string | null;
  permission: string | null;
  customPermissions?: readonly string[] | null;
}): boolean {
  if (g.role === OWNER_ROLE) return true;
  const only = [...ownerOnlyPermissions()];
  if (g.permission && only.some((p) => reaches(g.permission!, p))) return true;
  return (g.customPermissions ?? []).some((pattern) => only.some((p) => reaches(pattern, p)));
}

/** A caller's grant, as AuthData carries it. */
export interface CallerGrant {
  role: string | null;
  scopePath: string;
  conditions: readonly string[];
  startsAt: string | null;
  expiresAt: string | null;
}

/**
 * Whether the caller holds the `owner` role over `scopePath`: an `owner` role grant at that node or
 * above it, in force now, with no condition (a conditioned owner grant is narrowed, never a rank).
 * A direct grant of an owner-only permission is not the owner role and never counts.
 */
export function ownsAt(grants: readonly CallerGrant[], scopePath: string, now: Date): boolean {
  return grants.some(
    (g) =>
      g.role === OWNER_ROLE &&
      g.conditions.length === 0 &&
      isWithin(scopePath, g.scopePath) &&
      grantStatus({ startsAt: g.startsAt, expiresAt: g.expiresAt }, now) === "active",
  );
}

/**
 * The owner-rank rule for a new grant at `scopePath`: a grant that gives owner rank is given only
 * by an owner over that node, in their own session. Null when the grant may go ahead (as far as
 * this rule goes; every other check still runs).
 */
export function ownerRankRefusal(input: {
  role: string | null;
  permission: string | null;
  customPermissions?: readonly string[] | null;
  scopePath: string;
  callerGrants: readonly CallerGrant[];
  /** The caller acts inside a support session (AuthData.actingFor). */
  supportSession: boolean;
  now: Date;
}): OwnerRankRefusal | null {
  if (!givesOwnerRank(input)) return null;
  if (input.supportSession) return "owner_needs_owner";
  return ownsAt(input.callerGrants, input.scopePath, input.now) ? null : "owner_needs_owner";
}
