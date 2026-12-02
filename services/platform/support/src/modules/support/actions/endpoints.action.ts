import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import { caller, can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hasFreshSecondFactor } from "#lib/step-up";
import { operatorFactorPresent, operatorSessionBlock } from "#lib/support-access";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AccountGrantRow,
  ImpersonationRequestRow,
  ImpersonationSessionRow,
  OperatorRosterRow,
  SupportGrantRow,
} from "../../../database/entities/entities";
import { closeEnrolment } from "../../support_access/actions/internal.action";
import {
  auditTarget,
  endGrant,
  grantTarget,
} from "../../support_access/services/lifecycle.service";
import { notifyGrantor } from "../../support_access/services/notify.service";
import { getOrm } from "../../../database/orm";
import {
  effectiveStatus,
  GRANT_HOURS_RULE,
  isAcademyOwner,
  isGrantHours,
  isSpecialRoute,
  refuseInsideSession,
  rootPathOf,
  seesAcademyGrants,
  validReason,
  type GrantScope,
} from "../functions/policy.function";
import {
  academyGrant,
  accountGrant,
  activityOf,
  fromAcademy,
  fromAccount,
  grantWire,
  type AnyGrant,
} from "../services/store.service";
import type {
  SupportActivityWire,
  SupportGrantWire,
  SupportSessionWire,
} from "../functions/wire.function";
import { callerName, operatorName } from "./caller-name";

/*
 * Support Grants, the Grantor's side (spec 046, Requirements 1, 2, 4.3):
 *
 *   POST /support/grants                 create (account: any member; academy: the owner at the
 *                                        academy's root, `settings.ownership.transfer`; with the
 *                                        Special Allowance also `audit.reveal_special` there)
 *   GET  /support/grants                 my grants + my academy's grants for owners / admins
 *   PUT  /support/grants/:id/revoke      revoke (grantor, always; or `settings.ownership.transfer`
 *                                        at the root for another member's academy grant)
 *   GET  /support/grants/:id/activity    what support did under the grant
 *   GET  /support/session                the Operator Flag and the Acting-For Marker (banner)
 *
 * Nothing here is reachable from inside an Impersonation Session except GET /support/session:
 * support access is never managed as the member.
 */

const MAX_LIST = 50;

/** A grant support has not acted under yet. */
const noActivity = (): SupportGrantWire["activity"] => ({
  sessions: 0,
  lastEnteredAt: null,
  lastActionAt: null,
});

interface CreateGrantRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  scope: GrantScope;
  /** 1, 4, 24, 72 or 168 (7 days, the most); the apps start at 24 (owner decision P-11). */
  hours: number;
  /** Why support needs access (10–500 characters). */
  reason: string;
  /** Special Allowance: opens medical, safeguarding and clinical messages. Default off. */
  special?: boolean;
  /** Academy scope: the member support acts as (default: the owner). */
  impersonatedUserId?: string;
}

export const createGrant = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/support/grants" },
  async (req: CreateGrantRequest): Promise<SupportGrantWire> =>
    guard(async () => {
      const a = caller();
      refuseInsideSession(a);
      if (req.scope !== "account" && req.scope !== "academy")
        throw coded.invalidArgument(
          "support_scope_must_be_account_or_academy",
          "scope must be account or academy",
        );
      if (!isGrantHours(req.hours))
        throw coded.invalidArgument("support_grant_hours_rule", GRANT_HOURS_RULE);
      const reason = validReason(req.reason);
      const special = req.special === true;
      // An academy grant opens the whole academy to support: the owner's consent act, at the
      // academy's root (CTO ruling 28 Nov 2026), so an owner of one branch only is refused. With the
      // Special Allowance (medical, safeguarding, clinical messages) the grantor must also be a
      // special-category reader at the root.
      if (req.scope === "academy") {
        const root = rootPathOf(a.grantedPaths);
        if (!can(a, "settings.ownership.transfer", root))
          throw coded.permissionDenied(
            "support_only_academy_owner_can_grant_access",
            "only the academy's owner can grant access to the academy",
          );
        if (special && !can(a, "audit.reveal_special", root))
          throw coded.permissionDenied(
            "support_special_allowance_needs_special_reader",
            "only someone who may read special-category records for the whole academy can open them to support",
          );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `createGrant:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const expiresAt = new Date(now.getTime() + req.hours * 3_600_000);
          const id = newPublicId("supportGrant");
          const rootPath = rootPathOf(a.grantedPaths);
          let g: AnyGrant;
          if (req.scope === "academy") {
            const tenantId = a.tenantID!;
            if (!rootPath)
              throw coded.failedPrecondition(
                "support_academy_has_no_root_scope",
                "the academy has no root scope",
              );
            let impersonatedUserId = a.userID;
            let impersonatedName = await callerName(a);
            if (req.impersonatedUserId && req.impersonatedUserId !== a.userID) {
              const m = await identity.memberCheck({ userId: req.impersonatedUserId, tenantId });
              if (!m.member)
                throw coded.invalidArgument(
                  "support_that_person_is_not_member",
                  "that person is not a member of this academy",
                );
              impersonatedUserId = req.impersonatedUserId;
              impersonatedName = m.name ?? "";
            }
            const row = await withTenant(await getOrm(), a, async (em) => {
              const r = em.create(SupportGrantRow, {
                id: id as never,
                tenantId: tenantId as never,
                grantorUserId: a.userID as never,
                grantorName: await callerName(a),
                impersonatedUserId: impersonatedUserId as never,
                impersonatedName,
                rootPath,
                reason,
                special,
                hours: req.hours,
                status: "active",
                createdAt: now,
                expiresAt,
                endedAt: null,
                endedBy: null,
              });
              await em.flush();
              return r;
            });
            g = fromAcademy(row);
          } else {
            const row = await withGlobal(await getOrm(), async (em) => {
              const r = em.create(AccountGrantRow, {
                id: id as never,
                grantorUserId: a.userID as never,
                grantorName: await callerName(a),
                originTenantId: (a.tenantID ?? null) as never,
                originRootPath: a.tenantID ? rootPath : null,
                reason,
                special,
                hours: req.hours,
                status: "active",
                createdAt: now,
                expiresAt,
                endedAt: null,
                endedBy: null,
              });
              await em.flush();
              return r;
            });
            g = fromAccount(row);
          }
          await notifyGrantor(g, "created", { at: now });
          const target = auditTarget(g);
          if (target)
            await recordAudit(a, target.tenantId, {
              action: "support_grant.created",
              scopePath: target.scopePath,
              target: grantTarget(g),
              changes: [
                { field: "scope", after: g.scope, class: "public" },
                { field: "hours", after: g.hours, class: "public" },
                { field: "special", after: g.special, class: "public" },
                { field: "reason", after: g.reason, class: "internal" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
          return grantWire(g, viewerOf(a), noActivity());
        },
      );
    }),
);

export const listGrants = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/grants" },
  async (): Promise<{ grants: SupportGrantWire[] }> =>
    guard(async () => {
      const a = caller();
      refuseInsideSession(a);
      const orm = await getOrm();
      const mine = await withGlobal(orm, (em) =>
        em.find(
          AccountGrantRow,
          { grantorUserId: a.userID as never },
          { orderBy: { createdAt: "desc" }, limit: MAX_LIST },
        ),
      );
      const grants: AnyGrant[] = mine.map(fromAccount);
      if (a.tenantID) {
        const all = seesAcademyGrants(a);
        const rows = await withTenant(orm, a, (em) =>
          em.find(SupportGrantRow, all ? {} : { grantorUserId: a.userID as never }, {
            orderBy: { createdAt: "desc" },
            limit: MAX_LIST,
          }),
        );
        grants.push(...rows.map(fromAcademy));
      }
      grants.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
      const activity = await activityOf(grants.map((g) => g.id));
      const viewer = viewerOf(a);
      return {
        grants: grants
          .slice(0, MAX_LIST)
          .map((g) => grantWire(g, viewer, activity.get(g.id) ?? noActivity())),
      };
    }),
);

/**
 * Whether the caller holds the gate that revokes another member's academy grant (the gate that
 * creates one): `settings.ownership.transfer` at the academy's root.
 */
function revokesAcademyGrants(a: ReturnType<typeof caller>): boolean {
  return can(a, "settings.ownership.transfer", rootPathOf(a.grantedPaths));
}

/** The grant wire's viewer: the caller, and whether they revoke other members' academy grants. */
function viewerOf(a: ReturnType<typeof caller>): { userID: string; revokesAcademy: boolean } {
  return { userID: a.userID, revokesAcademy: revokesAcademyGrants(a) };
}

/** A grant the caller may see: their account grant, or an academy grant of their academy. */
async function visibleGrant(
  a: ReturnType<typeof caller>,
  id: string,
  opts: { academyWide: boolean },
): Promise<AnyGrant> {
  const acc = await accountGrant(id);
  if (acc) {
    if (acc.grantorUserId !== a.userID)
      throw coded.notFound("support_grant_not_found", "support grant not found");
    return acc;
  }
  if (!a.tenantID) throw coded.notFound("support_grant_not_found", "support grant not found");
  const g = await academyGrant(a.tenantID, id);
  if (!g) throw coded.notFound("support_grant_not_found", "support grant not found");
  if (g.grantorUserId !== a.userID && !opts.academyWide)
    throw coded.notFound("support_grant_not_found", "support grant not found");
  return g;
}

interface RevokeGrantRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const revokeGrant = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/support/grants/:id/revoke" },
  async (req: RevokeGrantRequest): Promise<SupportGrantWire> =>
    guard(async () => {
      const a = caller();
      refuseInsideSession(a);
      const g = await visibleGrant(a, req.id, { academyWide: seesAcademyGrants(a) });
      // The grantor always revokes their own grant. Another member's academy grant needs the gate
      // that creates one: `settings.ownership.transfer` at the academy's root. The Special Allowance
      // is not asked again here: revoking only takes access away, and the owner must always be able
      // to end it.
      if (g.grantorUserId !== a.userID && !(g.scope === "academy" && revokesAcademyGrants(a)))
        throw coded.permissionDenied(
          "support_only_grantor_or_academy_owner_can",
          "only the grantor or the academy's owner can revoke",
        );
      // PUT: a second call is a no-op 200 (already revoked / expired).
      if (effectiveStatus(g.status, g.expiresAt) === "expired" && g.status === "active")
        await endGrant(g, "expired", null);
      else if (g.status === "active") await endGrant(g, "revoked", a);
      const fresh =
        g.scope === "account" ? await accountGrant(g.id) : await academyGrant(a.tenantID!, g.id);
      const activity = await activityOf([g.id]);
      return grantWire(fresh ?? g, viewerOf(a), activity.get(g.id) ?? noActivity());
    }),
);

export const grantActivity = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/grants/:id/activity",
  },
  async (req: { id: string }): Promise<SupportActivityWire> =>
    guard(async () => {
      const a = caller();
      refuseInsideSession(a);
      const g = await visibleGrant(a, req.id, { academyWide: isAcademyOwner(a) });
      const reveal = !!a.tenantID && can(a, "audit.reveal_special", null);
      const orm = await getOrm();
      const [sessions, requests] = await withGlobal(orm, async (em) => [
        await em.find(
          ImpersonationSessionRow,
          { grantId: g.id as never, status: { $ne: "failed" } },
          { orderBy: { startedAt: "desc" } },
        ),
        await em.find(
          ImpersonationRequestRow,
          { grantId: g.id as never },
          { orderBy: { startedAt: "desc" }, limit: 500 },
        ),
      ]);
      const names = new Map(sessions.map((s) => [s.id as string, s.operatorName]));
      const activity = await activityOf([g.id]);
      return {
        grant: grantWire(g, viewerOf(a), activity.get(g.id) ?? noActivity()),
        sessions: sessions.map((s) => ({
          id: s.id as string,
          operatorName: s.operatorName,
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt?.toISOString() ?? null,
          endReason: s.endReason ?? null,
        })),
        entries: requests.map((r) => {
          const hide = !reveal && isSpecialRoute(r.service, r.path);
          return {
            at: r.startedAt.toISOString(),
            operatorName: names.get(r.sessionId as string) ?? "",
            method: r.method,
            route: hide ? `/${r.service}/…` : r.path,
            service: r.service,
            outcome: r.outcome ?? null,
            redacted: hide,
          };
        }),
      };
    }),
);

/** `lock-open`: Ops reads whether its session is locked here (identity/session-lock.ts). */
export const supportSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/session",
    tags: ["lock-open"],
  },
  async (): Promise<SupportSessionWire> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        return {
          operator: false,
          operatorFactor: false,
          capabilities: [],
          self: null,
          operatorSession: null,
          actingFor: {
            operatorUserId: a.actingFor.operatorUserID,
            operatorName: (await operatorName(a)) ?? "Operator",
            grantId: a.actingFor.grantID,
            grantScope: a.actingFor.grantScope,
            sessionId: a.actingFor.sessionID,
            special: a.actingFor.special,
            expiresAt: a.actingFor.expiresAt,
            memberName: await callerName(a),
          },
        };
      if (a.operator !== true)
        return {
          operator: false,
          operatorFactor: false,
          capabilities: [],
          self: null,
          actingFor: null,
          operatorSession: null,
        };
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(OperatorRosterRow, { userId: a.userID as never }),
      );
      if (!row) warn("support: operator flag without a roster row");
      // First use of Ops with a second factor ends the "invited, not yet enrolled" state.
      if (row?.enrolUntil && operatorFactorPresent(a)) await closeEnrolment(a.userID);
      // The operator's own name and address, for the console's header (I3). Never anyone else's.
      const email = row
        ? await identity
            .userDirectory({ userIds: [a.userID] })
            .then((r) => r.users[0]?.email ?? null)
            .catch(() => null)
        : null;
      return {
        operator: !!row,
        // Criterion 5.3: whether this sign-in completed a second factor; the console shows the
        // enrol / sign-in-again state when it did not (the operator endpoints refuse anyway).
        // (`operatorFactorPresent`: the factor alone. Whether the session is idle-locked or past
        // its maximum age is `operatorSession.state`, so the app can tell the three apart.)
        operatorFactor: !!row && operatorFactorPresent(a),
        capabilities: row?.capabilities ?? [],
        self: row ? { name: row.name || (await callerName(a)), email } : null,
        actingFor: null,
        operatorSession: row
          ? {
              // ACA-2764: `enrol` = one factor or no codes yet; Ops shows what is missing.
              state: operatorSessionBlock(a) ?? "active",
              // AuthData the authHandler built always carries the policy; the fallbacks only
              // keep the shape for AuthData built by the server itself (tests).
              expiresAt:
                a.operatorSession?.expiresAt ?? new Date(Date.now() + 3_600_000).toISOString(),
              idleMinutes: a.operatorSession?.idleMinutes ?? 30,
              freshFactor: hasFreshSecondFactor(a),
            }
          : null,
      };
    }),
);
