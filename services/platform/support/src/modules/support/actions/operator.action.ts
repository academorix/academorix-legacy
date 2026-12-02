import { ACADEMY_PLAN_CURRENCY, ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import { newPublicId, withGlobal } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { error as logError, info } from "encore.dev/log";
import { commerce, identity, safety, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { originChanges, originOf } from "./action-origin";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AccountGrantRow,
  ImpersonationSessionRow,
  OperatorRosterRow,
  SupportGrantRow,
} from "../../../database/entities/entities";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { auditTarget } from "../../support_access/services/lifecycle.service";
import { notifyGrantor } from "../../support_access/services/notify.service";
import { getOrm } from "../../../database/orm";
import { effectiveStatus, requireOperatorFlag } from "../functions/policy.function";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import {
  anyGrantPrivileged,
  fromAcademy,
  fromAccount,
  withPrivileged,
} from "../services/store.service";
import { logOperatorAction, type TrailActor } from "../../operator_roster/services/trail.service";
import {
  growthSeries,
  monthlyRevenueMinor,
  paymentsSummary,
  revenueSummary,
} from "../../operator_console/functions/ops-metrics.function";
import {
  NO_EXTRAS,
  ownerIds,
  tenantExtras,
  type ExtrasSources,
  type TenantExtras,
} from "./operator-tenant-extras";
import type {
  EnteredSessionWire,
  OperatorGrantWire,
  OperatorGrowthWire,
  OperatorPaymentsSummaryWire,
  OperatorPaymentsWire,
  OperatorRevenueSummaryWire,
  OperatorSubscriptionWire,
  OperatorTenantWire,
} from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * The Operator Console's API (spec 046, Requirements 3 and 5). Every route requires the Operator
 * Flag outside an Impersonation Session; anyone else gets `not_found`, as if the routes did not
 * exist. These are the platform's explicitly privileged cross-tenant reads: they return academy
 * names, plans, usage COUNTS and open grants — never an athlete, guardian or staff name; the
 * academies list names each organization's owner (ACA-2633), as the academy page does — and
 * entering a session is audited in the academy and notified to the grantor.
 */

export async function rosterOf(userID: string) {
  return withGlobal(await getOrm(), (em) =>
    em.findOne(OperatorRosterRow, { userId: userID as never }),
  );
}

export const operatorTenants = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/tenants" },
  async (): Promise<{ tenants: OperatorTenantWire[] }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const { tenants } = await tenancy.operatorDirectory({ limit: 500 });
      info("support: operator listed academies", {
        operator: a.userID,
        // Customer academies only: demo academies (the App Store review academy) are not counted.
        count: tenants.filter((t) => !t.isDemo).length,
      });
      const ids = tenants.map((t) => t.id);
      const [live, leadless, extras] = await Promise.all([
        liveStates(ids),
        leadlessAcademies(ids),
        extrasSources(tenants),
      ]);
      return {
        tenants: tenants.map((t) =>
          tenantWire(
            t,
            live.get(t.id) ?? null,
            leadless ? leadless.has(t.id) : null,
            tenantExtras(t, extras),
          ),
        ),
      };
    }),
);

type DirectoryEntry = Awaited<ReturnType<typeof tenancy.operatorDirectory>>["tenants"][number];

/** A source that could not be read answers null (its column shows "—"), logged, never thrown. */
async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    info(`support: academies ${what} unavailable`, {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/**
 * The Academies list's extra columns (ACA-2633, board OpsAcademies): each academy's monthly
 * plan revenue (tenancy's subscriptions, counted as the MRR tile counts it), when anyone in it was
 * last active (identity, a time only) and its organization owner's name (identity). Each read on
 * its own: one that fails empties its column, never the list.
 */
export async function extrasSources(tenants: readonly DirectoryEntry[]): Promise<ExtrasSources> {
  const ids = tenants.map((t) => t.id);
  const owners = ownerIds(tenants);
  const [monthlyMinor, activity, names] = await Promise.all([
    orNull("billing", async () => {
      const { subscriptions } = await tenancy.opsSubscriptions({ limit: 500 });
      return new Map(subscriptions.map((sub) => [sub.tenantId, monthlyRevenueMinor(sub)]));
    }),
    orNull("activity", async () => {
      if (ids.length === 0) return new Map<string, string | null>();
      const { tenants: rows } = await identity.tenantActivity({ tenantIds: ids });
      return new Map(rows.map((r) => [r.tenantId, r.lastActiveAt]));
    }),
    orNull("owners", async () => {
      if (owners.length === 0) return new Map<string, string>();
      const { users } = await identity.userDirectory({ userIds: owners });
      return new Map(users.map((u) => [u.userId, u.name]));
    }),
  ]);
  return { monthlyMinor, currency: ACADEMY_PLAN_CURRENCY, activity, names };
}

/** An academy's lifecycle as tenancy reports it: live (out of setup mode) and since when. */
export interface LiveState {
  live: boolean;
  liveAt: string | null;
}

/**
 * Whether each academy is live (out of setup mode) and since when, from tenancy's summaries (200
 * ids a call). An academy tenancy could not read is left out of the map, so the console shows
 * "unknown".
 */
export async function liveStates(ids: readonly string[]): Promise<Map<string, LiveState>> {
  const out = new Map<string, LiveState>();
  for (let i = 0; i < ids.length; i += 200) {
    try {
      const { tenants } = await tenancy.tenantSummaries({ ids: ids.slice(i, i + 200) });
      for (const t of tenants) out.set(t.id, { live: !t.setupMode, liveAt: t.liveAt ?? null });
    } catch (e) {
      info("support: academy live state unavailable", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/** One directory entry as the console shows it: counts and the plan's limits, never a person. */
/**
 * The academies with open safeguarding cases and nobody on the safeguarding lead rota, from the
 * care service (ids only, 200 a call); null when it could not say, so the console shows nothing
 * rather than something false.
 */
export async function leadlessAcademies(ids: readonly string[]): Promise<Set<string> | null> {
  const out = new Set<string>();
  try {
    for (let i = 0; i < ids.length; i += 200)
      for (const id of (await safety.leadlessTenants({ ids: ids.slice(i, i + 200) })).ids)
        out.add(id);
    return out;
  } catch (e) {
    info("support: safeguarding lead state unavailable", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

export function tenantWire(
  t: DirectoryEntry,
  state: LiveState | null = null,
  noSafeguardingLead: boolean | null = null,
  extras: TenantExtras = { ...NO_EXTRAS, foundingOffer: t.foundingOffer ?? null },
): OperatorTenantWire {
  const limits = isAcademyPlanId(t.plan) ? ACADEMY_PLANS[t.plan].limits : null;
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    status: t.status,
    plan: t.plan,
    planStatus: t.planStatus,
    trialEndsAt: t.trialEndsAt,
    country: t.country,
    dataRegion: t.dataRegion,
    createdAt: t.createdAt,
    live: state?.live ?? null,
    liveAt: state?.liveAt ?? null,
    // Counts only (people's athletes, iam's staff logins), as GET /tenancy/plan's usage.
    usage: { branches: t.branches, athletes: t.athletes, staffLogins: t.staffLogins },
    limits: {
      branches: limits?.branches ?? null,
      athletes: limits?.athletes ?? null,
      staffLogins: limits?.staffLogins ?? null,
    },
    noSafeguardingLead,
    monthly: extras.monthly,
    lastActiveAt: extras.lastActiveAt,
    owner: extras.owner,
    foundingOffer: extras.foundingOffer,
  };
}

/** Each academy's Academorix Pay state (commerce), in the order given; unreadable ones `available: false`. */
export async function paymentsOf(
  customers: readonly { id: string; name: string; slug: string }[],
): Promise<OperatorPaymentsWire[]> {
  if (customers.length === 0) return [];
  const { payments: rows } = await commerce.opsPayments({ tenantIds: customers.map((t) => t.id) });
  const byTenant = new Map(rows.map((r) => [r.tenantId, r]));
  return customers.map((t): OperatorPaymentsWire => {
    const r = byTenant.get(t.id);
    return {
      tenantId: t.id,
      name: t.name,
      slug: t.slug,
      connectState: r?.connect.state ?? "not_started",
      accountRef: r?.connect.accountRef ?? null,
      country: r?.connect.country ?? null,
      chargesEnabled: r?.connect.chargesEnabled ?? false,
      payoutsEnabled: r?.connect.payoutsEnabled ?? false,
      currentlyDueCount: r?.connect.currentlyDueCount ?? 0,
      currentlyDue: r?.currentlyDue ?? [],
      connectUpdatedAt: r?.connect.updatedAt ?? null,
      fees30d: r?.fees30d ?? [],
      openDisputes: r?.openDisputes ?? 0,
      nextEvidenceDueBy: r?.nextEvidenceDueBy ?? null,
      available: r !== undefined,
    };
  });
}

/*
 * The ops console's Subscriptions module (ADR-0015): every customer academy's plan and Stripe
 * Billing state, plus the revenue tiles. Same gate as the academy list; demo academies excluded.
 */
export const operatorSubscriptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/subscriptions",
  },
  async (): Promise<{
    subscriptions: OperatorSubscriptionWire[];
    summary: OperatorRevenueSummaryWire;
  }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const { subscriptions } = await tenancy.opsSubscriptions({ limit: 500 });
      const customers = subscriptions.filter((s) => !s.isDemo).map(({ isDemo: _demo, ...s }) => s);
      info("support: operator listed subscriptions", {
        operator: a.userID,
        count: customers.length,
      });
      return { subscriptions: customers, summary: revenueSummary(customers, new Date()) };
    }),
);

/*
 * The dashboard's growth series: customer academies created and academies now billed, per month
 * over the last 12 (UTC). Counts only; same gate as the academy list; demo academies excluded.
 */
export const operatorGrowth = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/growth" },
  async (): Promise<OperatorGrowthWire> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const [{ tenants }, { subscriptions }] = await Promise.all([
        tenancy.operatorDirectory({ limit: 500 }),
        tenancy.opsSubscriptions({ limit: 500 }),
      ]);
      const demo = new Set(tenants.filter((t) => t.isDemo).map((t) => t.id));
      return growthSeries(
        tenants.filter((t) => !t.isDemo),
        subscriptions.filter((s) => !demo.has(s.tenantId) && !s.isDemo),
        new Date(),
      );
    }),
);

/*
 * The ops console's Payments module (ADR-0015 module 4): each customer academy's Stripe Connect
 * state, Academorix's application fees over 30 days and open disputes — read-only; Academorix
 * holds no academy money. Same gate as the academy list; demo academies excluded.
 */
export const operatorPayments = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/payments" },
  async (): Promise<{ payments: OperatorPaymentsWire[]; summary: OperatorPaymentsSummaryWire }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const { tenants } = await tenancy.operatorDirectory({ limit: 500 });
      const payments = await paymentsOf(tenants.filter((t) => !t.isDemo));
      info("support: operator listed payments", { operator: a.userID, count: payments.length });
      return { payments, summary: paymentsSummary(payments, new Date()) };
    }),
);

export const operatorGrants = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/grants" },
  async (): Promise<{ grants: OperatorGrantWire[] }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const now = new Date();
      const orm = await getOrm();
      const accounts = await withGlobal(orm, (em) =>
        em.find(
          AccountGrantRow,
          { status: "active", expiresAt: { $gt: now } },
          { orderBy: { expiresAt: "asc" } },
        ),
      );
      const academies = await withPrivileged((em) =>
        em.find(
          SupportGrantRow,
          { status: "active", expiresAt: { $gt: now } },
          { orderBy: { expiresAt: "asc" }, filters: { tenant: false } },
        ),
      );
      const grants = [...accounts.map(fromAccount), ...academies.map(fromAcademy)];
      const tenantIds = [
        ...new Set(grants.filter((g) => g.scope === "academy").map((g) => g.tenantId!)),
      ];
      const names = new Map(
        tenantIds.length
          ? (await tenancy.tenantSummaries({ ids: tenantIds })).tenants.map((t) => [t.id, t.name])
          : [],
      );
      return {
        grants: grants.map((g) => ({
          id: g.id,
          scope: g.scope,
          tenantId: g.scope === "academy" ? g.tenantId : null,
          tenantName: g.scope === "academy" ? (names.get(g.tenantId!) ?? null) : null,
          grantorName: g.grantorName,
          impersonatedName: g.impersonatedName,
          reason: g.reason,
          special: g.special,
          expiresAt: g.expiresAt.toISOString(),
        })),
      };
    }),
);

/*
 * Suspending and reinstating an academy (row 2.41, gap audit G.4). An operator with the
 * `support` capability, outside an Impersonation Session, with a reason: tenancy flips the
 * status (only active ⇄ suspended) and the change is audited in the academy's own log. While
 * suspended every call into the academy answers `failed_precondition` `academy_suspended`
 * (platform/service-kit/read-only.ts); members see "Suspended — contact support".
 */
interface TenantStatusRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** Why — kept in the academy's audit log. */
  reason: string;
}

/** Suspend / reinstate (ACA-2446): `origin: "assistant"` marks one confirmed on an Ops assistant card. */
interface TenantStatusChange extends TenantStatusRequest {
  origin?: "assistant";
}

async function changeTenantStatus(
  req: TenantStatusChange,
  suspend: boolean,
): Promise<{ status: string }> {
  const a = await operatorWith("support", { stepUp: true });
  const reason = await operatorReason(req.reason);
  const origin = originOf(req.origin);
  return idempotent(
    idempotencyStore,
    {
      tenant: null,
      actor: idempotencyActor(a),
      op: `${suspend ? "suspendTenant" : "reinstateTenant"}:${a.userID}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () => {
      const r = suspend
        ? await tenancy.opsSuspendTenant({ id: req.id, reason })
        : await tenancy.opsReinstateTenant({ id: req.id, reason });
      if (r.changed) {
        await recordAudit(a, req.id, {
          action: suspend ? "tenant.suspended" : "tenant.reinstated",
          scopePath: "root",
          target: { type: "settings", id: `${req.id}:status`, label: "Academy status" },
          changes: [
            {
              field: "status",
              before: suspend ? "active" : "suspended",
              after: suspend ? "suspended" : "active",
              class: "public",
            },
            ...originChanges(origin),
          ],
          reason,
          idempotencyKey: req.idempotencyKey,
        });
        // The operator trail (academy page + Operator trail screen) shows it next to every other
        // account action, with the reason; before, only the academy's audit log had it.
        await logOperatorAction(
          a,
          req.id,
          suspend ? "tenant.suspended" : "tenant.reinstated",
          reason,
          {
            key: "status",
            before: suspend ? "active" : "suspended",
            after: suspend ? "suspended" : "active",
          },
          origin,
        );
        info("support: operator changed academy status", {
          operator: a.userID,
          tenant: req.id,
          status: r.status,
        });
      }
      return { status: r.status };
    },
  );
}

export const suspendTenant = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/suspend",
  },
  async (req: TenantStatusChange): Promise<{ status: string }> =>
    guard(() => changeTenantStatus(req, true)),
);

export const reinstateTenant = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/reinstate",
  },
  async (req: TenantStatusChange): Promise<{ status: string }> =>
    guard(() => changeTenantStatus(req, false)),
);

/*
 * Operator override of the automatic suspension stages (row 2.71, D-10): hold an unpaid academy
 * open until a date (lifts read-only / suspended now), or end the hold (`until: null`; the next
 * hourly sweep re-applies the stage). Same gate and audit as suspend / reinstate.
 */
interface DunningHoldRequest extends TenantStatusRequest {
  /** ISO time the hold ends; null ends it now. */
  until: string | null;
}

export const holdDunning = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/dunning-hold",
  },
  async (req: DunningHoldRequest): Promise<{ holdUntil: string | null; stage: string | null }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `dunningHold:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsDunningHold({ id: req.id, until: req.until ?? null, reason });
          await recordAudit(a, req.id, {
            action: "plan.changed",
            scopePath: "root",
            target: { type: "settings", id: `${req.id}:dunning`, label: "Unpaid subscription" },
            changes: [
              {
                field: "dunning_hold_until",
                before: null,
                after: r.holdUntil ?? "none",
                class: "public",
              },
            ],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          // The operator trail too (it was only in the academy's audit log before).
          await logOperatorAction(a, req.id, "billing.dunning_hold_changed", reason, {
            key: "dunning_hold_until",
            after: r.holdUntil ?? "none",
          });
          info("support: operator changed dunning hold", {
            operator: a.userID,
            tenant: req.id,
            holdUntil: r.holdUntil,
          });
          return r;
        },
      );
    }),
);

/*
 * Resolve a billing-country review (row 20.17): clear the flag, re-quote back to the billing
 * country's own price book, or correct the pinned billing country. A reason is required and the
 * action is audited in the academy's log.
 */
interface BillingReviewRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  action: "clear" | "requote" | "set_country";
  country?: string;
  reason: string;
}

export const resolveCountryReview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/billing-review",
  },
  async (req: BillingReviewRequest): Promise<{ priceBook: string | null }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `resolveCountryReview:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsResolveCountryReview({
            id: req.id,
            action: req.action,
            country: req.country,
            reason,
            key: req.idempotencyKey,
          });
          await recordAudit(a, req.id, {
            action: `billing.country_review.${req.action}`,
            scopePath: "root",
            target: { type: "settings", id: `${req.id}:billing`, label: "Billing" },
            changes: [
              {
                field: "price_book",
                before: null,
                after: r.priceBook,
                class: "public",
              },
            ],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          // The operator trail too (it was only in the academy's audit log before).
          await logOperatorAction(a, req.id, `billing.country_review.${req.action}`, reason, {
            key: "price_book",
            after: r.priceBook,
          });
          info("support: operator resolved a billing country review", {
            operator: a.userID,
            tenant: req.id,
            action: req.action,
          });
          return { priceBook: r.priceBook };
        },
      );
    }),
);

/**
 * The operator trail row of a session start / end, written AFTER the academy's audit record: the
 * audit row is the record a session exists for, so a trail failure is logged, never thrown (it
 * must not leave a session active without its `support_session.*` audit row).
 */
async function trailSession(
  a: TrailActor,
  tenantId: string | null,
  action: string,
  body: string,
): Promise<void> {
  await logOperatorAction(a, tenantId, action, body).catch((e: unknown) =>
    logError("support: session change not in the operator trail", {
      action,
      operator: a.userID,
      error: e instanceof Error ? e.name : "unknown",
    }),
  );
}

interface EnterRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const enterGrant = api(
  { expose: true, auth: true, method: "POST", path: "/support/grants/:id/enter", sensitive: true },
  async (req: EnterRequest): Promise<EnteredSessionWire> =>
    guard(async () => {
      // Starting an Impersonation Session: `support` and a fresh second factor.
      const a = await operatorWith("support", { stepUp: true });
      // The bearer token is a credential: it never goes into the idempotency body. The stored
      // outcome is the non-secret part; the call that actually ran hands back the token it minted,
      // and a replay mints a fresh one for the same session (below), if it is still open.
      let minted: string | undefined;
      const stored = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `enterGrant:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. operatorWith authorises above; a replay re-checks the grant and
          // the session after the helper (below) before it mints a token.
          const g = await anyGrantPrivileged(req.id);
          if (!g) throw coded.notFound("support_grant_not_found", "support grant not found");
          if (effectiveStatus(g.status, g.expiresAt) !== "active")
            throw coded.failedPrecondition(
              "support_access_is_not_active",
              "support access is not active",
            );
          const sessionId = newPublicId("impersonationSession");
          const now = new Date();
          await withGlobal(await getOrm(), async (em) => {
            em.create(ImpersonationSessionRow, {
              id: sessionId as never,
              grantId: g.id as never,
              grantKind: g.scope,
              tenantId: (g.scope === "academy" ? g.tenantId : null) as never,
              rootPath: g.scope === "academy" ? g.rootPath : null,
              operatorUserId: a.userID as never,
              operatorName: await callerName(a),
              memberUserId: g.impersonatedUserId as never,
              memberName: g.impersonatedName,
              special: g.special,
              status: "active",
              startedAt: now,
              expiresAt: g.expiresAt,
              endedAt: null,
              endReason: null,
            });
            await em.flush();
          });
          let token: string;
          try {
            ({ token } = await identity.impersonate({
              userId: g.impersonatedUserId,
              tenantId: g.scope === "academy" ? g.tenantId : null,
              impersonationId: sessionId,
              expiresAt: g.expiresAt.toISOString(),
            }));
          } catch (e) {
            await withGlobal(await getOrm(), (em) =>
              em.nativeUpdate(
                ImpersonationSessionRow,
                { id: sessionId as never },
                { status: "failed", endedAt: new Date(), endReason: "failed" },
              ),
            );
            throw e;
          }
          const target = auditTarget(g);
          if (!target) {
            // An account grant has no academy audit row: the trail is the only record, so a
            // failed trail write fails the entry, and the session just opened is ended.
            try {
              await logOperatorAction(
                a,
                null,
                "support_session.entered",
                `Entered ${g.scope} grant ${g.id} (session ${sessionId})`,
              );
            } catch (e) {
              await withGlobal(await getOrm(), (em) =>
                em.nativeUpdate(
                  ImpersonationSessionRow,
                  { id: sessionId as never },
                  { status: "failed", endedAt: new Date(), endReason: "failed" },
                ),
              );
              await identity
                .endImpersonation({ impersonationIds: [sessionId] })
                .catch((x: unknown) =>
                  logError("support: failed entry's session not ended", {
                    session: sessionId,
                    error: x instanceof Error ? x.name : "unknown",
                  }),
                );
              throw e;
            }
          }
          await notifyGrantor(g, "entered", {
            operatorName: await callerName(a),
            sessionId,
            at: now,
          });
          if (target)
            await recordAudit(a, target.tenantId, {
              action: "support_session.entered",
              scopePath: target.scopePath,
              target: {
                type: "support_session",
                id: sessionId,
                label: g.impersonatedName,
                parent: { type: "support_grant", id: g.id },
              },
            });
          // The operator trail for an academy grant, after the audit row (account grants were
          // trailed above, as their only record).
          if (target)
            await trailSession(
              a,
              g.tenantId,
              "support_session.entered",
              `Entered ${g.scope} grant ${g.id} (session ${sessionId})`,
            );
          minted = token;
          return {
            sessionId,
            expiresAt: g.expiresAt.toISOString(),
            grantId: g.id,
            memberName: g.impersonatedName,
          };
        },
      );
      if (minted !== undefined) return { ...stored, token: minted };
      // A replay: the same session, a new token, only while the caller's own session and the
      // grant behind it are still open.
      const s = await withGlobal(await getOrm(), (em) =>
        em.findOne(ImpersonationSessionRow, { id: stored.sessionId as never }),
      );
      const g = await anyGrantPrivileged(stored.grantId);
      if (
        !s ||
        s.status !== "active" ||
        (s.operatorUserId as string) !== a.userID ||
        !(s.expiresAt.getTime() > Date.now()) ||
        !g ||
        effectiveStatus(g.status, g.expiresAt) !== "active"
      )
        throw coded.failedPrecondition(
          "support_session_has_ended",
          "This support session has ended. Start a new one from the grant.",
        );
      const { token } = await identity.impersonate({
        userId: g.impersonatedUserId,
        tenantId: g.scope === "academy" ? g.tenantId : null,
        impersonationId: stored.sessionId,
        expiresAt: s.expiresAt.toISOString(),
      });
      return { ...stored, token };
    }),
);

export const exitSession = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/support/sessions/:id/exit" },
  async (req: { id: string }): Promise<{ ended: boolean }> =>
    guard(async () => {
      const a = caller();
      const orm = await getOrm();
      const s = await withGlobal(orm, (em) =>
        em.findOne(ImpersonationSessionRow, { id: req.id as never }),
      );
      const own =
        !!s &&
        (a.actingFor?.sessionID === req.id ||
          (a.operator === true && !a.actingFor && (s.operatorUserId as string) === a.userID));
      if (!s || !own)
        throw coded.notFound("support_session_not_found", "support session not found");
      if (s.status !== "active") return { ended: true };
      await withGlobal(orm, (em) =>
        em.nativeUpdate(
          ImpersonationSessionRow,
          { id: req.id as never, status: "active" },
          { status: "ended", endedAt: new Date(), endReason: "exit" },
        ),
      );
      await identity.endImpersonation({ impersonationIds: [req.id] });
      if (s.tenantId && s.rootPath)
        await recordAudit(a, s.tenantId as string, {
          action: "support_session.ended",
          scopePath: s.rootPath,
          target: {
            type: "support_session",
            id: req.id,
            label: s.memberName,
            parent: { type: "support_grant", id: s.grantId as string },
          },
          changes: [{ field: "status", before: "active", after: "ended", class: "public" }],
        });
      // The operator trail after the audit row (a trail failure is logged, never thrown).
      await trailSession(
        { userID: s.operatorUserId as string, displayName: s.operatorName },
        (s.tenantId as string | null) ?? null,
        "support_session.ended",
        `Left session ${req.id} (grant ${s.grantId as string})`,
      );
      return { ended: true };
    }),
);
