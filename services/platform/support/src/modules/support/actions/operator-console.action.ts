import {
  FLAG_CATALOGUE,
  MODULE_FLAGS,
  typeModulesAddable,
  type AppEnv,
  type FlagCatalogue,
  type FlagLayer,
} from "@academorix/api";
import {
  businessTypeOf,
  DPA_VERSION_PRE_RECORD,
  maskAccount,
  opsCouponProblem,
  STACKING_EXCEPTION_MAX_DAYS,
  stackingExceptionDaysOk,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { ai, commerce, config, iam, identity, notifications, tenancy } from "~encore/clients";

import {
  SWITCH_ONLY_WRITE,
  bedrockLayerRefusal,
  switchOnlyWrite,
  tierWriteRefusal,
} from "../../../../../ai/src/modules/provider/functions/provider-switch.function";
import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { currentInterimRegion, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";
import { originChanges, originOf, type ActionOrigin } from "./action-origin";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { OperatorTenantLogRow, SupportGrantRow } from "../../../database/entities/entities";
import { leadlessAcademies, liveStates, paymentsOf, tenantWire } from "./operator.action";
import {
  usageCountersOf,
  type AiCreditsSource,
  type MessagingSource,
} from "./operator-academy-usage";
import { getOrm } from "../../../database/orm";
import {
  capabilitiesOf,
  operatorWith,
  operatorWithStepUpPolicy,
} from "../../operator_roster/services/authority.service";
import { requireOperatorFlag, validReason } from "../functions/policy.function";
import {
  operatorReason,
  operatorReasonRule,
} from "../../support_chat/services/settings-read.service";
import { fromAcademy, withPrivileged } from "../services/store.service";
import {
  logOperatorAction,
  trailPlacesRefusal,
} from "../../operator_roster/services/trail.service";
import type {
  OperatorAttestationWire,
  OperatorDpaAcceptanceWire,
  OperatorFlagWire,
  OperatorFoundingOfferWire,
  OperatorHealthWire,
  OperatorLeadWire,
  OperatorLogEntryWire,
  OperatorOwnerWire,
  OperatorBillingCardWire,
  OperatorStackingExceptionWire,
  OperatorStackingWire,
  OperatorStaffWire,
  OperatorTenantDetailWire,
  OperatorTenantPaymentsWire,
  OperatorTypeModulesWire,
} from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * The ops console MVP (feedback #62, ADR-0015): one academy's page, the account actions on it,
 * leads, feature flags, the platform banner and system health. Same gate as every operator
 * route — the Operator Flag outside an Impersonation Session plus a second factor, and the
 * roster's `support` capability for anything that changes state; anyone else gets `not_found`.
 *
 * Reads are COUNTS, plan and billing state; an academy's owners appear as a name and a masked
 * address only. No member, athlete or academy record is read here — that needs a Support Grant,
 * which the operator can only REQUEST (the owner decides; spec 046, never silent impersonation).
 * Every action takes a reason, lands in the academy's own audit log and in the operator trail
 * (`operator_tenant_log`), and carries an Idempotency-Key.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
interface TenantAction extends Idem {
  id: string;
  reason: string;
}

/**
 * An action the Ops assistant may suggest (ACA-2446): `origin: "assistant"` when the operator
 * confirmed it on an assistant card. A mark for the trail and the audit log only; it grants
 * nothing, and the checks are the same as for an action typed on the academy page.
 */
interface AssistableAction extends TenantAction {
  origin?: "assistant";
}

/**
 * Operator Flag + second factor + a live operator session; `write` also needs the roster's
 * `support` capability. Writes that need another capability or a fresh second factor go through
 * `operatorWith` (authority.ts).
 */
export async function operatorFor(write: boolean): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  if (write && !(await capabilitiesOf(a.userID)).includes("support"))
    throw coded.notFound("support_not_found", "not found");
  return a;
}

/** The academy, or `not_found` (also for a malformed id). */
export async function academyOf(id: string) {
  if (!tryFromPublicId("tenant", id))
    throw coded.notFound("support_academy_not_found", "academy not found");
  const { tenants } = await tenancy.operatorDirectory({ ids: [id], limit: 1 });
  const t = tenants[0];
  if (!t) throw coded.notFound("support_academy_not_found", "academy not found");
  return t;
}

export { logOperatorAction } from "../../operator_roster/services/trail.service";

/** The trail row + the academy's audit entry for one operator action. */
async function recordAction(
  a: AuthData,
  tenantId: string,
  action: string,
  reason: string,
  idempotencyKey: string,
  change: { field: string; before: unknown; after: unknown },
  extra: { field: string; after: unknown; class: "public" | "internal" }[] = [],
  origin: ActionOrigin | null = null,
): Promise<void> {
  await logOperatorAction(
    a,
    tenantId,
    action,
    reason,
    { key: change.field, before: change.before, after: change.after },
    origin,
  );
  await recordAudit(a, tenantId, {
    action,
    scopePath: "root",
    target: { type: "settings", id: `${tenantId}:${change.field}`, label: "Academorix account" },
    changes: [
      { field: change.field, before: change.before, after: change.after, class: "public" },
      ...extra,
      ...originChanges(origin),
    ],
    reason,
    idempotencyKey,
  });
  info("support: operator action", { operator: a.userID, tenant: tenantId, action, origin });
}

/** The operator's reason under the live platform rule (`ops.reason.*`; 10–500 by default). */
const reasonOf = (r: string | undefined) => operatorReason(r);

/** Call options that read another service as the academy (synthetic auth; tenant from the server). */
const asAcademy = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Academorix ops" }),
});

async function ownersOf(tenantId: string): Promise<OperatorOwnerWire[]> {
  const { userIds } = await iam.rootOwners({
    authData: authAs({ tenantID: tenantId, name: "Academorix ops" }),
  });
  if (userIds.length === 0) return [];
  const { users } = await identity.userDirectory({ userIds });
  return users.map((u) => ({
    userId: u.userId,
    name: u.name,
    emailMasked: maskAccount(u.email),
    emailVerified: u.emailVerified,
  }));
}

/** An academy's admin and finance staff: name, masked address, the role word. */
async function staffOf(tenantId: string): Promise<OperatorStaffWire[]> {
  const { members } = await iam.opsStaffRoles({
    authData: authAs({ tenantID: tenantId, name: "Academorix ops" }),
  });
  if (members.length === 0) return [];
  const { users } = await identity.userDirectory({
    userIds: [...new Set(members.map((m) => m.userId))],
  });
  const byId = new Map(users.map((u) => [u.userId, u]));
  const out: OperatorStaffWire[] = [];
  for (const m of members) {
    const u = byId.get(m.userId);
    if (!u || (m.role !== "admin" && m.role !== "finance")) continue;
    out.push({
      userId: u.userId,
      name: u.name,
      emailMasked: maskAccount(u.email),
      emailVerified: u.emailVerified,
      role: m.role,
    });
  }
  return out.sort((x, y) => x.role.localeCompare(y.role) || x.name.localeCompare(y.name));
}

/**
 * The DPA the academy accepted (tenancy migration 65), with the accepting member's name: the version,
 * the time and a name, never an address. Null when none is recorded. A failed name lookup leaves the
 * name out and still shows the version and the time.
 */
export async function dpaOf(
  dpa: { version: string; acceptedAt: string | null; acceptedBy: string | null } | null,
): Promise<OperatorDpaAcceptanceWire | null> {
  if (!dpa) return null;
  const acceptedByName = dpa.acceptedBy
    ? await identity.userDirectory({ userIds: [dpa.acceptedBy] }).then(
        (r) => r.users[0]?.name ?? null,
        (e: unknown) => {
          warn("support: operator academy page part unavailable", {
            part: "dpa",
            error: e instanceof Error ? e.message : String(e),
          });
          return null;
        },
      )
    : null;
  return {
    version: dpa.version,
    preRecord: dpa.version === DPA_VERSION_PRE_RECORD,
    acceptedAt: dpa.acceptedAt,
    acceptedByName,
  };
}

/** The academy page's "modules added to this type" (ACA-2583): every module the type leaves out. */
export function typeModulesWire(
  businessType: string,
  added: readonly string[],
): OperatorTypeModulesWire {
  return {
    businessType,
    businessTypeLabel: businessTypeOf(businessType).label,
    modules: typeModulesAddable(businessType).map((key) => ({
      key,
      label: MODULE_FLAGS[key].label,
      added: added.includes(key),
    })),
  };
}

/** The operator's name for a stacking exception; null when the account is gone or the lookup fails. */
async function operatorNameOf(userId: string): Promise<string | null> {
  return identity.userDirectory({ userIds: [userId] }).then(
    (r) => r.users[0]?.name ?? null,
    (e: unknown) => {
      warn("support: operator academy page part unavailable", {
        part: "stacking.setBy",
        error: e instanceof Error ? e.message : String(e),
      });
      return null;
    },
  );
}

/**
 * Stacking governance for one academy (ACA-2492; the rule is ACA-769's): tenancy's internal read,
 * every higher plan including Enterprise, what the academy itself sees (`shown`: self-serve plans
 * only, none under an exception), and the Ops exception in force with the operator's name (read
 * per request, never stored here). Ids, plan ids and integer minor units.
 */
export async function stackingOf(tenantId: string): Promise<OperatorStackingWire> {
  const s = await tenancy.academyAddOnStackingInternal({ tenantId });
  const exception: OperatorStackingExceptionWire | null = s.exception
    ? {
        reason: s.exception.reason,
        endsAt: s.exception.endsAt,
        setAt: s.exception.setAt,
        setByName: await operatorNameOf(s.exception.setBy),
      }
    : null;
  return { plan: s.plan, shown: s.shown, offers: s.offers, exception };
}

// --- Academy page ---------------------------------------------------------------------------------

export const operatorTenant = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id",
  },
  async (req: { id: string }): Promise<OperatorTenantDetailWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      const t = await academyOf(req.id);
      const settled = <T>(p: Promise<T>, fallback: T, what: string): Promise<T> =>
        p.catch((e: unknown) => {
          warn("support: operator academy page part unavailable", {
            part: what,
            error: e instanceof Error ? e.message : String(e),
          });
          return fallback;
        });
      const [
        subs,
        payments,
        owners,
        staff,
        flags,
        grantRows,
        log,
        marked,
        live,
        leadless,
        offer,
        dpa,
        typeModules,
        aiCredits,
        messaging,
        billing,
        stacking,
      ] = await Promise.all([
        settled(tenancy.opsSubscriptions({ ids: [t.id], limit: 1 }), { subscriptions: [] }, "subs"),
        settled(paymentsOf([t]), [], "payments"),
        settled(ownersOf(t.id), [], "owners"),
        settled(staffOf(t.id), [], "staff"),
        settled(
          config.listFlagOverrides({ layer: "tenant", tenantId: t.id }),
          { overrides: [] },
          "flags",
        ),
        withPrivileged((em) =>
          em.find(
            SupportGrantRow,
            { tenantId: t.id as never, status: "active", expiresAt: { $gt: new Date() } },
            { orderBy: { expiresAt: "asc" }, filters: { tenant: false } },
          ),
        ),
        withGlobal(await getOrm(), (em) =>
          em.find(
            OperatorTenantLogRow,
            { tenantId: t.id as never },
            { orderBy: { createdAt: "desc" }, limit: 100 },
          ),
        ),
        // Who marked the academy live from here: read on its own, so a long trail never hides it.
        withGlobal(await getOrm(), (em) =>
          em.findOne(
            OperatorTenantLogRow,
            { tenantId: t.id as never, kind: "action", action: "academy.went_live" },
            { orderBy: { createdAt: "desc" } },
          ),
        ),
        liveStates([t.id]),
        leadlessAcademies([t.id]),
        // L13 review (finding 5): the founding offer and whether it prices this academy's market.
        settled(tenancy.opsFoundingOfferStatus({ id: t.id }), { offer: null }, "offer"),
        // The DPA the academy accepted (read-only): version, time and the member's name.
        dpaOf(t.dpa),
        // The business type and the modules added to it (ACA-2583).
        settled(tenancy.typeModules({ tenantId: t.id }), { academy: null }, "typeModules"),
        // ACA-2634: AI credits and text messages this month, read as the academy (counts only),
        // and the Academorix subscription's price, card and invoices from billing.
        settled<AiCreditsSource | null>(ai.opsAcademyCredits(asAcademy(t.id)), null, "aiCredits"),
        settled<MessagingSource | null>(
          notifications.opsMessagingUsage(asAcademy(t.id)),
          null,
          "messaging",
        ),
        settled<OperatorBillingCardWire | null>(
          tenancy.opsBillingCard({ id: t.id }),
          null,
          "billing",
        ),
        // ACA-2492: the academy's add-ons against the plans that include them, and any exception.
        settled(stackingOf(t.id), null, "stacking"),
      ]);
      info("support: operator opened an academy", { operator: a.userID, tenant: t.id });
      const state = live.get(t.id) ?? null;
      const sub = subs.subscriptions[0];
      return {
        tenant: tenantWire(t, state, leadless ? leadless.has(t.id) : null),
        subscription: sub ? (({ isDemo: _d, ...s }) => s)(sub) : null,
        payments: payments[0] ?? null,
        owners,
        staff,
        flags: flags.overrides,
        grants: grantRows.map(fromAcademy).map((g) => ({
          id: g.id,
          scope: g.scope,
          tenantId: t.id,
          tenantName: t.name,
          grantorName: g.grantorName,
          impersonatedName: g.impersonatedName,
          reason: g.reason,
          special: g.special,
          expiresAt: g.expiresAt.toISOString(),
        })),
        log: log.map((r): OperatorLogEntryWire => ({
          id: r.id as string,
          kind: r.kind === "note" ? "note" : "action",
          action: r.action ?? null,
          body: r.body,
          operatorName: r.operatorName,
          at: r.createdAt.toISOString(),
          origin: originOf(r.origin),
        })),
        liveMarkedBy:
          state?.live && marked
            ? { operatorName: marked.operatorName, at: marked.createdAt.toISOString() }
            : null,
        offer: offer.offer,
        dpa,
        typeModules: typeModules.academy
          ? typeModulesWire(typeModules.academy.businessType, typeModules.academy.added)
          : null,
        usageCounters: usageCountersOf(aiCredits, messaging, new Date()),
        billing,
        stacking,
      };
    }),
);

/*
 * The academy's live Stripe balance and recent payouts (row 20.19), read from Stripe through
 * commerce on the academy's connected account. Read-only: Academorix holds no academy money and
 * nothing here can move it. Roster-gated (`support` capability, on top of the Operator Flag and
 * second factor) and every read is one operator-trail row, written BEFORE Stripe is asked, so a
 * look at an academy's money is never unrecorded. Amounts, statuses and dates only: the payout
 * reference is masked and no bank detail is read.
 */
export const operatorTenantPayments = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id/payments",
  },
  async (req: { id: string }): Promise<OperatorTenantPaymentsWire> =>
    guard(async () => {
      const a = await operatorFor(true);
      const t = await academyOf(req.id);
      await logOperatorAction(
        a,
        t.id,
        "payments.balance_viewed",
        "Viewed the live Stripe balance and recent payouts",
      );
      const m = await commerce.opsConnectMoney({ tenantId: t.id });
      info("support: operator read an academy's balance and payouts", {
        operator: a.userID,
        tenant: t.id,
        live: m.live,
        payouts: m.payouts.length,
      });
      return {
        tenantId: t.id,
        connectState: m.connect.state,
        accountRef: m.connect.accountRef,
        payoutsEnabled: m.connect.payoutsEnabled,
        live: m.live,
        balances: m.balances,
        payouts: m.payouts,
        fetchedAt: m.fetchedAt,
      };
    }),
);

export const addOperatorNote = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/notes",
  },
  async (
    req: Idem & { id: string; body: string; origin?: "assistant" },
  ): Promise<OperatorLogEntryWire> =>
    guard(async () => {
      const a = await operatorWithStepUpPolicy("academyNote");
      const body = (req.body ?? "").trim();
      if (!body || body.length > 2000)
        throw coded.invalidArgument(
          "support_note_is_1_2000_characters",
          "a note is 1–2000 characters",
        );
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `operatorNote:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const id = newPublicId("event");
          const at = new Date();
          const origin = originOf(req.origin);
          await withGlobal(await getOrm(), async (em) => {
            em.create(OperatorTenantLogRow, {
              id: id as never,
              tenantId: req.id as never,
              operatorUserId: a.userID as never,
              operatorName: await callerName(a),
              kind: "note",
              action: null,
              body,
              before: null,
              after: null,
              origin,
              createdAt: at,
            });
            await em.flush();
          });
          return {
            id,
            kind: "note" as const,
            action: null,
            body,
            operatorName: await callerName(a),
            at: at.toISOString(),
            origin,
          };
        },
      );
    }),
);

// --- Account actions ------------------------------------------------------------------------------

export const extendTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/trial",
  },
  async (req: AssistableAction & { days: number }): Promise<{ trialEndsAt: string }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `extendTrial:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsExtendTrial({ id: req.id, days: req.days });
          await recordAction(
            a,
            req.id,
            "plan.trial_extended",
            reason,
            req.idempotencyKey,
            { field: "trial_ends_at", before: r.before, after: r.trialEndsAt },
            [],
            originOf(req.origin),
          );
          return { trialEndsAt: r.trialEndsAt };
        },
      );
    }),
);

/**
 * Mark an academy live (pilot, owner decision C-2 / L-2): the academy was founded from an operator
 * invite, runs on the trial plan with online payments off, and the owner's own Go live would stay
 * blocked by the plan step. Operator + `support` capability, a reason, audited. Setup mode ends:
 * families start receiving push and email.
 */
export const markAcademyLive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/go-live",
  },
  async (req: AssistableAction): Promise<{ liveAt: string; changed: boolean }> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `markLive:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsMarkLive({ id: req.id });
          if (r.changed)
            await recordAction(
              a,
              req.id,
              "academy.went_live",
              reason,
              req.idempotencyKey,
              { field: "live", before: false, after: true },
              [],
              originOf(req.origin),
            );
          return r;
        },
      );
    }),
);

/**
 * "Modules added to this type" (ACA-2583, CTO ruling 2): replace the modules added to the academy's
 * business type, each one a module the type leaves out (a gym's medical modules, an academy's front
 * desk). The server's type rule (the type gate, config's moduleFlag) and the Member Config follow
 * the list at once. Roster `platform_config`, a fresh second factor (step-up) and a reason, as every
 * module write; idempotent; audited in the academy's log and the operator trail with the module
 * keys before and after (ids and keys only).
 */
export const setTenantTypeModules = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/type-modules",
  },
  async (req: TenantAction & { modules: string[] }): Promise<OperatorTypeModulesWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = await reasonOf(req.reason);
      if (!Array.isArray(req.modules) || req.modules.length > 50)
        throw coded.invalidArgument(
          "support_type_modules_list",
          "modules is a list of module keys, at most 50",
        );
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `typeModules:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsSetTypeModules({ id: req.id, modules: req.modules });
          if (r.before.join(",") !== r.after.join(","))
            await recordAction(
              a,
              req.id,
              "academy.type_modules_changed",
              reason,
              req.idempotencyKey,
              { field: "type_modules_added", before: r.before, after: r.after },
            );
          return typeModulesWire(r.businessType, r.after);
        },
      );
    }),
);

export const changeTenantPlan = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/plan",
  },
  async (req: AssistableAction & { plan: string }): Promise<{ plan: string }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `changePlan:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsChangePlan({ id: req.id, plan: req.plan });
          await recordAction(
            a,
            req.id,
            "plan.changed",
            reason,
            req.idempotencyKey,
            { field: "plan", before: r.before, after: r.plan },
            [],
            originOf(req.origin),
          );
          return { plan: r.plan };
        },
      );
    }),
);

/**
 * Set or clear the founding offer on an already-founded academy (L13 review, item 7): the pilot
 * academy founded before its invite carried the offer, or an offer given by mistake. Operator +
 * `support` capability, a reason of the `ops.reason.*` length, idempotent, audited in the academy's log
 * and the operator trail. Tenancy refuses once the academy has subscribed, checks the key and the
 * places (`foundingOffer.places`, ACA-2135) under the offer's lock, and never restarts the free
 * months when the same key is set again (a no-op, not audited). A grant refused because the places
 * are used up is recorded in the operator trail with the reason. The client sends a key only.
 */
export const setTenantFoundingOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/founding-offer",
  },
  async (
    req: TenantAction & { offer: string | null },
  ): Promise<{ offer: OperatorFoundingOfferWire | null; changed: boolean }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      if (req.offer !== null && typeof req.offer !== "string")
        throw coded.invalidArgument(
          "support_offer_is_founding_offer_key_or_null",
          "offer is a founding offer key, or null to clear it",
        );
      const t = await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `foundingOffer:${a.userID}:${t.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // L13 review: the operator trail records the request BEFORE tenancy commits, so a failed
          // audit followed by a retry (which tenancy answers `changed: false`) never leaves a price
          // grant with no record of who asked for it.
          await logOperatorAction(
            a,
            t.id,
            "founding_offer.requested",
            `${req.offer ? `Set the ${req.offer} founding offer` : "Clear the founding offer"}: ${reason}`,
          );
          const r = await tenancy
            .opsSetFoundingOffer({ id: t.id, offer: req.offer ?? null, operatorId: a.userID })
            .catch(async (e: unknown) => {
              await trailPlacesRefusal(a, t.id, e, reason);
              throw e;
            });
          // `plan.changed` (catalogued in @academorix/audit) with the `offer` field: set or cleared.
          // L13 confirming read: a set offer also records the monthly amount during the offer
          // (0 while it is free) and the currency.
          if (r.changed)
            await recordAction(
              a,
              t.id,
              "plan.changed",
              reason,
              req.idempotencyKey,
              { field: "offer", before: r.before, after: r.after },
              r.after && r.offer?.monthly
                ? [
                    { field: "amountMinor", after: r.offer.monthly.amountMinor, class: "internal" },
                    { field: "currency", after: r.offer.monthly.currency, class: "public" },
                  ]
                : [],
            );
          return { offer: r.offer, changed: r.changed };
        },
      );
    }),
);

/**
 * Set or clear an academy's stacking exception (ACA-2492): for `days` (1–365) the academy is shown
 * no "these add-ons cost X, a higher plan includes them for Y more" comparison (Settings > Plan,
 * checkout); `days: null` clears it. Display only: nothing is charged, refused or discounted.
 * Operator with the roster's `billing` capability and a fresh second factor, a reason of the
 * `ops.reason.*` length, idempotent, audited (`billing.stacking_exception_set` / `_cleared`) in the
 * academy's log and the operator trail. Clearing an academy with none in force records nothing.
 */
export const setTenantStackingException = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/stacking-exception",
  },
  async (
    req: TenantAction & { days: number | null },
  ): Promise<{ exception: OperatorStackingExceptionWire | null; changed: boolean }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      if (req.days !== null && !stackingExceptionDaysOk(req.days))
        throw coded.invalidArgument(
          "support_stacking_exception_days",
          `days must be 1–${STACKING_EXCEPTION_MAX_DAYS}, or null to clear the exception`,
        );
      const t = await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `stackingException:${a.userID}:${t.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsSetStackingException({
            tenantId: t.id,
            days: req.days,
            reason,
            operatorId: a.userID,
          });
          if (r.changed)
            await recordAction(
              a,
              t.id,
              r.exception ? "billing.stacking_exception_set" : "billing.stacking_exception_cleared",
              reason,
              req.idempotencyKey,
              {
                field: "stacking_exception_ends_at",
                before: r.before?.endsAt ?? null,
                after: r.exception?.endsAt ?? null,
              },
            );
          return {
            exception: r.exception
              ? {
                  reason: r.exception.reason,
                  endsAt: r.exception.endsAt,
                  setAt: r.exception.setAt,
                  setByName: await callerName(a),
                }
              : null,
            changed: r.changed,
          };
        },
      );
    }),
);

export const applyTenantCredit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/credit",
  },
  async (
    req: TenantAction & { amountMinor: number },
  ): Promise<{ amountMinor: number; currency: string }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `applyCredit:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsApplyCredit({
            id: req.id,
            amountMinor: req.amountMinor,
            description: reason,
            key: req.idempotencyKey,
          });
          await recordAction(a, req.id, "billing.credit_applied", reason, req.idempotencyKey, {
            field: "credit",
            before: null,
            after: `${r.amountMinor} ${r.currency}`,
          });
          return { amountMinor: r.amountMinor, currency: r.currency };
        },
      );
    }),
);

/**
 * ACA-2135: apply a coupon to one academy — `percentOff` (1–100) off its Academorix subscription
 * for `months` (1–24) months, a Stripe coupon made through tenancy's billing adapter. Operator with
 * the roster's `billing` capability and the second factor, a reason of 10 to 500 characters,
 * idempotent, audited (`billing.coupon_applied`) in the academy's log and the operator trail. A
 * billing subscription gets it now; an academy without one (no card yet) on its first checkout; one
 * still in a trial when the trial ends (`trial_end`, ACA-2161).
 */
export const applyTenantCoupon = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/coupon",
  },
  async (
    req: TenantAction & { percentOff: number; months: number },
  ): Promise<{
    percentOff: number;
    months: number;
    appliesTo: "subscription" | "checkout" | "trial_end";
  }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await reasonOf(req.reason);
      const problem = opsCouponProblem(req.percentOff, req.months);
      if (problem) throw coded.invalidArgument("support_coupon_out_of_bounds", problem);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `applyCoupon:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsApplyCoupon({
            id: req.id,
            percentOff: req.percentOff,
            months: req.months,
            key: req.idempotencyKey,
          });
          await recordAction(
            a,
            req.id,
            "billing.coupon_applied",
            reason,
            req.idempotencyKey,
            { field: "coupon", before: null, after: `${r.percentOff}% for ${r.months} months` },
            [{ field: "appliesTo", after: r.appliesTo, class: "public" }],
          );
          return { percentOff: r.percentOff, months: r.months, appliesTo: r.appliesTo };
        },
      );
    }),
);

/** "Resend owner invite": the owner's sign-up verification email, again (unverified owners only). */
export const resendOwnerEmail = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/owner-email",
  },
  async (req: TenantAction & { userId: string }): Promise<{ sent: boolean }> =>
    guard(async () => {
      const a = await operatorWithStepUpPolicy("ownerEmail");
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      const owners = await ownersOf(req.id);
      if (!owners.some((o) => o.userId === req.userId))
        throw coded.notFound("support_owner_not_found", "owner not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `ownerEmail:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await identity.opsResendVerification({ userId: req.userId });
          if (r.sent)
            await recordAction(a, req.id, "owner.verification_resent", reason, req.idempotencyKey, {
              field: "owner_email",
              before: null,
              after: "verification email sent",
            });
          return r;
        },
      );
    }),
);

const ACCESS_COPY: Record<"en" | "ar" | "ru", { title: string; body: (r: string) => string }> = {
  en: {
    title: "Academorix support asks for access",
    body: (r) =>
      `Our support team asks for temporary access to your academy: "${r}". Nothing is opened until you grant it from Help & support, and you can revoke it at any time.`,
  },
  ar: {
    title: "فريق دعم أكاديموريكس يطلب صلاحية الوصول",
    body: (r) =>
      `يطلب فريق الدعم صلاحية وصول مؤقتة إلى أكاديميتك: "${r}". لن يُفتح شيء حتى تمنحها من المساعدة والدعم، ويمكنك إلغاؤها في أي وقت.`,
  },
  ru: {
    title: "Служба поддержки Academorix запрашивает доступ",
    body: (r) =>
      `Служба поддержки просит временный доступ к вашей академии: «${r}». Ничего не откроется, пока вы не предоставите доступ в разделе «Помощь и поддержка»; отозвать его можно в любое время.`,
  },
};

/**
 * Request support access (spec 046): the academy's owners get an email and an in-app notice
 * with the reason and a link to grant it. The operator gets nothing until an owner grants.
 */
export const requestSupportAccess = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/access-request",
  },
  async (req: TenantAction): Promise<{ notified: number }> =>
    guard(async () => {
      const a = await operatorWithStepUpPolicy("accessRequest");
      const reason = await reasonOf(req.reason);
      await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `accessRequest:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { userIds } = await iam.rootOwners({
            authData: authAs({ tenantID: req.id, name: "Academorix support" }),
          });
          const { contacts } = userIds.length
            ? await identity.supportContacts({ userIds })
            : { contacts: [] };
          const key = `support-request:${req.id}:${req.idempotencyKey}`;
          let notified = 0;
          for (const c of contacts) {
            const lang = c.locale === "ar" ? "ar" : c.locale === "ru" ? "ru" : "en";
            const copy = ACCESS_COPY[lang];
            const body = copy.body(reason);
            try {
              await notifications.sendTransactionalEmail({
                to: c.email,
                subject: copy.title,
                html: `<p>${body.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)}</p>`,
                text: body,
                idempotencyKey: `${key}:${c.userId}`,
              });
              notified++;
            } catch (e) {
              warn("support: access request email not sent", {
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
          if (contacts.length)
            await notifications
              .emitIntents(
                {
                  intents: contacts.map((c) => {
                    const copy =
                      ACCESS_COPY[c.locale === "ar" ? "ar" : c.locale === "ru" ? "ru" : "en"];
                    return {
                      category: "account",
                      kind: "support_access",
                      dedupeKey: `${key}:${c.userId}`,
                      recipientUserId: c.userId,
                      athleteId: null,
                      title: copy.title,
                      body: copy.body(reason),
                      data: { event: "requested" },
                    };
                  }),
                },
                { authData: authAs({ tenantID: req.id, name: "Academorix support" }) },
              )
              .catch((e: unknown) =>
                warn("support: access request notice not delivered", {
                  error: e instanceof Error ? e.message : String(e),
                }),
              );
          await recordAction(a, req.id, "support_access.requested", reason, req.idempotencyKey, {
            field: "support_access",
            before: null,
            after: "requested",
          });
          return { notified };
        },
      );
    }),
);

// --- Leads ----------------------------------------------------------------------------------------

/** Pure: an academy's lead stage, or null once it pays (or is not a lead at all). */
export function leadStage(
  t: { status: string; planStatus: string | null; athletes: number | null },
  billingStatus: string | null,
): OperatorLeadWire["stage"] | null {
  if (billingStatus === "active" || billingStatus === "past_due" || billingStatus === "trialing")
    return null;
  if (t.status === "setup") return "setup";
  if (t.status !== "active") return null;
  if (t.planStatus === "read_only") return "lapsed";
  if (t.planStatus !== "trialing") return null;
  return (t.athletes ?? 0) > 0 ? "activated" : "exploring";
}

export const operatorLeads = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/leads" },
  async (): Promise<{ leads: OperatorLeadWire[] }> =>
    guard(async () => {
      const a = await operatorFor(false);
      const [{ tenants }, { subscriptions }] = await Promise.all([
        tenancy.operatorDirectory({ limit: 500 }),
        tenancy.opsSubscriptions({ limit: 500 }),
      ]);
      const billing = new Map(subscriptions.map((s) => [s.tenantId, s.billingStatus]));
      const leads: OperatorLeadWire[] = [];
      for (const t of tenants) {
        if (t.isDemo) continue;
        const stage = leadStage(t, billing.get(t.id) ?? null);
        if (!stage) continue;
        leads.push({
          tenantId: t.id,
          name: t.name,
          slug: t.slug,
          country: t.country,
          createdAt: t.createdAt,
          stage,
          planStatus: t.planStatus,
          trialEndsAt: t.trialEndsAt,
          athletes: t.athletes,
          staffLogins: t.staffLogins,
        });
      }
      leads.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      info("support: operator listed leads", { operator: a.userID, count: leads.length });
      return { leads };
    }),
);

// --- Feature flags --------------------------------------------------------------------------------

const scalar = (v: unknown): boolean | number | string | null =>
  typeof v === "boolean" || typeof v === "number" || typeof v === "string" ? v : null;

/**
 * The interim EU entry a cell runs in, on the wire (ACA-3137): written out for Encore's parser, the
 * same members as the domain's `InterimRegionKey`. The handler returns the domain key into it, so a
 * new interim entry fails the typecheck until the wire names it too.
 */
export type OperatorInterimRegionWire = "eu-milan" | "fi-helsinki" | "eu-paris";

/** `GET /support/operator/flags`. */
export interface OperatorFlagsWire {
  flags: OperatorFlagWire[];
  environment: string;
  /**
   * The interim EU entry this cell runs in (ACA-3137: `eu-milan` in eu-south-1, `eu-paris` in
   * eu-west-3), or null. The Ops banner names the running region from it, never from a guess.
   */
  interimRegion?: OperatorInterimRegionWire | null;
}

export const operatorFlags = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/flags" },
  async (): Promise<OperatorFlagsWire> =>
    guard(async () => {
      await operatorFor(false);
      const [{ overrides }, state, { attestations }] = await Promise.all([
        config.listFlagOverrides({ layer: "global" }),
        config.opsConfigState(),
        config.listFlagAttestations(),
      ]);
      const env = state.env as AppEnv;
      const set = new Map(overrides.map((o) => [o.key, o.value]));
      const attested = new Map(
        attestations.map((x): [string, OperatorAttestationWire] => [
          x.key,
          {
            document: x.document,
            version: x.version,
            statement: x.statement,
            status: x.status,
            record: x.record,
          },
        ]),
      );
      const catalogue: FlagCatalogue = FLAG_CATALOGUE;
      // ACA-3137: on interim EU hosting the host rule holds residency.interimEu on (config forces it),
      // so its default here reads on too and the Ops banner shows, naming the running region.
      const interim = currentInterimRegion();
      const interimHost = interim !== null;
      const flags = Object.entries(catalogue).map(([key, def]): OperatorFlagWire => ({
        key,
        kind: def.kind,
        type: def.type,
        label: def.label,
        default: key === RESIDENCY_INTERIM_EU_FLAG && interimHost ? true : def.default[env],
        override: scalar(set.get(key)),
        tenantOverridable: def.tenantOverridable,
        plans: def.plans ? [...def.plans] : null,
        attestation: attested.get(key) ?? null,
      }));
      return { flags, environment: state.env, interimRegion: interim?.key ?? null };
    }),
);

interface FlagWrite extends Idem {
  key: string;
  /** The value, or null to remove the override. */
  value: boolean | number | string | null;
  reason: string;
  /**
   * An attestation flag switched on (ACA-2587): the version of the statement the operator read
   * and confirmed (`OperatorAttestationWire.version`). Config refuses the write without it, or
   * with a version that is no longer in force.
   */
  attestedVersion?: string;
}

type FlagWritten = { key: string; value: boolean | number | string | null };

/**
 * The operator-trail line of an attestation (ACA-2587): the key, the record's id and the version.
 * Ids only — no reason, no name, no statement text.
 */
export function attestationTrailBody(
  key: string,
  x: { id: string; state: "attested" | "withdrawn"; version: string },
): string {
  return x.state === "attested"
    ? `${key} attested at version ${x.version} (attestation ${x.id})`
    : `${key} withdrawn, version ${x.version} was in force (attestation ${x.id})`;
}

/**
 * One flag override (global, one academy, or one user). `platform_config` + a fresh second
 * factor (the callers' `operatorWith`), a reason of the `ops.reason.*` length; config validates
 * the key, the layer and the value's shape, keeps `override_history` and audits an academy
 * override in the academy's log; the operator trail keeps the operator's side with before / after.
 * The AI provider switch's flags are written through that switch only (ACA-2523, its checks and
 * write order live there); switching Bedrock off (global, an explicit false: the incident kill
 * switch) stays possible here as well. `ai.provider.bedrock` is never set for one academy or user
 * (owner ruling, 30 Nov 2026: always on in staging and production).
 */
async function writeFlag(
  a: AuthData,
  layer: FlagLayer,
  req: FlagWrite,
  subject: { tenantId?: string; userId?: string } = {},
): Promise<FlagWritten> {
  const bedrockLayer = bedrockLayerRefusal(req.key, layer);
  if (bedrockLayer) throw coded.failedPrecondition("ai_bedrock_platform_only", bedrockLayer);
  if (switchOnlyWrite(req.key, req.value))
    throw coded.failedPrecondition("ai_provider_switch_only", SWITCH_ONLY_WRITE);
  // A Bedrock tier's model (ACA-2616) must be offered, so priced, in the Region in effect.
  if (layer === "global" && req.key.startsWith("ai.model.")) {
    const region = (await config.capabilityValues({ keys: ["ai.bedrock.region"] })).text[
      "ai.bedrock.region"
    ];
    const refused = tierWriteRefusal(req.key, req.value, region);
    if (refused) throw coded.failedPrecondition(refused.code, refused.message);
  }
  const reason = await reasonOf(req.reason);
  const r = await config.setFlagOverride({
    idempotencyKey: req.idempotencyKey,
    layer,
    ...subject,
    key: req.key,
    value: req.value,
    reason,
    ...(req.attestedVersion === undefined ? {} : { attestedVersion: req.attestedVersion }),
  });
  if (r.attestation) {
    // ACA-2587: an attestation's trail row carries ids and the version only, never the reason
    // or a name; config's override history keeps the reason for those who may read it.
    await logOperatorAction(
      a,
      null,
      r.attestation.state === "attested"
        ? "flag_attestation.attested"
        : "flag_attestation.withdrawn",
      attestationTrailBody(req.key, r.attestation),
      { key: req.key, before: r.before, after: r.after },
    );
    info("support: operator recorded an attestation", {
      operator: a.userID,
      key: req.key,
      state: r.attestation.state,
      version: r.attestation.version,
    });
    return { key: r.key, value: r.after };
  }
  await logOperatorAction(
    a,
    subject.tenantId ?? null,
    layer === "user" ? "feature_flag.user_overridden" : "feature_flag.overridden",
    // No account id for a user-layer change: roster holders without `platform_config` read the
    // trail; config's history keeps the full row for those who may.
    `${req.key} = ${req.value === null ? "default" : String(req.value)} — ${reason}`,
    { key: req.key, before: r.before, after: r.after },
  );
  info("support: operator set a flag", { operator: a.userID, layer, key: req.key });
  return { key: r.key, value: r.after };
}

export const setGlobalFlag = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/support/operator/flags" },
  async (req: FlagWrite): Promise<FlagWritten> =>
    guard(async () =>
      writeFlag(await operatorWith("platform_config", { stepUp: true }), "global", req),
    ),
);

export const setTenantFlag = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/tenants/:id/flags",
  },
  async (req: FlagWrite & { id: string }): Promise<FlagWritten> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      await academyOf(req.id);
      return writeFlag(a, "tenant", req, { tenantId: req.id });
    }),
);

/*
 * User-layer overrides (config's third layer; today only `earlyAccess` allows it, read by the
 * mobile pay screen and the console sign-in). The operator names an account by its id (`usr_…`);
 * it must exist, and nothing about it is returned but the overrides themselves. Reads need
 * `platform_config` too: which preview one person has is not for every operator.
 */

/** The account id, or `not_found` (a malformed id, or no such account). */
async function accountOf(userId: string): Promise<string> {
  if (!tryFromPublicId("user", userId))
    throw coded.notFound("support_account_not_found", "account not found");
  const { users } = await identity.userDirectory({ userIds: [userId] });
  if (!users.some((u) => u.userId === userId))
    throw coded.notFound("support_account_not_found", "account not found");
  return userId;
}

export const operatorUserFlags = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/users/:userId/flags",
  },
  async (req: {
    userId: string;
  }): Promise<{
    userId: string;
    overrides: { key: string; value: boolean | number | string | null; updatedAt: string }[];
  }> =>
    guard(async () => {
      await operatorWith("platform_config");
      const userId = await accountOf(req.userId);
      const { overrides } = await config.listFlagOverrides({ layer: "user", userId });
      return { userId, overrides };
    }),
);

export const setUserFlag = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/users/:userId/flags",
  },
  async (req: FlagWrite & { userId: string }): Promise<FlagWritten> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const userId = await accountOf(req.userId);
      return writeFlag(a, "user", req, { userId });
    }),
);

// --- Announcement banner --------------------------------------------------------------------------

interface AnnouncementWire {
  state: "operational" | "maintenance";
  /** The banner text every academy sees (operational), or the maintenance screen's message. */
  message: string | null;
  until: string | null;
}

export const operatorAnnouncement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/announcement",
  },
  async (): Promise<AnnouncementWire> =>
    guard(async () => {
      await operatorFor(false);
      return (await config.opsConfigState()).status;
    }),
);

/**
 * Set the platform banner (state `operational` + a message: an in-app banner for every academy
 * until `until`) or maintenance. `platform_config` + a fresh second factor and a reason of
 * `ops.reason.*` length; config keeps the history (before, after, who, why, when) and the change is
 * in the operator trail.
 */
export const setAnnouncement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/announcement",
  },
  async (req: Idem & AnnouncementWire & { reason: string }): Promise<AnnouncementWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const rule = await operatorReasonRule();
      const reason = validReason(req.reason, rule);
      const message = req.message?.trim() || null;
      if (message && message.length > 280)
        throw coded.invalidArgument(
          "support_keep_banner_under_280_characters",
          "keep the banner under 280 characters",
        );
      const r = await config.setPlatformStatus({
        idempotencyKey: req.idempotencyKey,
        state: req.state,
        message,
        until: req.until ?? null,
        reason,
        reasonRule: rule,
      });
      await logOperatorAction(
        a,
        null,
        "platform.status_changed",
        `${r.status.state}${r.status.message ? ` — ${r.status.message}` : ""} — ${reason}`,
        { key: "platform.status", before: r.before, after: r.status },
      );
      info("support: operator set the platform banner", {
        operator: a.userID,
        state: r.status.state,
      });
      return r.status;
    }),
);

// --- System health --------------------------------------------------------------------------------

/** The counts the health check reads now (shared by the endpoint and the hourly sample, I3). */
export async function currentHealth(): Promise<
  Pick<OperatorHealthWire, "deliveries" | "platform" | "openTickets">
> {
  const [deliveries, state, tickets] = await Promise.all([
    notifications.opsDeliveryHealth().catch(() => null),
    config.opsConfigState().catch(() => null),
    withPrivileged((em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM support_tickets WHERE status IN ('open', 'waiting_on_member')`,
      ),
    ).catch(() => null),
  ]);
  return { deliveries, platform: state?.status ?? null, openTickets: tickets?.[0]?.n ?? null };
}

export const operatorHealth = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/health" },
  async (): Promise<OperatorHealthWire> =>
    guard(async () => {
      await operatorFor(false);
      const meta = appMeta();
      const [now, review, smsCode] = await Promise.all([
        currentHealth(),
        tenancy.latestReviewRun().catch(() => null),
        // ACA-721: the SMS Verify code length check (identity reads it; lengths only, no secret).
        identity.verifyCodeLengthStatus().catch(() => null),
      ]);
      return {
        environment: meta.environment.name,
        deployId: meta.deploy.id,
        revision: meta.build.revision,
        checkedAt: new Date().toISOString(),
        ...now,
        reviewSeed: review?.run ?? null,
        smsCode,
      };
    }),
);
