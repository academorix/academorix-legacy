/**
 * @file endpoints.ts
 * @description Purpose: iam's grant endpoints: list, read, give, change and revoke access on scope nodes, the permission check, and the resolve path behind the authHandler.
 * Boundary: grants and decisions only; restricted roles (dsl) are never given by someone who doesn't hold them (whatever conditions the grant carries; a change never drops a condition to widen a grant to one, ACA-2885 B1, nor gives a restricted grant more time or brings an ended one back, ACA-2885 B2), never back up the chain of who handed the role to whom (ACA-2881, ACA-2885), and never to someone who asked or cancelled a safeguarding-lead request in the last 90 days unless another academy-wide owner confirmed it (ACA-2885, dsl-confirmations.ts). Owner rank (the owner role, an owner-only permission, a custom role holding one) is given only by an owner over that node in their own session, never an admin, and a refusal is audited (ACA-2894, owner-rank.ts, flag `iam.ownerRank`); a restricted grant's end is never moved later, its refusal in plain catalogue words (`iam_grant_more_time_refused`). A restricted grant's conditions change only for someone who holds what it gives at its node, and never by removing or swapping a condition, holder or not (ACA-2910, `conditionChangeRefusal`, `iam_you_cannot_give`, nothing written).
 * Runtime: Encore service (iam); listed in service.declaration.ts handWritten (api.ts is generated).
 * Governing contract: services/platform/iam/AGENTS.md; @academorix/iam catalog.
 */
import { parseIsoDateTime, roleAllowedFor } from "@academorix/domain";
import { academorixIam, check as iamCheck, type AcademorixPermission } from "@academorix/iam";
import {
  assertLtreePath,
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  withScope,
  withTenant,
} from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { identity, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import {
  requireFreshStrongSecondFactor,
  secondFactorRuleApplies,
} from "../../../../../service-kit/step-up";
import { requireStepUpFor } from "../../../../../service-kit/step-up-policy";
import { stepUpReaders } from "../services/step-up-readers.service";
import { roleChangeIntents } from "../functions/role-notices.function";
import { roleChangeAct } from "../functions/step-up-role-act.function";
import { scopeChanged, type ScopeChangedV1 } from "../../../../../tenancy/src/infra/topics";
import { recordAudit } from "../../iam/functions/audit-publish.function";
import {
  can,
  requirePermission,
  scopeWithinGrants,
  tenantCaller,
  toIamGrants,
} from "../../../../../service-kit/authz";
import { raw } from "@mikro-orm/core";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { limitedConferred, limitedGrantRefusal, staffLimitsOf } from "./staff-limits.action";
import { GrantRow, type Grant } from "../../../database/entities/entities";
import {
  bumpVersion,
  grantWire,
  authorityOnlyIn,
  resolveGrants,
  restrictedConferred,
  restrictedExtension,
  restrictedWidening,
  validateGrant,
  type GrantWire,
  type Resolved,
} from "../services/grants.service";
import {
  guardDslGrant,
  refuseForConfirmation,
  spendConfirmation,
  type GuardResult,
} from "./dsl-confirmations";
import {
  conditionChangeRefusal,
  isRoundTrip,
  unheldConferred,
  unheldGiveRefusal,
} from "./dsl-nominations-rules";
import { dslFacts, lockAcademy } from "./dsl-store";
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import {
  customRoleIdOf,
  isCustomRole,
} from "../../custom_roles/functions/custom-roles-core.function";
import { loadCustomRole, refuseAbove } from "../../custom_roles/actions/custom-roles.action";
import { assertStaffLoginRoom } from "./founder.action";
import { assertGuestMayHoldAcademyGrant } from "./org-guest-grants";
import { getOrm } from "../../../database/orm";
import {
  grantInForce,
  ownerGrantEditProblem,
  ownerGrantGiveProblem,
  ownerGrantRevokeProblem,
  ownersAt,
  type GrantFact,
  type OwnerGrantRefusal,
} from "./ownership-grants";
import { refuseNonPerson } from "./ownership-transfer";
import { givesOwnerRank, ownerRankRefusal } from "./owner-rank";
import { ownerRankOn } from "./owner-rank-flag";
import { rebaseParams, rebaseSql } from "../../../../../service-kit/ltree";

/*
 * ACA-2774: the owner role is guarded on every grant path (ownership-grants.ts). Only an owner gives
 * it (a co-owner), edits it or takes it away; it never ends by a date or narrows by a condition; the
 * academy's last owner is never removed (ownership is handed over with a transfer,
 * ownership-transfer.ts); the owner-only permission is never a grant of its own. Before, an admin
 * (who holds iam.grants.manage) could give themself the owner role or take the owner's away.
 *
 * Giving, editing or removing an owner grant asks what a transfer asks (`requireOwnerChangeProof`):
 * a person signed in as themself with a fresh strong second factor. A given or removed owner grant
 * is told by security mail to the person and to every other owner (`tellOwnerChange`), so a stolen
 * owner session can neither add an owner and remove the real one quietly nor do it at all without
 * the owner's own authenticator or passkey.
 */

/**
 * ACA-2774: the proof an owner-role change needs, as an ownership transfer's offer and accept do: a
 * person signed in as themself (never a support session, an API key, a read-only or a job's
 * AuthData: `iam_ownership_person_only`), with a fresh strong second factor (an authenticator code,
 * a backup code or a passkey, never the emailed code: `step_up_required`, or
 * `step_up_authenticator_required` when the account has none to prove). AuthData the server built
 * itself (a seed, a test world: a session method with no session id, which the authHandler never
 * produces) has no person to prove a factor and passes, as for the enrolment rule
 * (lib/step-up.ts `secondFactorRuleApplies`). Called after the permission and owner checks, so a
 * caller who may not change the owner role learns nothing about it.
 *
 * ACA-3565: while the "Confirm it's you" policy is on, an owner-role change is the always-asked
 * `ownershipTransfer` act, as a transfer's offer and accept are: asked every time, and the proof is
 * single-use in identity's ledger (one confirmation never gives two owner grants). The fresh check
 * above is today's guard (`whenOff`), kept only for a member's own sign-in, so server-built AuthData
 * passes as before; a delegated member with no session (a chat, an outside app) is refused.
 */
async function requireOwnerChangeProof(a: AuthData): Promise<void> {
  refuseNonPerson(a);
  await requireStepUpFor(a, "ownershipTransfer", stepUpReaders(a.tenantID), {
    whenOff: secondFactorRuleApplies(a)
      ? () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled())
      : undefined,
  });
}

/**
 * A held custom role's permissions for `roleChangeAct`, or null when `role` is not a custom role
 * or they can't be read (then the change counts as privileged: fail closed).
 */
async function customPermissionsOf(
  a: AuthData & { tenantID: string },
  role: string | null | undefined,
): Promise<string[] | null> {
  if (!isCustomRole(role)) return null;
  try {
    return (await loadCustomRole(a, customRoleIdOf(role))).permissions;
  } catch {
    return null;
  }
}

/** The users who own the academy now (an active owner grant on its root, either way). */
async function rootOwnerIds(a: { tenantID: string }, rootId: string): Promise<string[]> {
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.find(GrantRow, { role: "owner", revokedAt: null }, { filters: { scope: false } }),
  );
  return [...ownersAt(rows.map(factOfRow), rootId, new Date())];
}

/**
 * ACA-2774: an owner grant given or removed, told on the accounts it touches by security mail
 * (identity ownership-change.ts): the person it was given to on the root ("received") or taken from
 * ("removed"), and every other owner of the academy ("owners_changed"). Best effort, after the
 * change committed: a failed hand-off never fails the grant. The grant's id and the change are the
 * dedupe, so a retry tells once.
 */
async function tellOwnerChange(
  a: { tenantID: string; userID: string },
  change: "given" | "revoked",
  g: { id: string; subjectUserId: string; scopeId: string },
  rootId: string,
): Promise<void> {
  const dedupe = `${g.id}:${change}`;
  const tellOne = async (userId: string, event: "received" | "removed" | "owners_changed") => {
    try {
      await identity.ownershipChange({ userId, event, dedupe, actorUserId: a.userID });
    } catch (e) {
      warn("owner grant: account change not told", {
        event,
        error: e instanceof Error ? e.name : "error",
      });
    }
  };
  if (g.scopeId === rootId)
    await tellOne(g.subjectUserId, change === "given" ? "received" : "removed");
  let owners: string[] = [];
  try {
    owners = await rootOwnerIds(a, rootId);
  } catch (e) {
    warn("owner grant: owners not read", { error: e instanceof Error ? e.name : "error" });
  }
  for (const u of owners) if (u !== g.subjectUserId) await tellOne(u, "owners_changed");
}
const OWNER_GRANT_REFUSALS: Record<OwnerGrantRefusal, () => Error> = {
  owner_by_transfer_only: () =>
    coded.failedPrecondition(
      "iam_owner_by_transfer_only",
      "the right to hand the academy over comes only with the owner role",
    ),
  owner_change_needs_owner: () =>
    coded.permissionDenied(
      "iam_owner_change_needs_owner",
      "only an owner can change or remove an owner's access",
    ),
  owner_never_ends: () =>
    coded.invalidArgument(
      "iam_owner_never_ends",
      "the owner role has no end date or conditions: hand ownership over instead",
    ),
  last_owner: () =>
    coded.failedPrecondition(
      "iam_last_owner",
      "an academy needs an owner: hand ownership over before removing this one",
    ),
};

/** A grant row as the ownership rules read it. */
function factOfRow(g: Grant): GrantFact {
  return {
    id: g.id,
    subjectUserId: g.subjectUserId,
    role: g.role ?? null,
    permission: g.permission ?? null,
    scopeId: g.scopeId,
    scopePath: g.scopePath,
    originAccountId: g.originAccountId ?? null,
    startsAt: g.startsAt ?? null,
    expiresAt: g.expiresAt ?? null,
    revokedAt: g.revokedAt ?? null,
  };
}

interface ListGrantsRequest {
  subjectUserId?: Query<"subjectUserId">;
  /** Only grants at or under this path (inside the caller's grants). */
  scopePath?: Query<"scopePath">;
  includeRevoked?: Query<boolean, "includeRevoked">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/** Grants visible to the caller (under their granted paths), newest first. `iam.grants.view`. */
export const listGrants = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/iam/grants" },
  async (req: ListGrantsRequest): Promise<{ items: GrantWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "iam.grants.view", null);
      const limit = pageLimit(req.limit);
      const cursor = decodeCursor(req.cursor);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.subjectUserId) where.subjectUserId = req.subjectUserId;
        if (!req.includeRevoked) where.revokedAt = null;
        if (req.scopePath) {
          const path = scopeWithinGrants(a, assertLtreePath(req.scopePath));
          if (!path)
            throw coded.invalidArgument(
              "iam_scopepath_is_outside_your_access",
              "scopePath is outside your access",
            );
          where.$and = [{ [raw((al) => `${al}.scope_path <@ ?::ltree`, [path])]: [] }];
        }
        if (cursor)
          where.$or = [
            { createdAt: { $lt: new Date(String(cursor.k)) } },
            { createdAt: new Date(String(cursor.k)), id: { $lt: cursor.id } },
          ];
        const rows = await em.find(GrantRow, where, {
          orderBy: { createdAt: "desc", id: "desc" },
          limit: limit + 1,
        });
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map((g) => grantWire(g)),
          nextCursor:
            rows.length > limit && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id })
              : null,
        };
      });
    }),
);

/** One grant. notFound outside the caller's tenant or granted paths. */
export const getGrant = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/iam/grants/:id" },
  async ({ id }: { id: string }): Promise<GrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "iam.grants.view", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const g = await em.findOne(GrantRow, { id: id as never });
        if (!g) throw coded.notFound("iam_grant_not_found", "grant not found");
        return grantWire(g);
      });
    }),
);

interface CreateGrantRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  subjectUserId: string;
  role?: string | null;
  permission?: string | null;
  scopeId: string;
  conditions?: string[];
  startsAt?: string | null;
  expiresAt?: string | null;
  note?: string | null;
}

/** Give a role (or one permission) on a scope node. `iam.grants.manage` on that node. */
export const createGrant = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/grants" },
  async (req: CreateGrantRequest): Promise<GrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.subjectUserId);
      if (req.startsAt) parseIsoDateTime(req.startsAt, "startsAt");
      if (req.expiresAt) parseIsoDateTime(req.expiresAt, "expiresAt");
      if (!req.role === !req.permission)
        throw coded.invalidArgument(
          "iam_give_exactly_one_of_role",
          "give exactly one of role or permission",
        );
      const scope = await tenancy.resolveScope({ scopeId: req.scopeId });
      // ACA-2774: the owner role is given only by an owner (a co-owner), never an admin; the
      // owner-only permission never as a grant of its own.
      const ownerProblem = ownerGrantGiveProblem({
        role: req.role ?? null,
        permission: req.permission ?? null,
        callerOwns: can(a, "settings.ownership.transfer", scope.path),
        expiresAt: req.expiresAt ?? null,
        conditions: req.conditions ?? [],
      });
      if (ownerProblem) throw OWNER_GRANT_REFUSALS[ownerProblem]();
      requirePermission(a, "iam.grants.manage", scope.path);
      // A co-owner hands control of the academy: a person with a fresh strong second factor (with
      // the policy on, a confirmation of its own, asked every time).
      if (req.role === "owner") await requireOwnerChangeProof(a);
      // The business type sets the grantable roles (row 2.49, as on invites): a gym has no
      // head coach. The tenant comes from AuthData, never the request.
      let customPermissions: string[] | null = null;
      if (isCustomRole(req.role)) {
        // ADR 0032: the role must exist here, and the giver must hold all of it at this node.
        const cr = await loadCustomRole(a, customRoleIdOf(req.role));
        refuseAbove(a, cr.permissions, scope.path);
        customPermissions = cr.permissions;
      } else if (req.role) {
        const profile = (await tenancy.academyProfile({ tenantId: a.tenantID })).academy;
        if (!roleAllowedFor(profile?.businessType ?? "academy", req.role))
          throw coded.invalidArgument(
            "iam_this_role_is_not_available",
            "This role isn't available for your type of business",
          );
      }
      // ACA-3565 (CTO 3 Dec): giving admin, or a role or permission that can do an always-asked
      // act, is always asked (`privilegedRole`); any other role or permission asks when the
      // academy chose so (`roleChange`). Making someone an owner is always asked, just above.
      if (req.role !== "owner")
        await requireStepUpFor(
          a,
          roleChangeAct({ role: req.role, permission: req.permission, customPermissions }),
          stepUpReaders(a.tenantID),
        );
      const now = new Date();
      const draft: GrantWire = {
        id: newPublicId("grant"),
        subjectUserId: req.subjectUserId,
        role: req.role ?? null,
        permission: req.permission ?? null,
        scopeId: scope.id,
        scopePath: scope.path,
        conditions: req.conditions ?? [],
        startsAt: req.startsAt ?? null,
        expiresAt: req.expiresAt ?? null,
        note: req.note ?? null,
        status: "active",
        createdAt: now.toISOString(),
        revokedAt: null,
      };
      // Oversight's keys belong to an authority's officials (ACA-878): never given inside an academy.
      if (authorityOnlyIn(draft).length)
        throw coded.invalidArgument(
          "iam_not_an_academy_permission",
          "this permission is not available in an academy",
        );
      const problems = validateGrant(draft);
      if (problems.length) throw coded.invalidArgument("iam_invalid_argument", problems[0]!);
      // ACA-2894: only an owner gives owner rank (the owner role, an owner-only permission, or a
      // custom role holding one), at any node, in their own session; an admin never can. Behind
      // `iam.ownerRank` (read only for such a grant, or a dsl grant's self-made owner rule below).
      const ownerRank = givesOwnerRank({
        role: draft.role,
        permission: draft.permission,
        customPermissions,
      });
      const conferred = restrictedConferred(draft);
      // ACA-1372: staff under 18 and volunteers are never given medical, safeguarding or payroll
      // access (the resolve path also strips it from anything they hold). Nothing is written.
      const limits = await withTenant(await getOrm(), a, (em) =>
        staffLimitsOf(em, req.subjectUserId),
      );
      const limitRefusal = limitedGrantRefusal(
        limits,
        limitedConferred(draft, customPermissions),
        now,
      );
      if (limitRefusal) throw limitRefusal;
      const givesDsl = conferred.includes("safeguarding.cases.read");
      const rankRules = ownerRank || givesDsl ? await ownerRankOn() : false;
      const rankRefusal =
        ownerRank && rankRules
          ? ownerRankRefusal({
              role: draft.role,
              permission: draft.permission,
              customPermissions,
              scopePath: scope.path,
              callerGrants: a.grants,
              supportSession: !!a.actingFor,
              now,
            })
          : null;
      if (rankRefusal) {
        // Every refusal is audited: who, for whom, what, the rule and the outcome (ids only).
        await recordAudit(a, a.tenantID, {
          action: "grant.refused",
          scopePath: scope.path,
          target: { type: "grant", id: draft.id, label: draft.role ?? draft.permission ?? null },
          changes: [
            { field: "subjectUserId", after: req.subjectUserId, class: "internal" },
            {
              field: draft.role ? "role" : "permission",
              after: draft.role ?? draft.permission,
              class: "public",
            },
            { field: "scopePath", after: scope.path, class: "public" },
            { field: "rule", after: rankRefusal, class: "public" },
            { field: "outcome", after: "refused", class: "public" },
          ],
          reason: null,
          idempotencyKey: req.idempotencyKey,
        });
        throw coded.permissionDenied(
          "iam_owner_change_needs_owner",
          "Only an owner can make someone an owner or give an owner's access.",
        );
      }
      // No escalation (rank-bounded): a restricted permission can only be given by someone who
      // holds it there, whatever conditions the grant carries (a condition can be removed later;
      // ACA-2885 B1). Answered before the round-trip and 90-day checks (r10, the stricter order):
      // an owner (never holding the case read) names the lead through a request, whose acceptance
      // asks for the confirmation (`unheldConferred`, dsl-nominations-rules.ts).
      const unheld = unheldConferred(conferred, (p) =>
        can(a, p as AcademorixPermission, scope.path),
      );
      if (unheld) {
        // ACA-2926: the lead role's permission points to "Name the safeguarding lead" (the code
        // and the status stay; only the words and a `nextStep` detail change; nothing is written).
        const refusal = unheldGiveRefusal(
          unheld,
          academorixIam.rolesWith(unheld as AcademorixPermission),
        );
        const refused = coded.permissionDenied("iam_you_cannot_give", refusal.message);
        throw refusal.nextStep
          ? refused.withDetails({ ...refused.details, nextStep: refusal.nextStep })
          : refused;
      }
      // Only an active member of this academy can hold a grant; notFound, so no existence leak.
      const { member } = await identity.memberCheck({
        userId: req.subjectUserId,
        tenantId: a.tenantID,
      });
      if (!member) throw coded.notFound("iam_user_not_found", "user not found");
      // ACA-2881 / ACA-2885: the safeguarding lead role never travels back up the chain of who
      // handed it to whom (offers and direct dsl grants alike, dsl-nominations-rules.ts), whether
      // named through a request or given here by a lead; and someone who asked or cancelled a
      // request in the last 90 days gets it only once another academy-wide owner confirmed it.
      // Decided by the role or permission itself, never narrowed away by a condition (B1).
      const root = givesDsl ? await tenancy.rootScope() : null;
      if (root) {
        const facts = await dslFacts(a, req.subjectUserId, root.path, now);
        if (
          isRoundTrip({
            giver: a.userID,
            subject: req.subjectUserId,
            nominations: facts.nominations,
            dslGrants: facts.dslGrants,
            now,
          })
        )
          throw coded.failedPrecondition(
            "iam_dsl_round_trip",
            "This person asked you, or someone who asked you, to be the safeguarding lead. Ask someone else.",
          );
      }
      // CTO ruling c: in an academy of an organization that requires single sign-on, its guests
      // never hold owner, admin, a custom role ranking at admin or a management permission.
      await assertGuestMayHoldAcademyGrant(
        a.tenantID,
        { userId: req.subjectUserId },
        { role: req.role ?? null, permission: req.permission ?? null, customPermissions },
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createGrant",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the 90-day rule is the grant's own business rule.
          const orm = await getOrm();
          // ACA-2885: inside the helper, so a replay of a grant already given returns it as it was.
          // A refusal commits the confirmation request (its own transaction), then refuses.
          let dslCheck: GuardResult = { kind: "clear" };
          if (root) {
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            dslCheck = await withTenant(orm, a, async (em) => {
              await lockAcademy(em, tenantUuid);
              return guardDslGrant(em, {
                tenantUuid,
                subject: req.subjectUserId,
                grantor: a.userID,
                requestedBy: a.userID,
                nominator: null,
                via: "grant",
                nominationId: null,
                rootPath: root.path,
                now,
                selfMadeRule: rankRules,
              });
            });
            if (dslCheck.kind === "refused")
              return refuseForConfirmation(
                a,
                dslCheck,
                {
                  subject: req.subjectUserId,
                  grantor: a.userID,
                  via: "grant",
                  rootPath: root.path,
                },
                req.idempotencyKey,
              );
          }
          const confirmed = dslCheck.kind === "confirmed" ? dslCheck.confirmationId : null;
          const g = await withTenant(orm, a, async (em) => {
            // The academy's plan caps who can sign in to the console (Free: 1 staff login).
            await assertStaffLoginRoom(em, draft.role, req.subjectUserId);
            const row = em.create(GrantRow, {
              id: draft.id,
              tenantId: a.tenantID as never,
              scopeId: scope.id as never,
              scopePath: scope.path,
              subjectUserId: req.subjectUserId as never,
              role: draft.role,
              permission: draft.permission,
              conditions: draft.conditions,
              startsAt: draft.startsAt ? new Date(draft.startsAt) : null,
              expiresAt: draft.expiresAt ? new Date(draft.expiresAt) : null,
              note: draft.note,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              revokedAt: null,
              revokedBy: null,
            });
            await em.flush();
            // ACA-2885: a confirmed dsl grant spends its confirmation here, once, with the grant.
            if (confirmed) await spendConfirmation(em, confirmed, draft.id);
            await bumpVersion(
              em,
              fromPublicId("tenant", a.tenantID),
              fromPublicId("user", req.subjectUserId),
            );
            // ACA-2929: the event commits with the grant (iam's outbox), published just below.
            await stageGrantChange(em, a.tenantID, "given", row);
            return row;
          });
          await publishGrantChangesSoon(a.tenantID);
          await recordAudit(a, a.tenantID, {
            action: "grant.given",
            scopePath: g.scopePath,
            target: { type: "grant", id: g.id, label: g.role ?? g.permission ?? null },
            changes: [
              { field: "subjectUserId", after: g.subjectUserId, class: "internal" },
              {
                field: g.role ? "role" : "permission",
                after: g.role ?? g.permission,
                class: "public",
              },
              { field: "scopePath", after: g.scopePath, class: "public" },
            ],
            reason: req.note ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          await tellSubject(a, "granted", g, `grant.given:${g.id}`);
          if (g.role === "owner")
            await tellOwnerChange(a, "given", g, (await tenancy.rootScope()).id);
          return grantWire(g);
        },
      );
    }),
);

interface UpdateGrantRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  expiresAt?: string | null;
  note?: string | null;
  conditions?: string[];
}

/**
 * Change a grant's expiry, note or conditions. `iam.grants.manage` on its node. A restricted grant
 * is never widened by dropping a condition (B1) nor given more time (B2): revoke it and give a new one.
 * Its conditions change only for someone who could give it, and never by removing or swapping one
 * (ACA-2910, `conditionChangeRefusal`).
 */
export const updateGrant = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/iam/grants/:id" },
  async (req: UpdateGrantRequest): Promise<GrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.expiresAt) parseIsoDateTime(req.expiresAt, "expiresAt");
      // Authorise before the helper (C-37): a replay never runs the callback.
      const orm = await getOrm();
      const held = await withScope(orm, a, (em) =>
        em.findOne(GrantRow, { id: req.id as never, revokedAt: null }),
      );
      if (!held) throw coded.notFound("iam_grant_not_found", "grant not found");
      requirePermission(a, "iam.grants.manage", held.scopePath);
      const editProblem = ownerGrantEditProblem({
        role: held.role ?? null,
        callerOwns: can(a, "settings.ownership.transfer", held.scopePath),
        expiresAt:
          req.expiresAt === undefined
            ? (held.expiresAt ?? null)
            : req.expiresAt
              ? new Date(req.expiresAt)
              : null,
        conditions: req.conditions ?? held.conditions,
      });
      if (editProblem) throw OWNER_GRANT_REFUSALS[editProblem]();
      // An owner grant's change asks what giving one asks (`requireOwnerChangeProof`).
      if (held.role === "owner") await requireOwnerChangeProof(a);
      // ACA-3565 (CTO 3 Dec): a privileged grant's reach or end (admin, or a role or permission
      // that can do an always-asked act) is always asked, as giving it is; any other asks when
      // the academy chose so.
      else
        await requireStepUpFor(
          a,
          roleChangeAct({
            role: held.role,
            permission: held.permission,
            customPermissions: await customPermissionsOf(a, held.role),
          }),
          stepUpReaders(a.tenantID),
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateGrant",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the row's own existence.
          const { g, before } = await withScope(orm, a, async (em) => {
            const gInner2 = await em.findOne(GrantRow, { id: req.id as never, revokedAt: null });
            if (!gInner2) throw coded.notFound("iam_grant_not_found", "grant not found");
            const beforeInner = grantWire(gInner2);
            // ACA-2910: changing a restricted grant's conditions needs the right to give it (a
            // non-holder can't swap `own-records` for `own-teams` on a dsl grant), and never
            // widens it, for a holder either (removing a condition; revoke and give a new grant).
            // Answered before anything is changed or validated; nothing is written.
            if (req.conditions !== undefined) {
              const refusal = conditionChangeRefusal({
                conferred: restrictedConferred(beforeInner),
                before: beforeInner.conditions,
                after: req.conditions,
                giverHolds: (p) => can(a, p as AcademorixPermission, beforeInner.scopePath),
              });
              if (refusal)
                throw coded.permissionDenied(
                  "iam_you_cannot_give",
                  refusal.kind === "unheld"
                    ? "Only someone who holds this access can change its conditions."
                    : "Removing or swapping a condition would widen this access. Revoke the grant and give a new one instead.",
                );
            }
            if (req.expiresAt !== undefined)
              gInner2.expiresAt = req.expiresAt ? new Date(req.expiresAt) : null;
            if (req.note !== undefined) gInner2.note = req.note;
            if (req.conditions !== undefined) gInner2.conditions = req.conditions;
            const afterInner = grantWire(gInner2);
            const problems = validateGrant(afterInner);
            if (problems.length) throw coded.invalidArgument("iam_invalid_argument", problems[0]!);
            // ACA-2885 B1: dropping a condition never widens a grant to a restricted role (dsl,
            // owner, admin, medical): that would skip who may give it and the round-trip and
            // 90-day rules. Revoke it and give a new grant instead; nothing is written.
            const widened = restrictedWidening(beforeInner, afterInner);
            if (widened.length)
              throw coded.permissionDenied(
                "iam_you_cannot_give",
                `Removing this condition would give ${widened[0]}. Revoke the grant and give a new one instead.`,
              );
            // ACA-2885 B2: a restricted grant never gets more time here (a later or open end, or an
            // ended grant brought back): that would give the role again without who may give it
            // and the round-trip and 90-day rules. Ending it sooner stays allowed; nothing is written.
            // ACA-2894: plain words from the catalogue, never a raw permission key; revoke-and-regrant
            // stays the way to a new end date (no extension path).
            const extended = restrictedExtension(beforeInner, afterInner);
            if (extended.length)
              throw coded.permissionDenied(
                "iam_grant_more_time_refused",
                "Revoke this access and grant it again with the new end date.",
              );
            gInner2.updatedAt = new Date();
            await em.flush();
            await bumpVersion(
              em,
              fromPublicId("tenant", a.tenantID),
              fromPublicId("user", gInner2.subjectUserId),
            );
            return { g: gInner2, before: beforeInner };
          });
          await recordAudit(a, a.tenantID, {
            action: "grant.changed",
            scopePath: g.scopePath,
            target: { type: "grant", id: g.id, label: g.role ?? g.permission ?? null },
            changes: [
              {
                field: "expiresAt",
                before: before.expiresAt,
                after: g.expiresAt?.toISOString() ?? null,
                class: "public",
              },
              {
                field: "conditions",
                before: before.conditions,
                after: [...g.conditions],
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await tellSubject(a, "changed", g, `grant.changed:${g.id}:${g.updatedAt.getTime()}`);
          return grantWire(g);
        },
      );
    }),
);

/**
 * The staff member whose access changed is told (in-app + email): the role key only. Never when
 * they changed it themselves. Best effort, after the change committed: a failed hand-off never
 * fails the grant. The recipient is the grant's own subject, inside the caller's tenant.
 */
async function tellSubject(
  a: { tenantID: string; userID: string },
  change: "granted" | "changed" | "revoked",
  g: { subjectUserId: string; role?: string | null; permission?: string | null },
  dedupeKey: string,
): Promise<void> {
  await sendIntents(
    (r, o) => notifications.emitIntents(r, o),
    roleChangeIntents({
      actorUserId: a.userID,
      change,
      grant: g,
      dedupeKey,
      at: new Date().toISOString(),
    }),
    "iam",
  );
}

/** Revoke a grant (soft: the row stays for history). Idempotent: a second call is a no-op. */
export const revokeGrant = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/iam/grants/:id/revoke" },
  async ({ id }: { id: string }): Promise<GrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const root = await tenancy.rootScope();
      // An owner grant asks for the proof before anything changes (a grant's role never changes, so
      // the read before the transaction holds); the owner rules are checked again inside it.
      const live: Record<string, unknown> = { id, revokedAt: null };
      const held = await withScope(orm, a, (em) => em.findOne(GrantRow, live));
      if (held?.role === "owner") {
        requirePermission(a, "iam.grants.manage", held.scopePath);
        if (!can(a, "settings.ownership.transfer", held.scopePath))
          throw OWNER_GRANT_REFUSALS.owner_change_needs_owner();
        await requireOwnerChangeProof(a);
      } else if (held && !held.revokedAt) {
        // ACA-3565: taking a role or a permission away asks when the academy chose so (after the
        // permission check).
        requirePermission(a, "iam.grants.manage", held.scopePath);
        await requireStepUpFor(a, "roleChange", stepUpReaders(a.tenantID));
      }
      const { g, changed } = await withScope(orm, a, async (em) => {
        const gInner = await em.findOne(GrantRow, { id: id as never });
        if (!gInner) throw coded.notFound("iam_grant_not_found", "grant not found");
        requirePermission(a, "iam.grants.manage", gInner.scopePath);
        if (gInner.revokedAt) return { g: gInner, changed: false };
        if (gInner.role === "owner") {
          // ACA-2774: only an owner takes an owner grant away, and never the academy's last one.
          const now = new Date();
          const owners = (
            await em.find(
              GrantRow,
              { role: "owner", revokedAt: null },
              { filters: { scope: false } },
            )
          ).map(factOfRow);
          const self = factOfRow(gInner);
          const problem = ownerGrantRevokeProblem({
            role: self.role,
            onRoot: self.scopeId === root.id,
            callerOwns: can(a, "settings.ownership.transfer", self.scopePath),
            owners: ownersAt(owners, root.id, now),
            holderId: self.subjectUserId,
            holderOwnsOtherwise: owners.some(
              (o) =>
                o.id !== self.id &&
                o.subjectUserId === self.subjectUserId &&
                o.scopeId === root.id &&
                grantInForce(o, now),
            ),
          });
          if (problem) throw OWNER_GRANT_REFUSALS[problem]();
        }
        gInner.revokedAt = new Date();
        gInner.revokedBy = a.userID as never;
        gInner.updatedAt = gInner.revokedAt;
        await em.flush();
        await bumpVersion(
          em,
          fromPublicId("tenant", a.tenantID),
          fromPublicId("user", gInner.subjectUserId),
        );
        // ACA-2929: the event commits with the revocation (iam's outbox), published just below.
        await stageGrantChange(em, a.tenantID, "revoked", gInner);
        return { g: gInner, changed: true };
      });
      if (changed) await publishGrantChangesSoon(a.tenantID);
      if (changed)
        await recordAudit(a, a.tenantID, {
          action: "grant.revoked",
          scopePath: g.scopePath,
          target: { type: "grant", id: g.id, label: g.role ?? g.permission ?? null },
          changes: [{ field: "revokedAt", after: g.revokedAt!.toISOString(), class: "public" }],
          dedupeKey: `grant.revoked:${g.id}`,
        });
      if (changed) {
        await tellSubject(a, "revoked", g, `grant.revoked:${g.id}`);
        if (g.role === "owner") await tellOwnerChange(a, "revoked", g, root.id);
      }
      return grantWire(g);
    }),
);

interface CheckRequest {
  relation: string;
  object: { type: string; id: string; scopePath: string; ownerIds?: string[] };
}

/** `check(caller, relation, object)` — the server's answer; clients only hide UI with it. */
export const check = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/check" },
  async (req: CheckRequest): Promise<{ allowed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const allowed = iamCheck(
        toIamGrants(a),
        { id: a.userID },
        req.relation as AcademorixPermission,
        {
          type: req.object.type,
          id: req.object.id,
          scopePath: req.object.scopePath,
          ownerIds: req.object.ownerIds ?? [],
        },
      );
      return { allowed };
    }),
);

interface ResolveRequest {
  userID: string;
  tenantID: string;
}

/** Internal: the (user, tenant) grants for the authHandler. Cached by grantsVersion. */
export const resolve = api(
  { expose: false, method: "POST", path: "/internal/iam/resolve" },
  async (req: ResolveRequest): Promise<Resolved> =>
    guard(() => resolveGrants(req.userID, req.tenantID)),
);

/** Scope moves rewrite the denormalised scope_path of every grant under the old path. */
export async function onScopeMoved(msg: ScopeChangedV1): Promise<void> {
  if (msg.kind !== "moved" || !msg.oldPath) return;
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const users = await em.execute<{ subject_user_id: string }[]>(
      `UPDATE grants SET scope_path = ${rebaseSql("scope_path")}, updated_at = now()
        WHERE tenant_id = ?::uuid AND scope_path <@ ?::ltree RETURNING subject_user_id`,
      [...rebaseParams(msg.oldPath!, msg.path), tenantUuid, msg.oldPath],
    );
    for (const u of new Set(users.map((r) => r.subject_user_id)))
      await bumpVersion(em, tenantUuid, u);
  });
}

export const _scopeMoves = new Subscription(scopeChanged, "iam-rewrite-scope-paths", {
  handler: onScopeMoved,
});
