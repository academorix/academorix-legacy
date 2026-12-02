/**
 * @file org-sso-floor.ts
 * @description Purpose: the owner-lockout check for the Ops floor's "single sign-on required"
 * (ACA-2677 item 2). Boundary: tenancy reads every organization's policy, domains and owners /
 * admins; the settings service calls it before an operator turns the floor on and refuses.
 * Runtime: Encore (tenancy service).
 * Governing contract: CTO ruling 28 Nov 2026 (owner lockout), ACA-2640 auth realm r2–r5.
 */
import {
  guestLockout,
  ssoFloorBinds,
  ssoFloorLockoutProblem,
  ssoFloorSetupPending,
  ssoRequiredDomainProblem,
  type SignInPolicy,
  type SsoConnectionState,
  type SsoFloorLockout,
} from "@academorix/domain";
import { toPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { guard } from "../../../../../service-kit/errors";
import { getOrm } from "../../../database/orm";
import { organizationHeldPolicy } from "./org-guests";
import { lockoutMembers, privilegedMembersOf } from "./org-lockout";

/*
 * Ops sets `security.signIn.sso.required` at the platform scope: the FLOOR identity holds every
 * organization's policy to (`tightenToFloor`: single sign-on required wherever the organization
 * allows it). Turning it on is "require single sign-on" for each such organization at once, with
 * no owner-lockout check of its own until now. This runs the organization switch's check
 * (`assertSsoKeepsOwners`) for each of them:
 *
 *   - an organization whose connection hasn't passed a test sign-in (or that has none) is not
 *     bound by the floor (ACA-2677 finding 1, CTO ruling 2 Dec 2026): skipped; it sees a
 *     "finish single sign-on setup" notice on its home instead (`ssoFloorNotice`);
 *   - an organization that already requires single sign-on (its own switch or its required
 *     methods, held to today's floor) was checked when it turned it on: skipped;
 *   - one whose policy doesn't allow single sign-on is not bound by the floor: skipped;
 *   - one with no verified domain locks out every owner and admin (single sign-on signs nobody
 *     in there; `ssoRequiredDomainProblem`);
 *   - otherwise the owners and admins who would become guests (`guestLockout`).
 *
 *   POST /internal/tenancy/sso-floor-lockout   the organizations it would lock out (ids and
 *                                              counts only) and the refusal's words, or null
 *
 * A read that fails throws (never fail open: the settings write is then refused).
 */

/** One organization the floor would lock out (ids and counts only), as the endpoint answers. */
export interface SsoFloorOrganizationWire {
  /** `acc_…` */
  accountId: string;
  /** Owners and admins (organization- or academy-level) it would lock out. */
  lockedOut: number;
  /** The organization has no verified domain. */
  noDomain: boolean;
}

/** The answer of the floor check. */
export interface SsoFloorLockoutWire {
  /** Organizations the floor would newly bind (they allow single sign-on and don't require it). */
  checked: number;
  /** Those it would lock out an owner or admin of. */
  organizations: SsoFloorOrganizationWire[];
  /** The refusal's words (`ssoFloorLockoutProblem`), or null when turning the floor on is safe. */
  problem: string | null;
}

/** Organizations checked at once (each is a handful of reads across tenancy, identity and iam). */
const AT_ONCE = 8;

/** Whether a held policy requires single sign-on (its own switch or its required methods). */
const requiresSso = (policy: SignInPolicy): boolean =>
  policy.sso.required || !!policy.methods.required?.includes("sso");

/** Every organization (`acc_…`), oldest first. */
async function allOrganizationIds(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ id: string }[]>(`SELECT id::text AS id FROM accounts ORDER BY created_at, id`),
  );
  return rows.map((r) => toPublicId("account", r.id));
}

/**
 * What turning the floor on does to one organization: null when it isn't newly bound, else its
 * lockout (zero people when nobody would be locked out).
 */
export async function floorLockoutOf(accountId: string): Promise<SsoFloorLockout | null> {
  const { connection } = await identity.ssoFloorState({ accountId });
  if (!ssoFloorBinds(connection)) return null;
  const held = await organizationHeldPolicy(accountId);
  if (requiresSso(held) || !held.methods.allowed.includes("sso")) return null;
  const { domains } = await identity.organizationVerifiedDomains({ accountId });
  if (ssoRequiredDomainProblem(domains) !== null)
    return {
      accountId,
      lockedOut: (await privilegedMembersOf(accountId)).length,
      noDomain: true,
    };
  const members = await lockoutMembers(accountId);
  return {
    accountId,
    lockedOut: members.length ? guestLockout(members, domains, null).length : 0,
    noDomain: false,
  };
}

/** The floor check over every organization (`AT_ONCE` at a time). */
export async function ssoFloorLockout(
  ids?: readonly string[],
  of: (accountId: string) => Promise<SsoFloorLockout | null> = floorLockoutOf,
): Promise<SsoFloorLockoutWire> {
  const accountIds = ids ?? (await allOrganizationIds());
  const results: (SsoFloorLockout | null)[] = [];
  for (let i = 0; i < accountIds.length; i += AT_ONCE)
    results.push(...(await Promise.all(accountIds.slice(i, i + AT_ONCE).map((id) => of(id)))));
  const bound = results.filter((r): r is SsoFloorLockout => r !== null);
  const organizations = bound
    .filter((r) => r.lockedOut > 0)
    .map((r) => ({ accountId: r.accountId, lockedOut: r.lockedOut, noDomain: r.noDomain }));
  return {
    checked: bound.length,
    organizations,
    problem: ssoFloorLockoutProblem(organizations),
  };
}

/** The floor check, for the settings service before an operator turns the floor on (internal). */
export const ssoFloorLockoutCheck = api(
  { expose: false, method: "POST", path: "/internal/tenancy/sso-floor-lockout" },
  async (): Promise<SsoFloorLockoutWire> => guard(() => ssoFloorLockout()),
);

/* ------------------------------------------------- the "finish single sign-on setup" notice */

/** The reads the notice needs (tests inject them). */
export interface SsoFloorNoticeDeps {
  /** Whether the Ops floor requires single sign-on, and the organization's connection (identity). */
  state(accountId: string): Promise<{ floorRequiresSso: boolean; connection: SsoConnectionState }>;
  /** Whether the organization's policy, held to the floor, allows single sign-on. */
  allowsSso(accountId: string): Promise<boolean>;
}

const liveNoticeDeps: SsoFloorNoticeDeps = {
  state: (accountId) => identity.ssoFloorState({ accountId }),
  allowsSso: async (accountId) =>
    (await organizationHeldPolicy(accountId)).methods.allowed.includes("sso"),
};

/**
 * Whether the organization's (`acc_…`) owners and admins see "finish single sign-on setup" (ACA-2677
 * finding 1, CTO ruling 2 Dec 2026): the Ops floor requires single sign-on, the organization allows
 * it, and its connection hasn't passed a test sign-in, so the floor doesn't bind it yet
 * (`ssoFloorSetupPending`). No connection: nothing changes. It is a notice, not a gate: a read that
 * fails answers false (the home still loads) and the sign-in rules don't depend on it.
 */
export async function ssoFloorNotice(
  accountId: string,
  d: SsoFloorNoticeDeps = liveNoticeDeps,
): Promise<boolean> {
  try {
    const { floorRequiresSso, connection } = await d.state(accountId);
    if (!floorRequiresSso || connection !== "untested") return false;
    return ssoFloorSetupPending({
      floorRequiresSso,
      connection,
      allowsSso: await d.allowsSso(accountId),
    });
  } catch {
    return false;
  }
}
