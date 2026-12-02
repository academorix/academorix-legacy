/**
 * Removing someone ends their access to an academy now (ACA-2773, SOC 2 CC6.2 / CC6.3, ISO 27001
 * A.5.18). Before this, a removed staff member lost their grants on the next request but kept an
 * `active` membership (so `switchTenant` still let them in), their sessions lived on, and the API
 * keys they made came back to life if they were ever given access again.
 *
 *   POST /identity/academy/members/:userId/remove   "Remove from academy": an owner or admin
 *                                                   (`iam.grants.manage` on the academy root) with
 *                                                   a fresh second factor; only an owner removes an
 *                                                   owner; nobody removes themself here
 *   POST /identity/academy/leave                    "Leave this academy": the member themself, the
 *                                                   session's academy only, with a fresh second
 *                                                   factor; refused for the academy's only owner
 *   POST /internal/identity/academy-access/end      the same removal for tenancy, when an
 *                                                   organization (an owner, or its directory through
 *                                                   single sign-on or SCIM) took away the person's
 *                                                   only way into the academy
 *   account-deletion-access.ts                      the same removal in every academy the person
 *                                                   belongs to, when they ask for their account to be
 *                                                   deleted and again when it is erased (ACA-2769)
 *
 * Every path runs `endAccess`, in this order, each step a no-op the second time:
 *   1. the membership becomes `removed` (or `left`) with who, when and why (migration 47): every
 *      membership read filters `status = 'active'`, so from this statement on the authHandler gives
 *      the person no tenant there, `switchTenant` answers not_found and their API keys are refused;
 *   2. every grant in the academy and every pending staff invite to or from them is revoked (iam);
 *   3. every session whose academy it was ends, or moves to their default academy when they still
 *      belong to another one (academy-removal-rule.ts `planSessions`); a support session and one
 *      bound to the academy's host always end;
 *   4. the API keys they made in the academy are revoked, and the academy's owners are told (a count,
 *      no name); then what else they hold there without a session (ACA-2769 e1v): every open family
 *      or own-login invite addressed to them (people), so an old invite can't bring them back, and
 *      every calendar feed link they made (scheduling), which a calendar app fetches with no
 *      sign-in at all; and their guardian links there end, with a hold on their return that only a
 *      staff-confirmed fresh invite lifts (people, ACA-2769 b1), an account deletion included
 *      (cause `account_deleted`, its own category, ACA-2769 c1); and every live pickup code they
 *      issued there is cancelled (safety, ACA-2769 c1);
 *   5. one audit entry and one security event.
 * Steps 2 to 5 each run even when an earlier one failed (ACA-2769 cv): each only takes something
 * away, so one service being down never leaves the rest live or loses the audit entry; the first
 * failure is still the answer, thrown once every step has run (academy-removal-rule.ts `endSteps`).
 * Between 2 and 3 the academy's revoked-before stamp moves (token-revocation.ts, ACA-2919): every
 * credential the person was issued before the removal is refused in this academy within 5 s, a JWT
 * and an API key included, never in their other academies. One mechanism for every end of access.
 *
 * Tenant and actor come from AuthData; the target is a hint checked against the caller's academy
 * (RLS): another academy's member answers not_found. The target id is put in its one spelling
 * (`canonicalUserId`) before anything compares it: public ids decode without regard to case, so an
 * upper-cased owner id would otherwise name the owner's row and still pass the owner rule (D1).
 *
 * The owner rules ("only an owner removes an owner", "the only owner can't leave") are judged and
 * acted on under one lock per academy (`underAcademyRemovalLock`): two owners leaving, or removing
 * each other, at the same moment are taken one after the other, and the second sees the first's
 * result, so an academy never ends up with no owner (D3).
 *
 * A membership the academy ended (`ended_via = 'academy'`) stays ended whatever the person's
 * organization later syncs: addMembership leaves it alone for an organization's sync, which then
 * gives no organization grant there (D2, tenancy org-access.ts). The two user-facing endpoints sit behind the
 * platform flag `identity.academyRemoval` (a kill switch, read per request; off = not_found); the
 * directory path is the security fix itself and never waits for the flag.
 */

import { normalizeEmail } from "@academorix/identity";
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, iam, notifications, people, safety, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { sendIntents } from "../../../../../../platform/service-kit/notify-intents";
import { requireFreshSecondFactor } from "../../../../../../platform/service-kit/step-up";
import {
  apiKeysRevokedIntents,
  auditActionOf,
  canonicalUserId,
  endedStatusOf,
  endSteps,
  leaveRefusal,
  planSessions,
  removalRefusal,
  type EndCause,
  type EndVia,
  type RemovalRefusal,
  type SessionPlan,
} from "./academy-removal-rule";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../database/database";
import { activeMembershipsOf } from "../services/membership-store.service";
import { getOrm } from "../../../database/orm";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { revokeTokensBefore } from "./token-revocation";

/** The platform flag behind "Remove from academy" and "Leave this academy". */
export const ACADEMY_REMOVAL_FLAG = "identity.academyRemoval";

/** A successful flag read is reused for this long, so a removal is not one config call per request. */
const FLAG_CACHE_MS = 5_000;
let flagCache: { on: boolean; at: number } | null = null;

/** Forgets the cached reading (tests). */
export function resetAcademyRemovalFlagCache(): void {
  flagCache = null;
}

/** Whether the two endpoints are switched on; a flag store that can't be read counts as off. */
export async function readAcademyRemovalFlag(): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const { on } = await config.platformCapabilityFlag({ key: ACADEMY_REMOVAL_FLAG });
    flagCache = { on, at: Date.now() };
    return on;
  } catch (e) {
    warn("academy removal: flag unreadable; the endpoints stay dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test turns the switch off in its own process by replacing `read`. */
export const academyRemovalGate: { read: () => Promise<boolean> } = {
  read: readAcademyRemovalFlag,
};

/** Off or unreadable, the endpoints answer as if they did not exist (value-free). */
async function requireAcademyRemoval(): Promise<void> {
  if (!(await academyRemovalGate.read())) throw coded.notFound("identity_not_found", "not found");
}

/** What a removal did: counts only, never a name, an address or a key. */
export interface AcademyAccessEnded {
  /** The person whose access ended (`usr_…`). */
  userId: string;
  /** The membership's status now. */
  status: "removed" | "left";
  cause: EndCause;
  sessionsEnded: number;
  sessionsMoved: number;
  grantsRevoked: number;
  invitesRevoked: number;
  apiKeysRevoked: number;
}

interface MembershipFacts {
  id: string;
  status: string;
}

/** The person's membership row in the academy (any status), or null: RLS keeps it to the academy. */
async function membershipIn(tenantId: string, userUuid: string): Promise<MembershipFacts | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<MembershipFacts[]>(
      `SELECT id::text AS id, status FROM memberships WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
      [fromPublicId("tenant", tenantId), userUuid],
    ),
  );
  return rows[0] ?? null;
}

/**
 * Run `fn` holding the academy's removal lock: a transaction-scoped advisory lock in identity's
 * database, keyed by the academy, released when the transaction ends (commit, rollback, or the
 * connection dropping), so a crash can't leave it held. Every "Remove from academy" and "Leave this
 * academy" reads the owners, judges the owner rules and ends the access inside it, so a second
 * request in the same academy waits and then judges on the owners the first one left (ACA-2773 D3).
 */
export async function underAcademyRemovalLock<T>(
  tenantId: string,
  fn: () => Promise<T>,
): Promise<T> {
  // Keyed by the academy's uuid, never by the spelling the request carried: public ids decode
  // without regard to case, so `ten_ABC…` and `ten_abc…` must take the same lock (ACA-2769 e1v).
  const key = `academy-removal:${fromPublicId("tenant", tenantId)}`;
  const tx = await db.begin();
  try {
    await tx.exec`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const out = await fn();
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** A user id from a request in its one spelling, or not_found (value-free) for anything else. */
function targetOf(userId: string): string {
  const target = canonicalUserId(userId);
  if (!target) throw coded.notFound("identity_member_not_found", "member not found");
  return target;
}

/** Turn a rule's refusal into the API error the apps read. */
function refusalError(r: RemovalRefusal) {
  return r.kind === "permission_denied"
    ? coded.permissionDenied(r.code, r.message)
    : coded.failedPrecondition(r.code, r.message);
}

/**
 * The steps 1 to 5 above, for one person in the academy `a` is bound to. Every call it makes to
 * another service carries `a` itself, never the request's own AuthData: an account deletion runs it
 * for each of the person's academies from one request (or from the erase cron, with none), each
 * time with AuthData bound to that academy (account-deletion-access.ts).
 */
export async function endAccess(
  a: AuthData & { tenantID: string },
  input: { userId: string; cause: EndCause; via: EndVia; rootPath: string },
): Promise<AcademyAccessEnded> {
  // The academy in its one spelling (lower case): a session row may carry another spelling of the
  // same id, and every session comparison below is made on lower case (ACA-2769 e1v).
  const tenantId = toPublicId("tenant", fromPublicId("tenant", a.tenantID));
  const userUuid = fromPublicId("user", input.userId);
  const userId = toPublicId("user", userUuid);
  const status = endedStatusOf(input.cause);
  const orm = await getOrm();

  // 1. The membership: from here on every request, switch and key in the academy is refused.
  const change = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<MembershipFacts[]>(
      `SELECT id::text AS id, status FROM memberships
        WHERE tenant_id = ?::uuid AND user_id = ?::uuid FOR UPDATE`,
      [fromPublicId("tenant", tenantId), userUuid],
    );
    if (!row || row.status === "removed" || row.status === "left") return null;
    const [done] = await em.execute<{ ended_at: Date }[]>(
      `UPDATE memberships SET status = ?, ended_at = now(), ended_by = ?, end_cause = ?,
          ended_via = ?
        WHERE id = ?::uuid RETURNING ended_at`,
      [status, a.userID, input.cause, input.via, row.id],
    );
    return { id: row.id, before: row.status, endedAt: done ? new Date(done.ended_at) : new Date() };
  });

  // Steps 2 to 5 each run even when an earlier one failed (ACA-2769 cv): every one only takes
  // something away, so going on is always the safer way. The first failure is thrown at the end.
  const steps = endSteps((step, e) =>
    warn("academy access end: a step failed; the others still ran", {
      step,
      userId,
      tenantId,
      cause: input.cause,
      error: e instanceof Error ? e.message : String(e),
    }),
  );

  // 2. Grants and pending staff invites (iam, bound by the same AuthData).
  const { grantsRevoked, invitesRevoked } = await steps.run(
    "grants",
    async () => {
      const account = await db.queryRow<{ email: string }>`
        SELECT email FROM "user" WHERE id = ${userUuid}`;
      return iam.endMemberAccess(
        {
          subjectUserId: userId,
          email: account ? normalizeEmail(account.email) : null,
          cause: input.cause,
        },
        { authData: a },
      );
    },
    { grantsRevoked: 0, invitesRevoked: 0 },
  );

  // ACA-2919: the academy's stamp, before any session ends (the one mechanism, token-revocation.ts).
  // When it can't be written the removal still answers an error (thrown at the end), so it never
  // answers "done" while an old token could still act here. Repeating a removal moves it again; the
  // person has no membership here by then. An account deletion moves the person's stamp for every
  // academy at once (a deleted account keeps no credential anywhere); the stamp names no academy then
  // (token-revocation.ts).
  await steps.run(
    "token_stamp",
    async () => {
      await revokeTokensBefore(
        input.cause === "account_deleted"
          ? { userId, cause: input.cause, actorId: a.userID }
          : { userId, tenantId, cause: input.cause, actorId: a.userID },
      );
    },
    undefined,
  );

  // 3. Sessions: ended, or moved to the default academy (the oldest membership still active).
  const noSessions: SessionPlan = { end: [], move: [], moveTo: null };
  const plan = await steps.run(
    "sessions",
    async () => {
      const sessions = await db.queryAll<{
        id: string;
        activeTenantId: string | null;
        impersonated: boolean;
        hostBound: boolean;
      }>`
        SELECT id, lower("activeTenantId") AS "activeTenantId",
          "impersonationId" IS NOT NULL AS impersonated,
          ("realmKind" IS NOT NULL OR "customHost" IS NOT NULL) AS "hostBound"
        FROM "session" WHERE "userId" = ${userUuid} AND lower("activeTenantId") = ${tenantId}`;
      const remaining = await activeMembershipsOf(userId);
      const planned = planSessions(tenantId, sessions, remaining[0]?.tenantId ?? null);
      if (planned.end.length)
        await db.exec`
          DELETE FROM "session" WHERE "userId" = ${userUuid} AND id = ANY(${planned.end}::text[])`;
      if (planned.move.length && planned.moveTo)
        await db.exec`
          UPDATE "session" SET "activeTenantId" = ${planned.moveTo}
          WHERE "userId" = ${userUuid} AND id = ANY(${planned.move}::text[])
            AND lower("activeTenantId") = ${tenantId}`;
      return planned;
    },
    noSessions,
  );

  // 4. API keys the person made in the academy (dead already: their creator is no longer a member).
  // `created_by` and `revoked_by` are text (Better Auth's user id, the bare uuid, as api-keys.ts
  // writes them): compared and written as text. A `::uuid` cast here made the statement fail for
  // every removal ("operator does not exist: text = uuid", ACA-2769), after steps 1 to 3 had run.
  const keys = await steps.run(
    "api_keys",
    () =>
      withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ id: string; name: string }[]>(
          `UPDATE api_keys SET revoked_at = now(), revoked_by = ?::text
            WHERE created_by = ?::text AND revoked_at IS NULL RETURNING id::text AS id, name`,
          [tryFromPublicId("user", a.userID), userUuid],
        ),
      ),
    [] as { id: string; name: string }[],
  );
  // An account deletion names no key: the key's name was chosen by the person who is leaving.
  const accountDeleted = input.cause === "account_deleted";
  await steps.run(
    "api_key_audit",
    async () => {
      for (const k of keys) {
        const keyId = toPublicId("apiKey", k.id);
        await recordAudit(a, tenantId, {
          action: "api_key.revoked",
          scopePath: input.rootPath,
          target: { type: "api_key", id: keyId, label: accountDeleted ? null : k.name },
          reason: accountDeleted ? "creator deleted their account" : "creator no longer has access",
          dedupeKey: `api_key.revoked:${keyId}`,
        });
      }
    },
    undefined,
  );

  // 4b. What the person holds in the academy without a session (ACA-2769 e1v): their open family
  // and own-login invites (accepting one would make the membership active again and bring the
  // guardian grants back), and their calendar feed links (fetched with no sign-in, so the
  // membership check never runs on them). Both services revoke and audit their own rows, bound by
  // the same AuthData; a second call is a no-op.
  //
  // ACA-2769 b1 (SAFEGUARDING): their guardian links in the academy end first (kept for the record
  // with when, who and the cause category), and the academy holds their return: any later path that
  // finds the same person (a sibling's registration, staff linking, an import) makes a pending link
  // and an invite that waits for staff to confirm it, never an active link or a grant.
  const { linksEnded: guardianLinksEnded } = await steps.run(
    "guardian_links",
    () => people.endGuardianLinks({ subjectUserId: userId, cause: input.cause }, { authData: a }),
    { linksEnded: 0 },
  );
  const { invitesRevoked: familyInvitesRevoked } = await steps.run(
    "family_invites",
    () => people.endFamilyInvites({ subjectUserId: userId }, { authData: a }),
    { invitesRevoked: 0 },
  );
  const { feedsRevoked } = await steps.run(
    "calendar_feeds",
    () => scheduling.endMemberFeeds({ subjectUserId: userId }, { authData: a }),
    { feedsRevoked: 0 },
  );
  // ACA-2769 c1 (CTO ruling 1 Dec 2026): every live pickup code the person issued here is cancelled
  // (a code is a bearer secret at the gate; it would still release a child). Ids and a count only.
  const { codesCancelled: pickupCodesCancelled } = await steps.run(
    "pickup_codes",
    () => safety.endIssuedPickupCodes({ subjectUserId: userId }, { authData: a }),
    { codesCancelled: 0 },
  );

  // 5. One audit entry, one security event, the owners' notice.
  const membershipId = change ? toPublicId("tenantMember", change.id) : null;
  const endedAt = (change?.endedAt ?? new Date()).toISOString();
  if (change)
    await steps.run(
      "audit",
      () =>
        recordAudit(a, tenantId, {
          action: auditActionOf(input.cause),
          scopePath: input.rootPath,
          target: { type: "user", id: userId, label: null },
          changes: [{ field: "status", before: change.before, after: status, class: "public" }],
          dedupeKey: `${auditActionOf(input.cause)}:${membershipId}:${endedAt}`,
        }),
      undefined,
    );
  const counts = {
    sessionsEnded: plan.end.length,
    sessionsMoved: plan.move.length,
    grantsRevoked,
    invitesRevoked,
    apiKeysRevoked: keys.length,
  };
  const held = { guardianLinksEnded, familyInvitesRevoked, feedsRevoked, pickupCodesCancelled };
  const stepsFailed = steps.failed.length;
  if (
    change ||
    stepsFailed ||
    [...Object.values(counts), ...Object.values(held)].some((n) => n > 0)
  )
    await recordSecurityEvent({
      action: "academy_access.ended",
      actorId: a.userID,
      subjectId: userId,
      realm: { kind: "academy", id: tenantId },
      details: { cause: input.cause, ...counts, ...held, stepsFailed },
    });
  if (keys.length)
    await steps.run(
      "owners_notice",
      async () => {
        const owners = await iam.rootOwners({ authData: a });
        await sendIntents(
          (r, o) => notifications.emitIntents(r, o ?? { authData: a }),
          apiKeysRevokedIntents({
            owners: owners.userIds,
            creatorUserId: userId,
            revoked: keys.length,
            dedupeKey: `${membershipId ?? userId}:${endedAt}`,
            at: endedAt,
          }),
          "identity",
        );
      },
      undefined,
    );
  // Every step ran; the first failure is the answer (a removal is retried, a deletion's academy is
  // counted as failed and the erase job runs it again, each step a no-op where it already ran).
  steps.rethrow();
  return { userId, status, cause: input.cause, ...counts };
}

interface RemoveFromAcademyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The person to remove (`usr_…`): a hint, checked against the caller's academy. */
  userId: string;
}

/**
 * "Remove from academy". An owner or admin (`iam.grants.manage` on the academy root) with a second
 * factor proved in the last few minutes ends another person's access to the session's academy.
 * Only an owner removes an owner; the caller removes themself only by leaving. A person who is not
 * (and never was) a member of this academy answers not_found, whatever academy they belong to. The
 * id is compared in its one spelling, and the owner rules are judged under the academy's lock.
 */
export const removeFromAcademy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/academy/members/:userId/remove",
  },
  async (req: RemoveFromAcademyRequest): Promise<AcademyAccessEnded> =>
    guard(async () => {
      const a = tenantCaller();
      await requireAcademyRemoval();
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      requireFreshSecondFactor(a);
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "identity_idempotency_key_is_required",
          "Idempotency-Key is required",
        );
      const target = targetOf(req.userId);
      const member = await membershipIn(a.tenantID, fromPublicId("user", target));
      if (!member) throw coded.notFound("identity_member_not_found", "member not found");
      const key = req.idempotencyKey;
      return underAcademyRemovalLock(a.tenantID, async () => {
        const owners = (await iam.rootOwners()).userIds;
        const refused = removalRefusal({ actorUserId: a.userID, targetUserId: target, owners });
        if (refused) throw refusalError(refused);
        return idempotent(
          idempotencyStore,
          {
            tenant: a.tenantID,
            actor: idempotencyActor(a),
            op: `removeFromAcademy:${target}`,
            key,
          },
          () =>
            endAccess(a, { userId: target, cause: "removed", via: "academy", rootPath: root.path }),
        );
      });
    }),
);

interface LeaveAcademyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

/**
 * "Leave this academy". The member leaves the academy their session is in (never one named in the
 * request), after a second factor proved in the last few minutes. The academy's only owner can't
 * leave it: they make someone else an owner first (judged under the academy's lock, so two owners
 * leaving at once can't both go). The same effects as a removal, the caller's own sessions included.
 */
export const leaveAcademy = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/identity/academy/leave" },
  async (req: LeaveAcademyRequest): Promise<AcademyAccessEnded> =>
    guard(async () => {
      const a = tenantCaller();
      await requireAcademyRemoval();
      requireFreshSecondFactor(a);
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "identity_idempotency_key_is_required",
          "Idempotency-Key is required",
        );
      const key = req.idempotencyKey;
      const root = await tenancy.rootScope();
      return underAcademyRemovalLock(a.tenantID, async () => {
        const owners = (await iam.rootOwners()).userIds;
        const refused = leaveRefusal({ userId: a.userID, owners });
        if (refused) throw refusalError(refused);
        return idempotent(
          idempotencyStore,
          {
            tenant: a.tenantID,
            actor: idempotencyActor(a),
            op: "leaveAcademy",
            key,
          },
          () =>
            endAccess(a, { userId: a.userID, cause: "left", via: "academy", rootPath: root.path }),
        );
      });
    }),
);

interface EndAcademyAccessRequest {
  /** The person losing access (`usr_…`). */
  userId: string;
  /** `removed` (an organization owner or admin) or `deprovisioned` (its directory). */
  cause: "removed" | "deprovisioned";
}

/**
 * Internal (tenancy, organization access): the organization was the person's only way into the
 * academy the AuthData is bound to, and it was taken away. Runs the same removal, recorded as the
 * organization's (`ended_via = 'organization'`: the organization giving access back brings the
 * person back). An academy the person has no membership row in is skipped (nothing to end).
 */
export const endAcademyAccess = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/academy-access/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndAcademyAccessRequest): Promise<{ ended: AcademyAccessEnded | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const userId = canonicalUserId(req.userId);
      if (!userId || (req.cause !== "removed" && req.cause !== "deprovisioned"))
        throw coded.invalidArgument("identity_invalid_argument", "a user id and a known cause");
      if (!(await membershipIn(a.tenantID, fromPublicId("user", userId)))) return { ended: null };
      const root = await tenancy.rootScope();
      return {
        ended: await endAccess(a, {
          userId,
          cause: req.cause,
          via: "organization",
          rootPath: root.path,
        }),
      };
    }),
);
