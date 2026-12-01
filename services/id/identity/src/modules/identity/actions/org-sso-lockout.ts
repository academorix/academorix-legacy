import {
  domainLapseVerdict,
  guestLockout,
  guestLockoutProblem,
  leavesNoVerifiedDomain,
  orgCan,
  isOrgRole,
  type DomainLapseVerdict,
  type OrgLockoutMember,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { error as logError, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { coded } from "../../../../../../platform/service-kit/errors";
import { db } from "../../../database/database";
import { realmPolicyFresh } from "../services/realm-policy.service";

/*
 * Owner lockout on a verified-domain change (CTO ruling, 28 Nov 2026; auth realm r2, r3). While an
 * organization requires single sign-on, a guest (an address on none of its verified domains)
 * holding an owner or admin role is refused every way in, the break-glass passkey included. So a
 * verify or a removal (sso.ts) that would turn an owner or admin into a guest is refused, naming
 * them to a caller who may already see the organization's members (`manage_members`), else
 * counting them, and saying what to do. Verifying the first domain counts: before it the
 * organization had no guests at all. tenancy refuses turning single sign-on on under the same rule
 * (org-lockout.ts); the rule and the words are @academorix/domain `guestLockout`.
 *
 * Who counts (r3): the organization's owners and admins and, in its academies, whoever holds a
 * grant a guest may not hold there (tenancy `organizationPrivilegedMembers`).
 *
 * The policy is read uncached (r3): `realmPolicyFresh`, never the 30-second cache nor its hour-old
 * fallback, and a policy that can't be read refuses the change (`identity_sso_policy_unavailable`).
 * A change and a concurrent "require single sign-on" (tenancy realms.ts saveProfile) can each pass
 * their own check, so both commit, then check again with the other side read fresh
 * (`assertDomainChangeHeld`): whichever commits second sees the other and is undone, never a
 * lockout from two checks that each passed alone (a check that can't be made undoes it too).
 *
 * The daily DNS re-check (sso.ts `recheckDomains`) is no one's choice, so it is never refused: a
 * lapse that would lock someone out keeps the domain verified with a warning instead
 * (`lapseVerdictFor`, @academorix/domain `domainLapseVerdict`; CTO ruling 28 Nov 2026).
 *
 * The last verified domain (auth realm r4): with single sign-on required and no verified domain
 * left, single sign-on signs nobody in and every other way in is refused to the members it binds,
 * so a change or lapse that leaves none locks out every owner and admin (@academorix/domain
 * `leavesNoVerifiedDomain`): the removal is refused, the lapse kept.
 *
 * An undo that fails (auth realm r4) never loses the lockout: the caller gets a typed error that
 * carries the lockout's words (`identity_sso_domain_undo_failed`), and Ops a high alert, since the
 * change that would lock someone out may still stand.
 */

/** Whether the caller may already see the organization's members (so the refusal names them). */
async function mayName(accountId: string, actorUserId: string | null): Promise<boolean> {
  if (!actorUserId) return false;
  const { role } = await tenancy.organizationRoleOf({ accountId, userId: actorUserId });
  return isOrgRole(role) && orgCan(role, "manage_members");
}

/** The organization's privileged people with their names and addresses (read now, never kept). */
async function lockoutMembers(accountId: string): Promise<OrgLockoutMember[]> {
  const { members } = await tenancy.organizationPrivilegedMembers({ accountId });
  if (members.length === 0) return [];
  const uuids = members.map((m) => fromPublicId("user", m.userId));
  const rows = await db.queryAll<{ id: string; name: string; email: string }>`
    SELECT id, name, email FROM "user" WHERE id = ANY(${uuids})`;
  const byId = new Map(rows.map((r) => [toPublicId("user", r.id), r]));
  return members.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: byId.get(m.userId)?.name ?? "",
    email: byId.get(m.userId)?.email ?? null,
  }));
}

const policyUnavailable = () =>
  coded.aborted(
    "identity_sso_policy_unavailable",
    "We couldn't read this organization's sign-in policy, so its domains weren't changed. Try again in a moment.",
  );

/** Whether the organization requires single sign-on, read now; refuses when it can't be read. */
async function ssoRequiredNow(accountId: string): Promise<boolean> {
  try {
    const policy = await realmPolicyFresh("organization", accountId);
    return policy.sso.required || !!policy.methods.required?.includes("sso");
  } catch (e) {
    warn("realm policy unavailable for a domain change", {
      error: e instanceof Error ? e.name : "error",
    });
    throw policyUnavailable();
  }
}

/**
 * Throws the lockout refusal for a change of the verified domains from `before` to `after` when
 * it would lock out any of `members` (owners and admins who would become guests, or every one of
 * them when no verified domain is left).
 */
async function refuseLockout(
  accountId: string,
  members: readonly OrgLockoutMember[],
  after: readonly string[],
  before: readonly string[],
  actorUserId: string | null,
): Promise<void> {
  const locked = guestLockout(members, after, before);
  if (locked.length === 0) return;
  const problem = guestLockoutProblem(locked, {
    mayName: await mayName(accountId, actorUserId),
    change: "domains",
    noDomainLeft: leavesNoVerifiedDomain(after, before),
  });
  if (problem) throw coded.failedPrecondition("identity_sso_domain_would_lock_out_owners", problem);
}

/**
 * The high Ops alert for an undo that couldn't be made (a stable message for the log-based alert
 * rule: ids, the domain and the error's kind only).
 */
function alertUndoFailed(fact: {
  realmId: string;
  domain: string | null;
  why: "undo_threw" | "domain_taken";
  error?: unknown;
}): void {
  logError("ops alert (high): sso domain change undo failed", {
    severity: "high",
    realmId: fact.realmId,
    domain: fact.domain ? fact.domain.slice(0, 64) : null,
    why: fact.why,
    error: fact.error instanceof Error ? fact.error.name : fact.error ? "error" : null,
  });
}

/** The words of a refusal (an API error's message), or a plain one for anything else. */
const wordsOf = (e: unknown): string =>
  e instanceof Error && e.message ? e.message : "The domain change was refused.";

/** Runs between a domain change's first check and its commit (tests stage a concurrent change). */
let betweenCheckAndCommit: (() => Promise<void>) | null = null;

/** Tests stage a concurrent change in the window (null clears it). */
export const setDomainChangeRaceForTests = (f: (() => Promise<void>) | null) => {
  betweenCheckAndCommit = f;
};

/**
 * Refuse a change of an organization's verified domains from `before` to `after` that would lock
 * out an owner or admin while it requires single sign-on (`failed_precondition`,
 * `identity_sso_domain_would_lock_out_owners`). Anything but an organization passes.
 */
export async function assertDomainChangeKeepsOwners(
  realm: { kind: string; id: string },
  before: readonly string[],
  after: readonly string[],
  actorUserId: string | null,
): Promise<void> {
  if (realm.kind !== "organization") return;
  if (await ssoRequiredNow(realm.id))
    await refuseLockout(realm.id, await lockoutMembers(realm.id), after, before, actorUserId);
  if (betweenCheckAndCommit) await betweenCheckAndCommit();
}

/**
 * Thrown by a removal's undo (sso.ts `restoreRemovedDomains`) when another organization verified
 * the domain inside the window: it can't be put back, and doing nothing would hide the lockout.
 */
export class DomainTakenDuringUndo extends Error {
  constructor(readonly domain: string) {
    super("domain taken during undo");
    this.name = "DomainTakenDuringUndo";
  }
}

/**
 * After a domain change committed: check again with the policy and the domains read now, and undo
 * the change (`undo`) when it would lock someone out or the check can't be made, then refuse.
 * `before` is the verified set before the change; `now` reads it after; `domain` the one changed.
 * An undo that fails keeps the refusal's words in a typed error and raises the high Ops alert:
 * `identity_sso_domain_undo_taken` when another organization took the domain meanwhile, else
 * `identity_sso_domain_undo_failed` (both `aborted`).
 */
export async function assertDomainChangeHeld(
  realm: { kind: string; id: string },
  before: readonly string[],
  now: () => Promise<string[]>,
  actorUserId: string | null,
  undo: () => Promise<void>,
  domain: string | null = null,
): Promise<void> {
  if (realm.kind !== "organization") return;
  try {
    if (!(await ssoRequiredNow(realm.id))) return;
    await refuseLockout(realm.id, await lockoutMembers(realm.id), await now(), before, actorUserId);
  } catch (e) {
    try {
      await undo();
    } catch (undoError) {
      const taken = undoError instanceof DomainTakenDuringUndo;
      alertUndoFailed({
        realmId: realm.id,
        domain,
        why: taken ? "domain_taken" : "undo_threw",
        error: undoError,
      });
      throw taken
        ? coded.aborted(
            "identity_sso_domain_undo_taken",
            `${wordsOf(e)} Another organization verified the domain meanwhile, so it couldn't be put back. Academorix operations were alerted to put it right.`,
          )
        : coded.aborted(
            "identity_sso_domain_undo_failed",
            `${wordsOf(e)} We couldn't undo the change, so Academorix operations were alerted to put it right. Don't change these domains until they have.`,
          );
    }
    warn("domain change undone: it would lock out owners", { realmId: realm.id });
    throw e;
  }
}

/**
 * What the daily re-check does with a lapsed domain of `realm` (`verified`: its verified domains
 * now, the lapsed one included). An organization's policy or privileged people that can't be read
 * keep the domain (never a lockout on an outage, and the rest of the sweep goes on), with everyone
 * it would bind counted unknown (zero); the next day's check decides again.
 */
export async function lapseVerdictFor(
  realm: { kind: string; id: string },
  verified: readonly string[],
  domain: string,
): Promise<DomainLapseVerdict> {
  if (realm.kind !== "organization") return { kind: "drop" };
  try {
    if (!(await ssoRequiredNow(realm.id))) return { kind: "drop" };
    return domainLapseVerdict({
      ssoRequired: true,
      members: await lockoutMembers(realm.id),
      verified,
      domain,
    });
  } catch (e) {
    warn("lapsed domain kept: who it would lock out can't be read", {
      realmId: realm.id,
      error: e instanceof Error ? e.name : "error",
    });
    return { kind: "protect", locked: [] };
  }
}
