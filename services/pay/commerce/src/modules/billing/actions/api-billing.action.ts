import {
  applyDeskMembershipChange,
  applyPayerMembershipAction,
  invoiceVoidBlocker,
  MANUAL_PAYMENT_METHODS,
  MembershipChangeError,
  membershipCan,
  membershipRenewalOn,
  type DeskMembershipChange,
  type ManualPaymentMethod,
  type PayerMembershipAction,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people, tenancy } from "~encore/clients";

import { guard, coded } from "#lib/errors";
import {
  applyPayment,
  invoiceEvent,
  invoiceWire,
  issueInvoice,
  money,
  PAYABLE,
  vatIncludedSetting,
  type VatIncludedSetting,
} from "../functions/billing.function";
import {
  cancelNoticeBlocker,
  methodBlocker,
} from "../../commerce/functions/refund-cancel-rules.function";
import { pdfTextAt, refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import {
  CreditNoteRow,
  InvoiceRow,
  MembershipRow,
  PaymentMethodRow,
  PlanRow,
  type CreditNoteE,
  type Invoice,
  type Membership,
  type Plan,
} from "../../../database/entities/entities";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import { assertMayRaiseInvoice } from "../../commerce/functions/raise-while-paused.function";
import {
  billingPausedFor,
  canDecideInvoice,
} from "../../commerce/functions/invoice-flags.function";
import { regionalPlanPrice } from "../../commerce/functions/region-price.function";
import { upgradeNow } from "../../commerce/functions/upgrade.function";
import {
  letterheadLogo,
  letterheadOf,
  zatcaQrOf,
} from "../../pdf/functions/invoice-document.function";
import {
  renderInvoicePdf,
  type InvoiceLang,
  type InvoicePdfData,
} from "../../pdf/functions/invoice-pdf.function";
import { invoicePayments } from "../../commerce/services/ledger.service";
import { creditInvoiceBalance, voidInvoice } from "../../commerce/services/refunds.service";
import { loadNames, scopeNames, type Names } from "../../commerce/services/names.service";
import { getOrm } from "../../../database/orm";
import { buildSnapshot, type InvoiceSnapshot } from "../../commerce/functions/snapshot.function";
import { systemActor, userActor, writeOp, type Actor } from "../../commerce/services/op.service";
import { loadSettings } from "../../settings/functions/settings.function";
import {
  holds,
  me,
  read,
  readScoped,
  staff,
  today,
  type Caller,
} from "../../commerce/services/shared.service";
import { paymentProviderFor } from "../../commerce/services/stripe.service";
import { chargeAccountRef } from "../../commerce/actions/api-connect.action";
import { customerRefOf } from "../../commerce/services/stripe-customers.service";
import { methodWire, membershipWire } from "../../commerce/actions/api-family.action";
import { walkInPayerOf, WALK_IN_LABEL } from "../../commerce/actions/walk-in.action";
import type {
  AdminInvoiceRowWire,
  BulkResultWire,
  CardSetupWire,
  FamilyBillingWire,
  InvoiceFileWire,
  InvoiceWire,
  MembershipBoardRowWire,
  MembershipContractWire,
  MembershipPlanWire,
  MembershipsBoardWire,
  Money,
} from "../../commerce/functions/wire.function";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Pilot billing (BE-1, 2026-09-30): Finance › Memberships, Finance › Invoices (issue, void,
 * remind, record a transfer / cash payment — the owner's fallback while Stripe Connect is
 * pending), the commerce half of the family home, and the SetupIntent that saves a card.
 *
 * Every write runs through `writeOp` (idempotent, one transaction with its ledger postings,
 * audit and outbox events). Names come from people after the transaction (`names.ts`).
 * Tenant, payer and actor come from AuthData only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const MAX_BULK = 200;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function changeError(e: unknown): never {
  if (e instanceof MembershipChangeError)
    throw e.code === "invalid_argument"
      ? coded.invalidArgument("commerce_api_billing_invalid_input", e.message)
      : coded.failedPrecondition("commerce_api_billing_not_allowed_now", e.message);
  throw e;
}

/** Children the caller is a guardian of (people owns the links); [] when people can't say. */
async function myChildIds(): Promise<string[]> {
  try {
    return (await people.relationships()).childIds;
  } catch (e) {
    warn("commerce: relationships unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
}

/** The school each of these invoices bills (ACA-783), by invoice id; family invoices are absent. */
async function schoolBuyerNames(
  em: EntityManager,
  invoiceIds: readonly string[],
): Promise<Map<string, string>> {
  if (!invoiceIds.length) return new Map();
  const rows = await em.execute<{ invoice_id: string; legal_name: string }[]>(
    `SELECT si.invoice_id::text AS invoice_id, a.legal_name
       FROM school_invoices si
       JOIN billing_accounts a ON a.id = si.account_id
        AND a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      WHERE si.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND si.invoice_id = ANY(?::uuid[])`,
    // A Postgres array literal: the driver would expand a JS array into a list.
    [`{${invoiceIds.map((id) => fromPublicId("invoice", id)).join(",")}}`],
  );
  return new Map(rows.map((r) => [toPublicId("invoice", r.invoice_id), r.legal_name]));
}

/** Payer labels commerce itself knows (the walk-in payer). */
async function payerLabels(em: EntityManager): Promise<Map<string, string>> {
  const w = await walkInPayerOf(em);
  return new Map(w ? [[w, WALK_IN_LABEL]] : []);
}

// --- memberships ---------------------------------------------------------------------------------

/** Still owed per membership over its open invoices (total − ledger payments), one query. */
async function openDueByMembership(
  em: EntityManager,
  a: Caller,
): Promise<Map<string, { minor: number; currency: string }>> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  // A consolidated family invoice (spec 058 E.34) owes each child its line's share of what is due.
  const rows = await em.execute<{ mid: string; currency: string; due: string }[]>(
    `WITH open AS (
       SELECT i.id, i.membership_id, i.currency, i.total_minor, i.lines,
              i.total_minor - COALESCE((
                SELECT SUM(-e.amount_minor) FROM ledger_transactions t
                  JOIN ledger_entries e ON e.txn_id = t.id
                 WHERE t.tenant_id = ?::uuid AND t.invoice_id = i.id AND e.account LIKE 'receivable:%'
                   AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment', 'payment_reversal', 'invoice_credit')), 0) AS due
         FROM invoices i
        WHERE i.status IN ('issued', 'partially_paid', 'overdue'))
     SELECT x.mid::text AS mid, x.currency, SUM(x.due)::text AS due FROM (
       SELECT o.membership_id AS mid, o.currency, o.due FROM open o WHERE o.membership_id IS NOT NULL
       UNION ALL
       SELECT l.membership_id, o.currency,
              (o.due * ((o.lines->l.line_index->>'netMinor')::bigint
                        + (o.lines->l.line_index->>'taxMinor')::bigint)) / NULLIF(o.total_minor, 0)
         FROM open o JOIN invoice_memberships l ON l.tenant_id = ?::uuid AND l.invoice_id = o.id
        WHERE o.membership_id IS NULL) x
      WHERE x.due IS NOT NULL
      GROUP BY x.mid, x.currency`,
    [tenantUuid, tenantUuid],
  );
  return new Map(
    rows.map((r) => [
      toPublicId("membership", r.mid),
      { minor: Number(r.due), currency: r.currency },
    ]),
  );
}

const planShape = (p: Plan) => ({
  id: p.id,
  name: p.name,
  cadence: p.cadence,
  price: money(p.priceMinor, p.currency),
  teamId: p.teamId ?? null,
});

/** The plan a membership bills from: its plan id, else (older rows) the plan of the same name. */
function planOf(m: Membership, plans: readonly Plan[]): MembershipPlanWire {
  const p =
    (m.planId ? plans.find((x) => x.id === m.planId) : undefined) ??
    plans.find((x) => x.name === m.planName);
  return p
    ? { ...planShape(p), description: p.description }
    : {
        id: m.planId ?? "",
        name: m.planName,
        cadence: m.cadence,
        price: money(m.priceMinor, m.currency),
        teamId: null,
        description: "",
      };
}

function withPlanId(m: Membership, plans: readonly Plan[]): MembershipContractWire {
  const w = membershipWire(m);
  return { ...w, planId: w.planId || planOf(m, plans).id };
}

function boardRow(
  m: Membership,
  plans: readonly Plan[],
  names: Names,
  due: Map<string, { minor: number; currency: string }>,
  manage: boolean,
): MembershipBoardRowWire {
  const plan = planOf(m, plans);
  const athlete = names.athlete(m.athleteId);
  const owed = due.get(m.id);
  const state = {
    status: m.status,
    currentPeriodEnd: m.currentPeriodEnd,
    nextBillOn: m.nextBillOn ?? null,
    cancelAtPeriodEnd: m.cancelAtPeriodEnd,
    pausedAt: m.pausedAt ? m.pausedAt.toISOString() : null,
  };
  const can = membershipCan(state);
  const pending = m.pendingPlanId ? plans.find((p) => p.id === m.pendingPlanId) : undefined;
  return {
    membership: withPlanId(m, plans),
    plan: {
      id: plan.id,
      name: plan.name,
      cadence: plan.cadence,
      price: plan.price,
      teamId: plan.teamId,
    },
    athlete: { id: m.athleteId, name: names.athleteName(m.athleteId) },
    teamName: athlete?.teamName ?? null,
    branchName: athlete?.branchName ?? null,
    payer: names.payer(m.payerUserId),
    renewalOn: membershipRenewalOn(state),
    balance: owed && owed.minor > 0 ? money(owed.minor, owed.currency) : null,
    pendingPlan: m.pendingPlanId ? { id: m.pendingPlanId, name: pending?.name ?? "Plan" } : null,
    can: {
      pause: manage && can.pause,
      resume: manage && can.resume,
      cancel: manage && can.cancel,
      changePlan: manage && can.changePlan,
      // Spec 058 E.37: a desk freeze / injury pause needs a running membership.
      freeze: manage && (m.status === "active" || m.status === "past_due"),
    },
  };
}

async function boardRows(a: Caller, ids: string[] | null, status?: string) {
  const got = await readScoped(a, async (em) => {
    const where: Record<string, unknown> = {};
    if (ids) where.id = { $in: ids };
    if (status) where.status = status;
    return {
      rows: await em.find(MembershipRow, where, { orderBy: { createdAt: "asc" }, limit: 500 }),
      plans: await em.find(PlanRow, {}, { orderBy: { name: "asc" } }),
      due: await openDueByMembership(em, a),
      labels: await payerLabels(em),
    };
  });
  const names = await loadNames(
    got.rows.map((m) => m.athleteId),
    got.rows.map((m) => m.payerUserId),
    got.labels,
  );
  const manage = holds(a, "orders.manage");
  return {
    ...got,
    out: got.rows
      .map((m) => boardRow(m, got.plans, names, got.due, manage))
      .sort((x, y) => x.athlete.name.localeCompare(y.athlete.name)),
    manage,
  };
}

/** `GET /commerce/admin/memberships` — Finance › Memberships (orders.manage). */
export const adminMemberships = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/memberships" },
  async (req: { status?: Query<"status"> }): Promise<MembershipsBoardWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "orders.manage");
      const b = await boardRows(a, null, req.status);
      return {
        rows: b.out,
        plans: b.plans.filter((p) => p.active).map(planShape),
        can: { manage: b.manage },
      };
    }),
);

interface DeskChangeRequest extends Idem {
  id: string;
  kind: "pause" | "resume" | "cancel" | "change_plan";
  reason?: string | null;
  atPeriodEnd?: boolean | null;
  planId?: string | null;
}

function deskChange(req: DeskChangeRequest): DeskMembershipChange {
  switch (req.kind) {
    case "pause":
      return { kind: "pause", reason: req.reason ?? "" };
    case "resume":
      return { kind: "resume" };
    case "cancel":
      return { kind: "cancel", atPeriodEnd: !!req.atPeriodEnd, reason: req.reason ?? "" };
    case "change_plan":
      return { kind: "change_plan", planId: req.planId ?? "" };
    default:
      throw coded.invalidArgument(
        "commerce_kind_is_pause_resume_cancel_or_change",
        "kind is pause, resume, cancel or change_plan",
      );
  }
}

/**
 * `PUT /commerce/admin/memberships/:id` — pause / resume / cancel (now or at period end) /
 * change plan. A plan change is from the next period, except an upgrade (spec 058 E.38), which
 * applies now: the rest of the cycle's price difference is invoiced and the extra sessions
 * granted. Nothing else is charged or refunded. Audited.
 */
export const adminUpdateMembership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/memberships/:id",
  },
  async (req: DeskChangeRequest): Promise<MembershipBoardRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "orders.manage");
      fromPublicId("membership", req.id);
      const change = deskChange(req);
      if (change.kind === "change_plan" && change.planId) fromPublicId("plan", change.planId);
      // A team-bound plan must match one of the athlete's teams (people knows placements).
      const pre = await readScoped(a, async (em) => {
        const m = await em.findOne(MembershipRow, { id: req.id as never });
        const plan =
          change.kind === "change_plan" && change.planId
            ? await em.findOne(PlanRow, { id: change.planId as never })
            : null;
        return { m, plan };
      });
      if (!pre.m) throw coded.notFound("commerce_membership_not_found", "membership not found");
      if (change.kind === "change_plan" && change.planId && !pre.plan)
        throw coded.invalidArgument("commerce_choose_plan", "Choose a plan");
      let planAllowed: boolean | string = true;
      if (pre.plan?.teamId) {
        const names = await loadNames([pre.m.athleteId], []);
        const teams = names.athlete(pre.m.athleteId)?.teamIds ?? [];
        if (!teams.includes(pre.plan.teamId)) planAllowed = `${pre.plan.name} is for another team`;
      }
      // E.38: an upgrade is priced as renewal would price it (the branch's regional price).
      const upgrade =
        pre.plan &&
        (await refundCancelPolicyAt(userActor(a), pre.m.scopeId)).upgradeEffective === "immediate"
          ? await (async () => {
              const settings = await read(a, (em) => loadSettings(em));
              const issuer = await resolveIssuer(userActor(a), pre.m!.scopeId, settings.currency);
              const price = regionalPlanPrice(pre.plan!, issuer.regionId, issuer.currency);
              return { settings, issuer, priceMinor: price.priceMinor };
            })()
          : null;
      await writeOp(
        userActor(a),
        { op: "adminUpdateMembership", key: req.idempotencyKey, request: req },
        async (tx) => {
          const m = await tx.em.findOne(MembershipRow, { id: req.id as never });
          if (!m) throw coded.notFound("commerce_membership_not_found", "membership not found");
          const plans = await tx.em.find(PlanRow, {});
          const before = {
            status: m.status,
            cancelAtPeriodEnd: m.cancelAtPeriodEnd,
            nextBillOn: m.nextBillOn ?? null,
            pendingPlanId: m.pendingPlanId ?? null,
          };
          let r;
          try {
            r = applyDeskMembershipChange(
              {
                status: m.status,
                currentPeriodEnd: m.currentPeriodEnd,
                nextBillOn: m.nextBillOn ?? null,
                cancelAtPeriodEnd: m.cancelAtPeriodEnd,
                pausedAt: m.pausedAt ? m.pausedAt.toISOString() : null,
              },
              change,
              {
                today: tx.today,
                now: tx.now.toISOString(),
                currentPlanId: planOf(m, plans).id || null,
                planAllowed,
              },
            );
          } catch (e) {
            changeError(e);
          }
          m.status = r.state.status;
          m.nextBillOn = r.state.nextBillOn;
          m.cancelAtPeriodEnd = r.state.cancelAtPeriodEnd;
          m.pausedAt = r.state.pausedAt ? new Date(r.state.pausedAt) : null;
          if (r.pendingPlanId !== undefined) m.pendingPlanId = r.pendingPlanId as never;
          const fromPlan = { planId: m.planId ?? null, priceMinor: m.priceMinor };
          const target = r.pendingPlanId ? plans.find((p) => p.id === r.pendingPlanId) : undefined;
          const upgraded =
            target && upgrade
              ? await upgradeNow(
                  tx,
                  m,
                  target,
                  upgrade.priceMinor,
                  upgrade.issuer,
                  upgrade.settings,
                )
              : null;
          m.updatedAt = tx.now;
          const next = upgraded ? undefined : target;
          await tx.audit({
            action: r.action,
            scopePath: m.scopePath,
            target: {
              type: "membership",
              id: m.id,
              label: m.planName,
              athleteId: m.athleteId,
              parent: { type: "athlete", id: m.athleteId },
            },
            changes: [
              { field: "status", before: before.status, after: m.status, class: "public" },
              {
                field: "cancelAtPeriodEnd",
                before: before.cancelAtPeriodEnd,
                after: m.cancelAtPeriodEnd,
                class: "public",
              },
              {
                field: "nextBillOn",
                before: before.nextBillOn,
                after: m.nextBillOn ?? null,
                class: "public",
              },
              {
                field: "pendingPlanId",
                before: before.pendingPlanId,
                after: m.pendingPlanId ?? null,
                class: "internal",
              },
              ...(upgraded
                ? [
                    {
                      field: "planId",
                      before: fromPlan.planId,
                      after: m.planId ?? null,
                      class: "public" as const,
                    },
                    {
                      field: "priceMinor",
                      before: fromPlan.priceMinor,
                      after: m.priceMinor,
                      class: "public" as const,
                    },
                  ]
                : []),
            ],
            reason:
              r.reason ??
              (upgraded
                ? `Upgrade applied now: ${m.planName} (${upgraded.chargedMinor} charged for the rest of the cycle, ${upgraded.extraUnits} extra sessions)`
                : next
                  ? `From the next period: ${next.name}`
                  : null),
          });
          return membershipWire(m);
        },
      );
      const b = await boardRows(a, [req.id]);
      const row = b.out[0];
      if (!row) throw coded.notFound("commerce_membership_not_found", "membership not found");
      return row;
    }),
);

interface PayerActionRequest extends Idem {
  id: string;
  action: PayerMembershipAction;
}

/**
 * `PUT /commerce/memberships/:id/action` — the payer pauses / resumes / cancels at period end /
 * reactivates their child's membership (family app). A guardian who isn't the payer is refused.
 */
export const payerUpdateMembership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/memberships/:id/action",
  },
  async (req: PayerActionRequest): Promise<MembershipContractWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      fromPublicId("membership", req.id);
      if (!["pause", "resume", "cancel_at_period_end", "reactivate"].includes(req.action))
        throw coded.invalidArgument(
          "commerce_action_is_pause_resume_cancel_at_period",
          "action is pause, resume, cancel_at_period_end or reactivate",
        );
      const found = await read(a, (em) =>
        em.findOne(MembershipRow, { id: req.id as never }, { filters: { scope: false } }),
      );
      if (!found) throw coded.notFound("commerce_membership_not_found", "membership not found");
      if (found.payerUserId !== a.userID) {
        const kids = await myChildIds();
        if (kids.includes(found.athleteId))
          throw coded.permissionDenied(
            "commerce_only_payer_can_change_this_membership",
            "Only the payer can change this membership",
          );
        throw coded.notFound("commerce_membership_not_found", "membership not found");
      }
      return writeOp(
        userActor(a),
        { op: "payerUpdateMembership", key: req.idempotencyKey, request: req },
        async (tx) => {
          const m = await tx.em.findOne(MembershipRow, {
            id: req.id as never,
            payerUserId: a.userID as never,
          });
          if (!m) throw coded.notFound("commerce_membership_not_found", "membership not found");
          const before = { status: m.status, cancelAtPeriodEnd: m.cancelAtPeriodEnd };
          let next;
          const cancel = await refundCancelPolicyAt(tx.actor, m.scopeId);
          if (req.action === "cancel_at_period_end" && cancel.cancelEffective === "periodEnd") {
            const late = cancelNoticeBlocker(cancel.cancelNoticeDays, m.currentPeriodEnd, tx.today);
            if (late) throw coded.failedPrecondition("commerce_api_billing_not_allowed_now", late);
          }
          try {
            next = applyPayerMembershipAction(
              {
                status: m.status,
                currentPeriodEnd: m.currentPeriodEnd,
                nextBillOn: m.nextBillOn ?? null,
                cancelAtPeriodEnd: m.cancelAtPeriodEnd,
                pausedAt: m.pausedAt ? m.pausedAt.toISOString() : null,
              },
              req.action,
              tx.now.toISOString(),
            );
          } catch (e) {
            changeError(e);
          }
          // "Cancel now" setting: the family's cancel ends the membership at once, no more billing.
          if (req.action === "cancel_at_period_end" && cancel.cancelEffective === "immediate") {
            next = { ...next, status: "cancelled", cancelAtPeriodEnd: false, nextBillOn: null };
            m.pendingPlanId = null; // as the desk's "cancel now": no plan change after the end
          }
          m.status = next.status;
          m.nextBillOn = next.nextBillOn;
          m.cancelAtPeriodEnd = next.cancelAtPeriodEnd;
          m.pausedAt = next.pausedAt ? new Date(next.pausedAt) : null;
          m.updatedAt = tx.now;
          await tx.audit({
            action:
              req.action === "pause"
                ? "membership.paused"
                : req.action === "resume"
                  ? "membership.resumed"
                  : req.action === "cancel_at_period_end"
                    ? "membership.cancelled"
                    : "membership.reactivated",
            scopePath: m.scopePath,
            target: { type: "membership", id: m.id, label: m.planName, athleteId: m.athleteId },
            changes: [
              { field: "status", before: before.status, after: m.status, class: "public" },
              {
                field: "cancelAtPeriodEnd",
                before: before.cancelAtPeriodEnd,
                after: m.cancelAtPeriodEnd,
                class: "public",
              },
            ],
          });
          return withPlanId(m, await tx.em.find(PlanRow, {}));
        },
      );
    }),
);

// --- the family home (commerce half) -------------------------------------------------------------

/**
 * `GET /commerce/family` — memberships (with their plan) of the caller's children and the
 * memberships they pay, their open invoices and saved cards. `GET /people/family` is the other
 * half; the client composes `family()` from both.
 */
export const familyBilling = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/family" },
  async (): Promise<FamilyBillingWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      const kids = await myChildIds();
      // Review L2: the VAT-included setting once, before the read.
      const vat = await vatIncludedSetting(a.tenantID);
      return read(a, async (em) => {
        const noScope = { filters: { scope: false } } as const;
        const mine = { payerUserId: a.userID as never };
        const byKids = kids.length ? [{ athleteId: { $in: kids as never[] } }] : [];
        const memberships = await em.find(
          MembershipRow,
          { $or: [mine, ...byKids], status: { $ne: "cancelled" } },
          { ...noScope, orderBy: { createdAt: "asc" } },
        );
        const plans = await em.find(PlanRow, {});
        const invoices = await em.find(
          InvoiceRow,
          { $or: [mine, ...byKids], status: { $in: [...PAYABLE] } },
          { ...noScope, orderBy: { dueOn: "asc" }, limit: 100 },
        );
        const methods = await em.find(
          PaymentMethodRow,
          { userId: a.userID as never, removedAt: null },
          { orderBy: { addedAt: "asc" } },
        );
        return {
          memberships: memberships.map((m) => ({
            ...withPlanId(m, plans),
            plan: planOf(m, plans),
            youPay: m.payerUserId === a.userID,
          })),
          openInvoices: await Promise.all(invoices.map((i) => invoiceWire(em, i, vat))),
          paymentMethods: methods.map(methodWire),
        };
      });
    }),
);

/** `GET /commerce/family/invoices` — every invoice of the caller's children and those they pay. */
export const familyInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/family/invoices",
    tags: ["read-only-exempt"],
  },
  async (req: { status?: Query<"status"> }): Promise<{ invoices: InvoiceWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      const kids = await myChildIds();
      const vat = await vatIncludedSetting(a.tenantID);
      return read(a, async (em) => {
        const byKids = kids.length ? [{ athleteId: { $in: kids as never[] } }] : [];
        const where: Record<string, unknown> = {
          $or: [{ payerUserId: a.userID }, ...byKids],
        };
        if (req.status) where.status = req.status;
        const rows = await em.find(InvoiceRow, where, {
          filters: { scope: false },
          orderBy: { issuedOn: "desc" },
          limit: 200,
        });
        return { invoices: await Promise.all(rows.map((i) => invoiceWire(em, i, vat))) };
      });
    }),
);

/** `GET /commerce/family/invoices/:id` — one invoice of a child (payer or guardian); else not_found. */
export const familyInvoice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/family/invoices/:id",
    tags: ["read-only-exempt"],
  },
  async ({ id }: { id: string }): Promise<InvoiceWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      fromPublicId("invoice", id);
      const inv = await read(a, (em) =>
        em.findOne(InvoiceRow, { id: id as never }, { filters: { scope: false } }),
      );
      if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      if (inv.payerUserId !== a.userID) {
        const kids = await myChildIds();
        if (!inv.athleteId || !kids.includes(inv.athleteId))
          throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      }
      return read(a, (em) => invoiceWire(em, inv));
    }),
);

/**
 * `GET /commerce/invoices/:id/pdf?lang=en|ar` — the invoice as a PDF (brand-kit layout; Arabic is
 * RTL). Readable by its payer, a guardian of its athlete, and finance staff of its scope; anyone
 * else gets not_found. Built in memory per request, never stored.
 */
export const invoicePdf = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/invoices/:id/pdf" },
  async (req: { id: string; lang?: Query<"lang"> }): Promise<InvoiceFileWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      fromPublicId("invoice", req.id);
      if (req.lang && req.lang !== "en" && req.lang !== "ar")
        throw coded.invalidArgument("commerce_lang_is_en_or_ar", "lang is en or ar");
      const lang: InvoiceLang = req.lang === "ar" ? "ar" : "en";
      const got = await read(a, async (em) => {
        const inv = await em.findOne(
          InvoiceRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        return inv && { inv, wire: await invoiceWire(em, inv) };
      });
      if (!got) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      const { inv, wire } = got;
      if (inv.payerUserId !== a.userID && !holds(a, "finance.manage", inv.scopePath)) {
        const kids = await myChildIds();
        if (!inv.athleteId || !kids.includes(inv.athleteId))
          throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      }
      return invoiceFile(userActor(a), inv, wire, lang);
    }),
);

/**
 * `GET /commerce/credit-notes/:id/pdf` — a credit note as a document (en / ar): "Tax Credit Note"
 * when VAT applies, the original invoice's number and date, the reason, negative amounts. Readable
 * by the payer, a guardian of the athlete and finance staff of the scope; anyone else not_found.
 */
export const creditNotePdf = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/credit-notes/:id/pdf",
  },
  async (req: { id: string; lang?: Query<"lang"> }): Promise<InvoiceFileWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      fromPublicId("creditNote", req.id);
      if (req.lang && req.lang !== "en" && req.lang !== "ar")
        throw coded.invalidArgument("commerce_lang_is_en_or_ar", "lang is en or ar");
      const lang: InvoiceLang = req.lang === "ar" ? "ar" : "en";
      const got = await read(a, async (em) => {
        const cn = await em.findOne(CreditNoteRow, { id: req.id as never });
        const inv = cn
          ? await em.findOne(
              InvoiceRow,
              { id: cn.invoiceId as never },
              { filters: { scope: false } },
            )
          : null;
        return cn && inv && { cn, inv, wire: await invoiceWire(em, inv) };
      });
      if (!got) throw coded.notFound("commerce_credit_note_not_found", "credit note not found");
      const { cn, inv, wire } = got;
      if (inv.payerUserId !== a.userID && !holds(a, "finance.manage", inv.scopePath)) {
        const kids = await myChildIds();
        if (!inv.athleteId || !kids.includes(inv.athleteId))
          throw coded.notFound("commerce_credit_note_not_found", "credit note not found");
      }
      return invoiceFile(userActor(a), inv, wire, lang, cn);
    }),
);

/**
 * Internal (expose: false): the invoice PDF that notifications attaches to the
 * `payments.invoice_issued` e-mail. The caller is the tenant's system identity (no person), so
 * there is no per-person check; the tenant comes from AuthData and RLS bounds the row.
 */
export const invoicePdfAttachment = api(
  { expose: false, method: "POST", path: "/commerce/internal/invoices/pdf" },
  async (req: { invoiceId: string; lang: InvoiceLang }): Promise<InvoiceFileWire> =>
    guard(async () => {
      const a = me();
      fromPublicId("invoice", req.invoiceId);
      const got = await read(a, async (em) => {
        const inv = await em.findOne(
          InvoiceRow,
          { id: req.invoiceId as never },
          { filters: { scope: false } },
        );
        return inv && { inv, wire: await invoiceWire(em, inv) };
      });
      if (!got) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      const lang: InvoiceLang = req.lang === "ar" ? "ar" : "en";
      return invoiceFile(systemActor(a.tenantID, "notifications"), got.inv, got.wire, lang);
    }),
);

/**
 * Fill the snapshot of an invoice issued before it existed, once, from the entity as it is now. The
 * database allows setting it only from NULL; a concurrent render that loses the race reads the
 * winner's value.
 */
async function freezeSnapshot(actor: Actor, inv: Invoice): Promise<InvoiceSnapshot> {
  const [issuer, names, branches] = await Promise.all([
    resolveIssuer(actor, inv.scopeId, inv.currency),
    loadNames([], [inv.payerUserId]),
    scopeNames().catch(() => null),
  ]);
  const snap = buildSnapshot(
    issuer,
    names.payer(inv.payerUserId).name,
    branches?.get(inv.scopeId) ?? null,
  );
  const orm = await getOrm();
  const stored = await withTenant(orm, { tenantID: actor.tenantID }, async (em) => {
    const rows = await em.execute<{ snapshot: InvoiceSnapshot }[]>(
      `UPDATE invoices SET snapshot = ?::jsonb
        WHERE id = ? AND snapshot IS NULL RETURNING snapshot`,
      [JSON.stringify(snap), fromPublicId("invoice", inv.id)],
    );
    if (rows[0]) return rows[0].snapshot;
    const cur = await em.execute<{ snapshot: InvoiceSnapshot | null }[]>(
      `SELECT snapshot FROM invoices WHERE id = ?`,
      [fromPublicId("invoice", inv.id)],
    );
    return cur[0]?.snapshot ?? snap;
  });
  return stored;
}

/** One invoice row rendered to its PDF file (issuer entity, names, lines) in `lang`. */
async function invoiceFile(
  actor: Actor,
  inv: Invoice,
  wire: InvoiceWire,
  lang: InvoiceLang,
  /** A credit note of this invoice: the document is the credit note (money audit D-L1). */
  credit?: CreditNoteE | null,
): Promise<InvoiceFileWire> {
  // The supplier and payer as issued (money audit D-B2). An invoice from before the snapshot is
  // filled once from the entity as it is now, then frozen too.
  const frozen = inv.snapshot ?? (await freezeSnapshot(actor, inv));
  const [names, text, branding] = await Promise.all([
    loadNames([inv.athleteId], [inv.payerUserId]),
    // Read at the issuing branch; the registry being unreachable must not stop the PDF.
    pdfTextAt(actor, inv.scopeId, lang).catch(() => ({
      footer: null,
      refundPolicy: null,
      showTaxNumber: true,
    })),
    // V.19 letterhead; an unreachable branding read keeps the Academorix letterhead.
    tenancy
      .brandingFor({ tenantId: actor.tenantID })
      .then((r) => r.branding)
      .catch(() => null),
  ]);
  const data: InvoicePdfData = {
    number: inv.number,
    status: inv.status,
    issuedOn: inv.issuedOn,
    dueOn: inv.dueOn,
    currency: inv.currency,
    lines: wire.lines.map((l, i) => ({
      description: l.description,
      quantity: l.quantity,
      unitMinor: l.unit.amountMinor,
      totalMinor: l.total.amountMinor,
      // As stored at issue: discount, net before VAT and VAT per line (money audit D-L3).
      discountMinor: inv.lines[i]?.discountMinor,
      netMinor: inv.lines[i]?.netMinor,
      taxMinor: inv.lines[i]?.taxMinor,
    })),
    subtotalMinor: inv.subtotalMinor,
    discountMinor: inv.discountMinor,
    taxMinor: inv.taxMinor,
    totalMinor: inv.totalMinor,
    amountDueMinor: wire.amountDue.amountMinor,
    rateBps: inv.rateBps,
    notes: inv.notes ?? null,
    payerName: frozen.payer.name || names.payer(inv.payerUserId).name,
    // A business buyer (a school, ACA-783) as issued; null on every family invoice.
    payerAddress: frozen.payer.address,
    payerTaxNumber: frozen.payer.taxNumber,
    athleteName: inv.athleteId ? names.athleteName(inv.athleteId) : null,
    issuer: frozen.supplier && {
      legalName: frozen.supplier.legalName,
      address: frozen.supplier.address,
      vatNumber: text.showTaxNumber ? frozen.supplier.vatNumber : null,
      crNumber: frozen.supplier.crNumber,
    },
    zatcaQr: zatcaQrOf(inv.zatca),
    footerText: text.footer,
    refundPolicy: text.refundPolicy,
    academy: letterheadOf(branding),
  };
  if (credit) {
    // The credit note on the original's frozen supplier and payer: its own number and date, the
    // original's number and date, the reason, and the credited net / VAT / total (printed negative).
    data.number = credit.number;
    data.issuedOn = credit.issuedOn;
    data.status = "issued";
    data.lines = [
      {
        description: `${credit.reason} · ${inv.number}`,
        quantity: 1,
        unitMinor: credit.netMinor,
        discountMinor: 0,
        netMinor: credit.netMinor,
        taxMinor: credit.taxMinor,
        totalMinor: credit.totalMinor,
      },
    ];
    data.subtotalMinor = credit.netMinor;
    data.discountMinor = 0;
    data.taxMinor = credit.taxMinor;
    data.totalMinor = credit.totalMinor;
    data.amountDueMinor = credit.totalMinor;
    data.notes = null;
    // A KSA credit note is its own ZATCA document (381): its QR, never the original invoice's.
    data.zatcaQr = zatcaQrOf(credit.zatca);
    data.creditNote = {
      originalNumber: inv.number,
      originalDate: String(inv.issuedOn),
      reason: credit.reason,
    };
  }
  if (data.academy) data.academy.logo = await letterheadLogo(branding);
  const bytes = await renderInvoicePdf(data, lang);
  return {
    filename: `${credit?.number ?? inv.number}-${lang}.pdf`,
    contentType: "application/pdf",
    content: Buffer.from(bytes).toString("base64"),
  };
}

// --- Finance › Invoices --------------------------------------------------------------------------

async function adminRows(
  em: EntityManager,
  rows: readonly Invoice[],
  vat: VatIncludedSetting,
): Promise<{
  wires: InvoiceWire[];
  labels: Map<string, string>;
  schools: Map<string, string>;
}> {
  return {
    wires: await Promise.all(rows.map((i) => invoiceWire(em, i, vat))),
    labels: await payerLabels(em),
    schools: await schoolBuyerNames(
      em,
      rows.map((r) => r.id),
    ),
  };
}

async function enrich(
  a: Caller,
  rows: readonly Invoice[],
  wires: readonly InvoiceWire[],
  labels: Map<string, string>,
  schools: Map<string, string>,
): Promise<AdminInvoiceRowWire[]> {
  const paused = billingPausedFor(a);
  const names = await loadNames(
    rows.map((i) => i.athleteId),
    rows.map((i) => i.payerUserId),
    labels,
  );
  return rows.map((inv, k) => ({
    ...wires[k]!,
    athleteName: inv.athleteId ? names.athleteName(inv.athleteId) : "",
    // A school invoice (ACA-783) is billed through the walk-in payer: the list names the school.
    payerName: schools.get(inv.id) ?? names.payer(inv.payerUserId).name,
    teamName: names.athlete(inv.athleteId)?.teamName ?? null,
    notes: inv.notes ?? null,
    voidReason: inv.voidReason ?? null,
    remindedAt: inv.remindedAt ? inv.remindedAt.toISOString() : null,
    // `labels` holds the academy's walk-in payer and only that (payerLabels).
    walkIn: labels.has(inv.payerUserId),
    // The server's answers (CN-21, ACA-673): never worked out from a role on the client.
    canDecide: canDecideInvoice(a, inv.scopePath),
    billingPaused: paused,
  }));
}

/** Rows of the console's invoice list for these invoice ids (inside the caller's scope). */
async function adminInvoiceRows(a: Caller, ids: readonly string[]): Promise<AdminInvoiceRowWire[]> {
  const vat = await vatIncludedSetting(a.tenantID);
  const got = await readScoped(a, async (em) => {
    const rows = await em.find(InvoiceRow, { id: { $in: [...ids] as never[] } });
    return { rows, ...(await adminRows(em, rows, vat)) };
  });
  return enrich(a, got.rows, got.wires, got.labels, got.schools);
}

/**
 * `GET /commerce/admin/invoices` — Finance › Invoices, with athlete / payer / team names.
 * `finance.manage`; the desk (`payments.record_desk`) may list one payer's invoices to take a
 * walk-in payment (spec 054 B4), never the academy's walk-in payer's (other customers' sales).
 * Every row is checked at its OWN scope: `finance.manage` there, or the desk there for a payer that
 * is not the walk-in payer. A grant elsewhere never opens a row (finance at one branch plus a coach
 * or desk grant at another lists nothing of the other branch's beyond what that grant allows).
 * Each row carries `walkIn`, `canDecide` and `billingPaused` (CN-21).
 */
export const adminInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/invoices",
    tags: ["read-only-exempt"],
  },
  async (req: {
    status?: Query<"status">;
    payerUserId?: Query<"payerUserId">;
  }): Promise<{ invoices: AdminInvoiceRowWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      const desk = Boolean(req.payerUserId) && holds(a, "payments.record_desk");
      if (!holds(a, "finance.manage") && !desk) staff(a, "finance.manage");
      // Review L2: the VAT-included setting once, before the read (not per invoice).
      const vat = await vatIncludedSetting(a.tenantID);
      const got = await readScoped(a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.status) where.status = req.status;
        if (req.payerUserId) where.payerUserId = req.payerUserId;
        const found = await em.find(InvoiceRow, where, {
          orderBy: { issuedOn: "desc", number: "desc" },
          limit: 200,
        });
        // Each row at its own scope (CN-21, ACA-673): `finance.manage` there sees it (walk-in
        // sales flagged). Otherwise the desk sees it only under a scope where it may take a
        // payment, and never the academy's walk-in payer's: every walk-in sale shares that one
        // synthetic payer, so "its" invoices are other customers' sales. A walk-in sale is settled
        // at the desk when it is made, and the desk reads one by its own id (`adminInvoice`).
        const walkIn = await walkInPayerOf(em);
        const rows = found.filter(
          (r) =>
            holds(a, "finance.manage", r.scopePath) ||
            (desk && r.payerUserId !== walkIn && holds(a, "payments.record_desk", r.scopePath)),
        );
        return { rows, ...(await adminRows(em, rows, vat)) };
      });
      return { invoices: await enrich(a, got.rows, got.wires, got.labels, got.schools) };
    }),
);

/**
 * `GET /commerce/admin/invoices/:id` — ONE invoice as the console's invoice list shows it (the
 * per-invoice route the full records screens read instead of filtering a 200-row list; backlog
 * CN-21b). The same gate as the list: `finance.manage`, or the desk (`payments.record_desk`) for an
 * invoice under a scope where it may take a payment. An invoice outside the caller's granted
 * scopes, or an id that is not one, answers `not_found` (never a hint that it exists).
 */
export const adminInvoice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/invoices/:id",
    tags: ["read-only-exempt"],
  },
  async ({ id }: { id: string }): Promise<AdminInvoiceRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!holds(a, "finance.manage") && !holds(a, "payments.record_desk"))
        staff(a, "finance.manage");
      if (!tryFromPublicId("invoice", id))
        throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      // The invoice's own scope decides, for finance as for the desk (finance at one branch plus
      // another grant at a second never opens the second branch's invoice); the read itself is
      // limited to the caller's granted scopes.
      const inv = await readScoped(a, (em) => em.findOne(InvoiceRow, { id: id as never }));
      if (
        !inv ||
        !(
          holds(a, "finance.manage", inv.scopePath) ||
          holds(a, "payments.record_desk", inv.scopePath)
        )
      )
        throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      const [row] = await adminInvoiceRows(a, [id]);
      if (!row) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      return row;
    }),
);

interface IssueInvoiceRequest extends Idem {
  athleteId: string;
  /** Who pays; default: the athlete's membership payer, else the payer named at registration. */
  payerUserId?: string | null;
  description: string;
  /** Before VAT (the branch's regime adds it), minor units. */
  amountMinor: number;
  dueOn: string;
  notes?: string | null;
}

/**
 * `POST /commerce/admin/invoices` — a one-off invoice (finance.manage). Posts to the ledger.
 * Tagged `read-only-exempt` so the guard lets the call in; `assertMayRaiseInvoice` refuses what the
 * guard refused before unless the academy turned on `commerce.invoices.raiseWhilePaused` (ACA-1100).
 */
export const issueOneOffInvoice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: IssueInvoiceRequest): Promise<AdminInvoiceRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      await assertMayRaiseInvoice(a);
      fromPublicId("athlete", req.athleteId);
      if (req.payerUserId) fromPublicId("user", req.payerUserId);
      const description = req.description?.trim() ?? "";
      if (!description || description.length > 200)
        throw coded.invalidArgument(
          "commerce_describe_charge_at_most_200_characters",
          "Describe the charge (at most 200 characters)",
        );
      if (!Number.isSafeInteger(req.amountMinor) || req.amountMinor <= 0)
        throw coded.invalidArgument(
          "commerce_amount_must_be_positive_whole_number",
          "Amount must be a positive whole number of minor units",
        );
      if (!ISO_DATE.test(req.dueOn) || req.dueOn < today())
        throw coded.invalidArgument(
          "commerce_due_date_must_be_today_or_later",
          "Due date must be today or later (YYYY-MM-DD)",
        );
      if ((req.notes ?? "").length > 1000)
        throw coded.invalidArgument("commerce_notes_are_too_long", "Notes are too long");
      const names = await loadNames([req.athleteId], []);
      const athlete = names.athlete(req.athleteId);
      const membership = await read(a, (em) =>
        em.findOne(
          MembershipRow,
          { athleteId: req.athleteId as never, status: { $ne: "cancelled" } },
          { filters: { scope: false }, orderBy: { createdAt: "desc" } },
        ),
      );
      const scopeId = membership?.scopeId ?? athlete?.scopeId;
      if (!scopeId) throw coded.notFound("commerce_athlete_not_found", "athlete not found");
      const payerUserId =
        req.payerUserId ?? membership?.payerUserId ?? athlete?.payerUserId ?? null;
      if (!payerUserId)
        throw coded.invalidArgument(
          "commerce_choose_who_pays_this_invoice",
          "Choose who pays this invoice",
        );
      const settings = await read(a, (em) => loadSettings(em));
      const issuer = await resolveIssuer(userActor(a), scopeId, settings.currency);
      staff(a, "finance.manage", issuer.scopePath);
      const inv = await writeOp(
        userActor(a),
        { op: "issueOneOffInvoice", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = await issueInvoice(tx, {
            issuer,
            scopeId: issuer.scopeId,
            payerUserId,
            athleteId: req.athleteId,
            membershipId: null,
            orderId: null,
            settings: await loadSettings(tx.em),
            dueOn: req.dueOn,
            notes: req.notes?.trim() || null,
            lines: [{ description, quantity: 1, unitMinor: req.amountMinor, discountMinor: 0 }],
          });
          return { id: row.id };
        },
      );
      const [row] = await adminInvoiceRows(a, [inv.id]);
      if (!row) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      return row;
    }),
);

interface VoidRequest extends Idem {
  invoiceIds: string[];
  reason: string;
}

/**
 * `POST /commerce/admin/invoices/void` — void unpaid invoices (finance.manage). Each stays on the
 * ledger with a reversing posting; an invoice with payments must be refunded instead, and an
 * order's invoice is voided by cancelling the order.
 */
export const voidInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/void",
    tags: ["financial"],
  },
  async (req: VoidRequest): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const ids = [...new Set(req.invoiceIds)];
      if (!ids.length || req.invoiceIds.length > MAX_BULK)
        throw coded.invalidArgument("commerce_choose_1", `Choose 1–${MAX_BULK} invoices`);
      for (const id of ids) fromPublicId("invoice", id);
      const reason = req.reason?.trim() ?? "";
      if (!reason) throw coded.invalidArgument("commerce_give_reason", "Give a reason");
      return writeOp(
        userActor(a),
        { op: "voidInvoices", key: req.idempotencyKey, request: req },
        async (tx) => {
          const out: BulkResultWire = { ok: [], failed: [] };
          for (const id of ids) {
            const inv = await tx.em.findOne(InvoiceRow, { id: id as never });
            if (!inv || !holds(a, "finance.manage", inv.scopePath)) {
              out.failed.push({ id, message: "Invoice not found" });
              continue;
            }
            const paid = (await invoicePayments(tx.em, inv.id)).total;
            const blocker =
              invoiceVoidBlocker(inv.status, paid) ??
              (inv.orderId ? "This invoice belongs to an order — cancel the order instead" : null);
            if (blocker) {
              out.failed.push({ id, message: blocker });
              continue;
            }
            await voidInvoice(tx, inv, reason);
            out.ok.push(id);
          }
          return out;
        },
      );
    }),
);

/**
 * `POST /commerce/admin/invoices/:id/credit-balance` — credit the unpaid balance of a part-paid
 * invoice (finance.manage at its scope, reason required): a credit note for the balance, no money
 * moves, dunning stops. An invoice with nothing paid is voided instead.
 */
export const creditInvoiceBalanceEndpoint = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/:id/credit-balance",
    tags: ["financial"],
  },
  async (
    req: Idem & { id: string; reason: string },
  ): Promise<{ creditNoteId: string | null; balance: Money; status: string }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      fromPublicId("invoice", req.id);
      const reason = req.reason?.trim() ?? "";
      if (reason.length < 5 || reason.length > 300)
        throw coded.invalidArgument(
          "commerce_say_why_balance_is_credited_5_300",
          "Say why the balance is credited (5–300 characters)",
        );
      return writeOp(
        userActor(a),
        { op: "creditInvoiceBalance", key: req.idempotencyKey, request: { id: req.id, reason } },
        async (tx) => {
          const inv = await tx.em.findOne(InvoiceRow, { id: req.id as never });
          if (!inv || !holds(a, "finance.manage", inv.scopePath))
            throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          const r = await creditInvoiceBalance(tx, inv, reason);
          return {
            creditNoteId: r.creditNoteId,
            balance: money(r.balanceMinor, inv.currency),
            status: inv.status,
          };
        },
      );
    }),
);

/**
 * `POST /commerce/admin/invoices/remind` — send the payer a reminder for open invoices
 * (finance.manage). Emits `invoice-changed` (kind `reminder`) for notifications; one reminder
 * per invoice per day (a second the same day succeeds without sending again).
 */
export const remindInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/remind",
  },
  async (req: Idem & { invoiceIds: string[] }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const ids = [...new Set(req.invoiceIds)];
      if (!ids.length || ids.length > MAX_BULK)
        throw coded.invalidArgument("commerce_choose_1", `Choose 1–${MAX_BULK} invoices`);
      for (const id of ids) fromPublicId("invoice", id);
      return writeOp(
        userActor(a),
        { op: "remindInvoices", key: req.idempotencyKey, request: req },
        async (tx) => {
          const out: BulkResultWire = { ok: [], failed: [] };
          const walkIn = await walkInPayerOf(tx.em);
          for (const id of ids) {
            const inv = await tx.em.findOne(InvoiceRow, { id: id as never });
            if (!inv || !holds(a, "finance.manage", inv.scopePath)) {
              out.failed.push({ id, message: "Invoice not found" });
              continue;
            }
            if (!PAYABLE.has(inv.status)) {
              out.failed.push({ id, message: "Only an open invoice can be reminded" });
              continue;
            }
            if (inv.payerUserId === walkIn) {
              out.failed.push({ id, message: "A walk-in customer has no account to remind" });
              continue;
            }
            if (inv.remindedAt?.toISOString().slice(0, 10) === tx.today) {
              out.ok.push(id);
              continue;
            }
            const due = inv.totalMinor - (await invoicePayments(tx.em, inv.id)).settled;
            inv.remindedAt = tx.now;
            inv.updatedAt = tx.now;
            await tx.emit({
              topic: "invoice-changed",
              message: await invoiceEvent(
                tx,
                inv,
                "reminder",
                due,
                0,
                `invoice-reminder:${inv.id}:${tx.today}`,
              ),
            });
            await tx.audit({
              action: "invoice.reminder_sent",
              scopePath: inv.scopePath,
              target: {
                type: "invoice",
                id: inv.id,
                label: inv.number,
                athleteId: inv.athleteId ?? null,
              },
              changes: [{ field: "amountDue", after: due, class: "public" }],
              dedupeKey: `invoice.reminder_sent:${inv.id}:${tx.today}`,
            });
            out.ok.push(id);
          }
          return out;
        },
      );
    }),
);

interface RecordPaymentRequest extends Idem {
  id: string;
  method: ManualPaymentMethod;
  /** Minor units; at most the amount due (a part payment leaves it partially paid). */
  amountMinor: number;
  /** Bank reference / receipt number — kept on the ledger memo and the audit trail. */
  reference: string;
}

/**
 * `POST /commerce/admin/invoices/:id/payments` — record a bank transfer or cash payment
 * (finance.manage or payments.record_desk). Posts Dr bank / cash drawer, Cr receivable.
 */
export const recordInvoicePayment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/:id/payments",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: RecordPaymentRequest): Promise<AdminInvoiceRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!holds(a, "finance.manage") && !holds(a, "payments.record_desk"))
        throw coded.permissionDenied(
          "commerce_your_role_cannot_record_payments",
          "Your role can't record payments",
        );
      fromPublicId("invoice", req.id);
      if (!MANUAL_PAYMENT_METHODS.includes(req.method))
        throw coded.invalidArgument(
          "commerce_method_is_transfer_or_cash",
          "method is transfer or cash",
        );
      const reference = req.reference?.trim() ?? "";
      if (!reference || reference.length > 80)
        throw coded.invalidArgument(
          "commerce_give_transfer_reference_or_receipt_number",
          "Give the transfer reference or receipt number",
        );
      await writeOp(
        userActor(a),
        { op: "recordInvoicePayment", key: req.idempotencyKey, request: req },
        async (tx) => {
          const inv = await tx.em.findOne(InvoiceRow, { id: req.id as never });
          if (
            !inv ||
            (!holds(a, "finance.manage", inv.scopePath) &&
              !holds(a, "payments.record_desk", inv.scopePath))
          )
            throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          const off = methodBlocker(
            await refundCancelPolicyAt(tx.actor, inv.scopeId),
            req.method === "cash" ? "cash" : "bankTransfer",
          );
          if (off) throw coded.failedPrecondition("commerce_api_billing_not_allowed_now", off);
          await applyPayment(
            tx,
            inv,
            req.amountMinor,
            { kind: "manual", method: req.method, reference },
            `manual_payment:${tx.key}`,
          );
          return { id: inv.id };
        },
      );
      const [row] = await adminInvoiceRows(a, [req.id]);
      if (!row) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      return row;
    }),
);

// --- saving a card (Stripe SetupIntent) ----------------------------------------------------------

/**
 * `POST /commerce/card-setup` — a SetupIntent for the device's card sheet (Stripe test mode until
 * Connect is approved). The sheet confirms it with Stripe directly; the signed
 * `setup_intent.succeeded` webhook saves the card (brand / last 4 / expiry + `pm_…` only).
 */
export const createCardSetup = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/card-setup",
    tags: ["financial"],
    sensitive: true,
  },
  async (req: Idem): Promise<CardSetupWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return writeOp(
        userActor(a),
        { op: "createCardSetup", key: req.idempotencyKey, request: req },
        async (tx) => {
          const provider = await paymentProviderFor(tx.tenantID);
          // Direct charges: the card is saved on the account it will be charged on.
          const accountRef = await chargeAccountRef(tx.em);
          const metadata = { tenant_id: tx.tenantID, user_id: a.userID };
          let customerRef = await customerRefOf(tx.em, a.userID, accountRef);
          if (!customerRef) {
            customerRef = (
              await provider.createCustomer({
                accountRef,
                metadata,
                idempotencyKey: `${tx.tenantID}:customer:${a.userID}:${accountRef ?? "platform"}`,
              })
            ).id;
            await tx.em.execute(
              `INSERT INTO stripe_customers (tenant_id, user_id, account_ref, customer_ref, created_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())
               ON CONFLICT (tenant_id, user_id, account_ref) DO NOTHING`,
              [fromPublicId("user", a.userID), accountRef ?? "", customerRef],
            );
          }
          const si = await provider.createSetupIntent({
            accountRef,
            customerRef,
            metadata,
            idempotencyKey: `${tx.tenantID}:${tx.key}`,
          });
          await tx.em.execute(
            `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at) VALUES (?, ?, 'setup_intent', now()) ON CONFLICT DO NOTHING`,
            [si.id, fromPublicId("tenant", tx.tenantID)],
          );
          if (!si.clientSecret) throw APIError.unavailable("card provider returned no secret");
          return {
            provider: provider.name,
            setupIntentRef: si.id,
            clientSecret: si.clientSecret,
            customerRef,
            stripeAccountId: accountRef,
          };
        },
      );
    }),
);

// --- payers (order create flow) ------------------------------------------------------------------

export interface PayerOptionWire {
  userId: string;
  name: string;
  email: string;
  children: { id: string; name: string }[];
  walletBalance: Money;
}

/**
 * `GET /commerce/admin/payers` — who can be billed: every membership payer (with the children
 * they pay for) and anyone already invoiced, with their wallet balance. `orders.manage`.
 * `q` narrows by payer name, email or child name (case-insensitive); `limit` caps the list (≤ 500).
 * `ids` (comma-separated user ids, at most 100) narrows to those payers only, so a screen that already holds a few
 * payer ids asks for exactly them instead of paging the whole list; an id that is not a payer here is left out.
 * shortcut: no cursor and no phone match (commerce holds no phones; the desk finds a payer by
 * phone through `/front-desk/walk-in`) — page with a cursor if an academy outgrows 500 payers.
 */
export const adminPayers = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/payers" },
  async (req: {
    q?: Query<"q">;
    limit?: Query<number, "limit">;
    ids?: Query<string, "ids">;
  }): Promise<{ payers: PayerOptionWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "orders.manage");
      const needle = (req.q ?? "").trim().toLowerCase();
      // After the permission check: a caller without `orders.manage` gets the refusal, never an id error.
      const only = req.ids
        ? new Set(
            req.ids
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean)
              .slice(0, 100),
          )
        : null;
      for (const id of only ?? []) fromPublicId("user", id);
      const limit = Math.min(Math.max(Math.trunc(Number(req.limit ?? 500)) || 500, 1), 500);
      const got = await read(a, async (em) => {
        const s = await loadSettings(em);
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<{ payer: string; athlete: string | null }[]>(
          `SELECT payer_user_id::text AS payer, athlete_id::text AS athlete FROM memberships
            WHERE tenant_id = ?::uuid AND status <> 'cancelled'
           UNION
           SELECT payer_user_id::text AS payer, NULL AS athlete FROM invoices
            WHERE tenant_id = ?::uuid`,
          [tenantUuid, tenantUuid],
        );
        const walkIn = await walkInPayerOf(em);
        const balances = await em.execute<{ account: string; balance: string }[]>(
          `SELECT account, (-SUM(amount_minor))::text AS balance FROM ledger_entries
            WHERE tenant_id = ?::uuid AND account LIKE 'wallet:%' AND currency = ? GROUP BY account`,
          [tenantUuid, s.currency],
        );
        return { rows, walkIn, currency: s.currency, balances };
      });
      const byPayer = new Map<string, Set<string>>();
      for (const r of got.rows) {
        const payer = toPublicId("user", r.payer);
        if (payer === got.walkIn || (only && !only.has(payer))) continue;
        const kids = byPayer.get(payer) ?? new Set<string>();
        if (r.athlete) kids.add(toPublicId("athlete", r.athlete));
        byPayer.set(payer, kids);
      }
      const names = await loadNames(
        [...byPayer.values()].flatMap((k) => [...k]),
        [...byPayer.keys()],
      );
      const bal = new Map(got.balances.map((b) => [b.account.slice(7), Number(b.balance)]));
      return {
        payers: [...byPayer.entries()]
          .map(([userId, kids]) => ({
            ...names.payer(userId),
            children: [...kids].map((id) => ({ id, name: names.athleteName(id) })),
            walletBalance: money(bal.get(userId) ?? 0, got.currency),
          }))
          .filter(
            (p) =>
              !needle ||
              [p.name, p.email, ...p.children.map((k) => k.name)].some((x) =>
                x.toLowerCase().includes(needle),
              ),
          )
          .sort((x, y) => x.name.localeCompare(y.name))
          .slice(0, limit),
      };
    }),
);
