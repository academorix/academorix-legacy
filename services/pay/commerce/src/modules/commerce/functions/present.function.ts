import { coded } from "#lib/errors";
import {
  caseSla,
  disputeDeadline,
  disputeSubmitBlocker,
  nextCaseStatuses,
  nextReturnStatuses,
  RECOMMENDED_EVIDENCE,
  returnBlocker,
  returnWindowEnd,
  roundCash,
  type CaseStatus,
  type DisputeEvidence,
  type DisputeReason,
  type DisputeStatus,
  type ReturnStatus,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { fromPublicId } from "@academorix/db";

import {
  CaseRow,
  InvoiceRow,
  OrderRow,
  RefundRow,
  ReturnRow,
} from "../../../database/entities/entities";
import { issuerView, resolveIssuer } from "../services/issuer.service";
import { userActor } from "../services/op.service";
import { orderView } from "./orders.function";
import { refundView } from "../services/refunds.service";
import { salesPolicyAt } from "../../tax/services/tax-policy.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { holds, read, today, type Caller } from "../services/shared.service";
import { loadNames, type Names } from "../services/names.service";
import { walkInPayerOf, WALK_IN_LABEL } from "../actions/walk-in.action";
import type {
  CaseNoteWire,
  CaseWire,
  DisputeWire,
  Money,
  OrderLineWire,
  OrderViewWire,
  OrderWire,
  PayerRefWire,
  PaymentPlanWire,
  RefundViewWire,
  RefundWire,
  ReturnWire,
} from "./wire.function";
import type { IssuerViewWire } from "../services/issuer.service";

/*
 * Presentation for the contract's read models: the order / refund / return wires plus the
 * names (payer, athletes, staff — from people + identity, `names.ts`) and the related numbers
 * (order, invoice) the console and the family app show. Two steps so no service call runs
 * inside a database transaction: `…Facts(em, …)` inside the read, `present…(…)` after it.
 */

// --- output shapes (field-for-field with @academorix/api's commerce read models) ------------------

export interface OrderRowOutWire {
  id: string;
  number: string;
  status: string;
  kinds: string[];
  summary: string;
  total: Money;
  refunded: Money;
  createdAt: string;
  payer: PayerRefWire;
  athleteNames: string[];
}

export interface AdminOrderRowOutWire extends OrderRowOutWire {
  scopeName: string;
  paidFromWallet: Money;
  paidByCard: Money;
  invoiceNumber: string | null;
  openReturns: number;
  pendingRefunds: number;
}

export interface RefundOutWire extends RefundViewWire {
  orderNumber: string | null;
  invoiceNumber: string | null;
  payer: PayerRefWire;
  requestedByName: string;
  decidedByName: string | null;
}

export interface ReturnOutWire extends ReturnWire {
  orderNumber: string;
  payer: PayerRefWire;
  nextStatuses: string[];
}

export interface OrderLineOutWire extends OrderLineWire {
  athleteName: string | null;
  total: Money;
  returnWindowEndsOn: string | null;
  returnBlocker: string | null;
}

export interface OrderViewOutWire extends Omit<OrderViewWire, "lines" | "can"> {
  lines: OrderLineOutWire[];
  payer: PayerRefWire;
  refunds: RefundOutWire[];
  returns: ReturnOutWire[];
  cases: { id: string; number: string; status: string; subject: string }[];
  issuer: IssuerViewWire | null;
  can: OrderViewWire["can"] & { openCase: boolean };
  /** Cash to collect at the desk: the amount due rounded to the branch's cash step. Only when the viewer can take payment. */
  cashDue?: Money;
}

// --- facts (inside the read) ---------------------------------------------------------------------

export interface Facts {
  orderNumbers: Map<string, string>;
  invoiceNumbers: Map<string, string>;
  labels: Map<string, string>;
}

async function numbers<T extends { id: string; number: string }>(
  em: EntityManager,
  entity: typeof OrderRow | typeof InvoiceRow,
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = (await em.find(
    entity as typeof OrderRow,
    { id: { $in: want as never[] } },
    { filters: { scope: false } },
  )) as unknown as T[];
  return new Map(rows.map((r) => [r.id, r.number]));
}

/** Order / invoice numbers and payer labels for these refunds, returns and orders. */
export async function facts(
  em: EntityManager,
  q: {
    refunds?: readonly RefundWire[];
    returns?: readonly ReturnWire[];
    orders?: readonly OrderWire[];
  },
): Promise<Facts> {
  const walkIn = await walkInPayerOf(em);
  return {
    orderNumbers: await numbers(em, OrderRow, [
      ...(q.refunds ?? []).map((r) => r.orderId),
      ...(q.returns ?? []).map((r) => r.orderId),
    ]),
    invoiceNumbers: await numbers(em, InvoiceRow, [
      ...(q.refunds ?? []).map((r) => r.invoiceId),
      ...(q.orders ?? []).map((o) => o.invoiceId),
    ]),
    labels: new Map(walkIn ? [[walkIn, WALK_IN_LABEL]] : []),
  };
}

/** Console order rows: open returns and pending refunds per order. */
export async function orderCounts(
  em: EntityManager,
  orderIds: readonly string[],
): Promise<Map<string, { openReturns: number; pendingRefunds: number }>> {
  const out = new Map(orderIds.map((id) => [id, { openReturns: 0, pendingRefunds: 0 }]));
  if (!orderIds.length) return out;
  for (const r of await em.find(ReturnRow, {
    orderId: { $in: [...orderIds] as never[] },
    status: { $in: ["requested", "approved", "received"] },
  }))
    out.get(r.orderId)!.openReturns++;
  for (const r of await em.find(RefundRow, {
    orderId: { $in: [...orderIds] as never[] },
    status: "pending_approval",
  }))
    if (r.orderId) out.get(r.orderId)!.pendingRefunds++;
  return out;
}

/** One order's refunds / returns / cases for its detail view (cases: staff see all, a family theirs). */
export async function orderDetailRecords(
  em: EntityManager,
  orderId: string,
  viewer: { userId: string; staff: boolean },
) {
  const [returns, cases] = await Promise.all([
    em.find(ReturnRow, { orderId: orderId as never }, { orderBy: { requestedAt: "asc" } }),
    em.find(CaseRow, { orderId: orderId as never }, { orderBy: { openedAt: "asc" } }),
  ]);
  return {
    returns,
    cases: cases
      .filter((c) => viewer.staff || c.payerUserId === viewer.userId)
      .map((c) => ({ id: c.id, number: c.number, status: c.status, subject: c.subject })),
  };
}

// --- names (after the read) ----------------------------------------------------------------------

export function namesFor(
  q: {
    orders?: readonly OrderWire[];
    refunds?: readonly RefundWire[];
    returns?: readonly ReturnWire[];
  },
  labels: Map<string, string>,
): Promise<Names> {
  const athletes = (q.orders ?? []).flatMap((o) => o.lines.map((l) => l.athleteId));
  const users = [
    ...(q.orders ?? []).map((o) => o.payerUserId),
    ...(q.refunds ?? []).flatMap((r) => [r.payerUserId, r.requestedByUserId, r.decidedByUserId]),
    ...(q.returns ?? []).map((r) => r.payerUserId),
  ];
  return loadNames(athletes, users, labels);
}

// --- present -------------------------------------------------------------------------------------

export function presentOrderRow(o: OrderWire, names: Names): OrderRowOutWire {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    kinds: [...new Set(o.lines.map((l) => l.kind))],
    summary:
      o.lines.length === 1
        ? o.lines[0]!.description
        : `${o.lines[0]?.description ?? "Order"} + ${o.lines.length - 1} more`,
    total: o.total,
    refunded: o.refunded,
    createdAt: o.createdAt,
    payer: names.payer(o.payerUserId),
    athleteNames: [
      ...new Set(o.lines.flatMap((l) => (l.athleteId ? [names.athleteName(l.athleteId)] : []))),
    ],
  };
}

export function presentAdminOrderRow(
  o: OrderWire,
  names: Names,
  f: Facts,
  counts: { openReturns: number; pendingRefunds: number } | undefined,
  scopeNames: ReadonlyMap<string, string>,
): AdminOrderRowOutWire {
  return {
    ...presentOrderRow(o, names),
    scopeName: scopeNames.get(o.scopeId) ?? "",
    paidFromWallet: o.paidFromWallet,
    paidByCard: o.paidByCard,
    invoiceNumber: o.invoiceId ? (f.invoiceNumbers.get(o.invoiceId) ?? null) : null,
    openReturns: counts?.openReturns ?? 0,
    pendingRefunds: counts?.pendingRefunds ?? 0,
  };
}

export function presentRefund(r: RefundViewWire, names: Names, f: Facts): RefundOutWire {
  return {
    ...r,
    orderNumber: r.orderId ? (f.orderNumbers.get(r.orderId) ?? null) : null,
    invoiceNumber: r.invoiceId
      ? (f.invoiceNumbers.get(r.invoiceId) ?? r.creditNote?.invoiceNumber ?? null)
      : (r.creditNote?.invoiceNumber ?? null),
    payer: names.payer(r.payerUserId),
    requestedByName:
      r.requestedByUserId === null ? "Stripe" : names.payer(r.requestedByUserId).name,
    decidedByName: r.decidedByUserId ? names.payer(r.decidedByUserId).name : null,
  };
}

export function presentReturn(r: ReturnWire, names: Names, f: Facts): ReturnOutWire {
  return {
    ...r,
    orderNumber: f.orderNumbers.get(r.orderId) ?? "",
    payer: names.payer(r.payerUserId),
    nextStatuses: [...nextReturnStatuses(r.status as ReturnStatus)],
  };
}

export function presentOrderView(
  v: OrderViewWire,
  names: Names,
  f: Facts,
  extra: {
    refunds: readonly RefundViewWire[];
    returns: readonly ReturnWire[];
    cases: { id: string; number: string; status: string; subject: string }[];
    issuer: IssuerViewWire | null;
    viewerUserId: string;
    today: string;
  },
): OrderViewOutWire {
  const RETURNABLE = ["paid", "fulfilled", "completed", "partially_refunded"];
  const lines = v.lines.map((l): OrderLineOutWire => {
    const alreadyReturning = extra.returns
      .filter((r) => r.lineId === l.id && r.status !== "rejected")
      .reduce((s, r) => s + r.quantity, 0);
    const blocker = returnBlocker({
      kind: l.kind as never,
      returnWindowDays: l.returnWindowDays,
      fulfilledOn: v.fulfilledOn,
      today: extra.today,
      quantity: 1,
      lineQuantity: l.quantity,
      alreadyReturning,
    });
    return {
      ...l,
      athleteName: l.athleteId ? names.athleteName(l.athleteId) : null,
      total: { amountMinor: l.net.amountMinor + l.tax.amountMinor, currency: l.net.currency },
      returnWindowEndsOn:
        l.returnWindowDays !== null && v.fulfilledOn
          ? returnWindowEnd(v.fulfilledOn, l.returnWindowDays)
          : null,
      returnBlocker: RETURNABLE.includes(v.status) ? blocker : "Only paid orders can be returned",
    };
  });
  return {
    ...v,
    lines,
    payer: names.payer(v.payerUserId),
    refunds: extra.refunds.map((r) => presentRefund(r, names, f)),
    returns: extra.returns.map((r) => presentReturn(r, names, f)),
    cases: extra.cases,
    issuer: extra.issuer,
    can: { ...v.can, openCase: v.payerUserId === extra.viewerUserId },
  };
}

/** Everything `presentOrderView` needs, loaded in one read. */
export async function orderViewFacts(
  em: EntityManager,
  v: OrderViewWire,
  refunds: readonly RefundViewWire[],
  viewer: { userId: string; staff: boolean },
) {
  const records = await orderDetailRecords(em, v.id, viewer);
  const returns = records.returns.map((r) => ({
    id: r.id,
    orderId: r.orderId,
    lineId: r.lineId,
    payerUserId: r.payerUserId,
    itemName: r.itemName,
    quantity: r.quantity,
    reason: r.reason,
    resolution: r.resolution,
    exchangeVariant: r.exchangeVariant ?? null,
    note: r.note,
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    windowEndsOn: r.windowEndsOn,
    history: r.history.map((h) => ({ ...h })),
    refundId: r.refundId ?? null,
  }));
  const f = await facts(em, { refunds, returns, orders: [v] });
  f.orderNumbers.set(v.id, v.number);
  return { returns, cases: records.cases, facts: f };
}

// --- whole reads (load → names → present) --------------------------------------------------------

/**
 * One order's detail for whoever asks: staff holding `orders.manage` on its scope see the console
 * view, the payer sees theirs, anyone else gets not_found.
 */
export async function orderDetail(a: Caller, id: string): Promise<OrderViewOutWire> {
  fromPublicId("order", id);
  const got = await read(a, async (em) => {
    const o = await em.findOne(OrderRow, { id: id as never }, { filters: { scope: false } });
    if (!o) throw coded.notFound("commerce_order_not_found", "order not found");
    const isStaff = holds(a, "orders.manage", o.scopePath);
    if (!isStaff && o.payerUserId !== a.userID)
      throw coded.notFound("commerce_order_not_found", "order not found");
    const v = await orderView(
      em,
      o,
      {
        userId: a.userID,
        staff: isStaff,
        canRefund: isStaff && holds(a, "refunds.request", o.scopePath),
        canDesk: isStaff && holds(a, "payments.record_desk", o.scopePath),
        canManage: isStaff,
      },
      today(),
    );
    const s = await loadSettings(em);
    const refundRows = await em.find(
      RefundRow,
      { orderId: o.id as never },
      { orderBy: { requestedAt: "asc" } },
    );
    const canDecide = isStaff && holds(a, "invoices.refund", o.scopePath);
    const refunds = await Promise.all(
      refundRows.map((r) => refundView(em, r, s, a.userID, canDecide)),
    );
    const f = await orderViewFacts(em, v, refunds, { userId: a.userID, staff: isStaff });
    return { v, refunds, ...f, scopeId: o.scopeId, currency: s.currency };
  });
  const due = got.v.can.takePayment ? got.v.invoice?.amountDue : undefined;
  const [names, issuer, step] = await Promise.all([
    namesFor({ orders: [got.v], refunds: got.refunds, returns: got.returns }, got.facts.labels),
    resolveIssuer(userActor(a), got.scopeId, got.currency)
      .then(issuerView)
      .catch(() => null),
    due ? salesPolicyAt(userActor(a), got.scopeId).then((p) => p.cashRoundingMinor) : 0,
  ]);
  const out = presentOrderView(got.v, names, got.facts, {
    refunds: got.refunds,
    returns: got.returns,
    cases: got.cases,
    issuer,
    viewerUserId: a.userID,
    today: today(),
  });
  return due
    ? {
        ...out,
        cashDue: {
          amountMinor: roundCash(due.amountMinor, step).tenderedMinor,
          currency: due.currency,
        },
      }
    : out;
}

/** Refund views → the contract's (numbers, payer, requester / decider names). */
export async function presentRefunds(
  a: Caller,
  load: (em: EntityManager) => Promise<RefundViewWire[]>,
): Promise<RefundOutWire[]> {
  const got = await read(a, async (em) => {
    const refunds = await load(em);
    return { refunds, f: await facts(em, { refunds }) };
  });
  const names = await namesFor({ refunds: got.refunds }, got.f.labels);
  return got.refunds.map((r) => presentRefund(r, names, got.f));
}

/** Return wires → the contract's (order number, payer, next statuses). */
export async function presentReturns(
  a: Caller,
  load: (em: EntityManager) => Promise<ReturnWire[]>,
): Promise<ReturnOutWire[]> {
  const got = await read(a, async (em) => {
    const returns = await load(em);
    return { returns, f: await facts(em, { returns }) };
  });
  const names = await namesFor({ returns: got.returns }, got.f.labels);
  return got.returns.map((r) => presentReturn(r, names, got.f));
}

/** A family's order rows. */
export async function presentOrderRows(
  a: Caller,
  load: (em: EntityManager) => Promise<OrderWire[]>,
): Promise<OrderRowOutWire[]> {
  const got = await read(a, async (em) => {
    const orders = await load(em);
    return { orders, f: await facts(em, { orders }) };
  });
  const names = await namesFor({ orders: got.orders }, got.f.labels);
  return got.orders.map((o) => presentOrderRow(o, names));
}

// --- disputes, resolution cases, payment plans ---------------------------------------------------
// The wires are 1:1 with the stored rows; the contract's views add the payer, the related numbers,
// names and the derived deadline / SLA / next statuses (same two steps: facts in the read, names after).

export interface DisputeOutWire extends DisputeWire {
  orderNumber: string | null;
  invoiceNumber: string | null;
  payer: PayerRefWire;
  deadline: { hoursLeft: number; overdue: boolean; urgency: string };
  recommendedEvidence: string[];
  submitBlocker: string | null;
}

export interface CaseOutWire extends Omit<CaseWire, "notes"> {
  payer: PayerRefWire;
  athleteName: string | null;
  orderNumber: string | null;
  assigneeName: string | null;
  notes: (CaseNoteWire & { byName: string })[];
  sla: { dueAt: string; hoursLeft: number; breached: boolean; state: string };
  nextStatuses: string[];
}

export interface PlanOutWire extends PaymentPlanWire {
  payer: PayerRefWire;
  invoiceNumber: string | null;
  paidMinor: number;
  nextDue: { dueOn: string; amount: Money } | null;
}

interface RefFacts {
  orderNumbers: Map<string, string>;
  invoiceNumbers: Map<string, string>;
  labels: Map<string, string>;
}

async function refFacts(
  em: EntityManager,
  q: {
    orderIds: readonly (string | null)[];
    invoiceIds: readonly (string | null)[];
  },
): Promise<RefFacts> {
  const walkIn = await walkInPayerOf(em);
  return {
    orderNumbers: await numbers(em, OrderRow, q.orderIds),
    invoiceNumbers: await numbers(em, InvoiceRow, q.invoiceIds),
    labels: new Map(walkIn ? [[walkIn, WALK_IN_LABEL]] : []),
  };
}

export function presentDispute(
  d: DisputeWire,
  names: Names,
  f: RefFacts,
  now: Date,
): DisputeOutWire {
  const row = {
    status: d.status as DisputeStatus,
    evidence: d.evidence as DisputeEvidence[],
    evidenceDueBy: d.evidenceDueBy,
  };
  return {
    ...d,
    orderNumber: d.orderId ? (f.orderNumbers.get(d.orderId) ?? null) : null,
    invoiceNumber: d.invoiceId ? (f.invoiceNumbers.get(d.invoiceId) ?? null) : null,
    payer: names.payer(d.payerUserId),
    deadline: disputeDeadline(row, now),
    recommendedEvidence: [...(RECOMMENDED_EVIDENCE[d.reason as DisputeReason] ?? [])],
    submitBlocker: disputeSubmitBlocker(row, now),
  };
}

export function presentCase(
  c: CaseWire,
  names: Names,
  f: RefFacts,
  staff: boolean,
  now: Date,
): CaseOutWire {
  return {
    ...c,
    payer: names.payer(c.payerUserId),
    athleteName: c.athleteId ? names.athleteName(c.athleteId) : null,
    orderNumber: c.orderId ? (f.orderNumbers.get(c.orderId) ?? null) : null,
    assigneeName: c.assigneeUserId ? names.payer(c.assigneeUserId).name : null,
    notes: c.notes.map((n) => ({ ...n, byName: names.payer(n.byUserId).name })),
    sla: caseSla(
      { status: c.status as CaseStatus, slaDueAt: c.slaDueAt, resolvedAt: c.resolvedAt },
      now,
    ),
    nextStatuses: staff ? [...nextCaseStatuses(c.status as CaseStatus)] : [],
  };
}

export function presentPlan(p: PaymentPlanWire, names: Names, f: RefFacts): PlanOutWire {
  const next = p.instalments.find((i) => i.status !== "paid");
  return {
    ...p,
    payer: names.payer(p.payerUserId),
    invoiceNumber: p.invoiceId ? (f.invoiceNumbers.get(p.invoiceId) ?? null) : null,
    paidMinor: p.instalments
      .filter((i) => i.status === "paid")
      .reduce((sum, i) => sum + i.amount.amountMinor, 0),
    nextDue: next ? { dueOn: next.dueOn, amount: next.amount } : null,
  };
}

/** Dispute wires → the contract's `DisputeView`. */
export async function presentDisputes(
  a: Caller,
  load: (em: EntityManager) => Promise<DisputeWire[]>,
): Promise<DisputeOutWire[]> {
  const got = await read(a, async (em) => {
    const rows = await load(em);
    return {
      rows,
      f: await refFacts(em, {
        orderIds: rows.map((d) => d.orderId),
        invoiceIds: rows.map((d) => d.invoiceId),
      }),
    };
  });
  const names = await loadNames(
    [],
    got.rows.map((d) => d.payerUserId),
    got.f.labels,
  );
  const now = new Date();
  return got.rows.map((d) => presentDispute(d, names, got.f, now));
}

/** Case wires → the contract's `CaseView` (`staff` keeps the next statuses; a family gets none). */
export async function presentCases(
  a: Caller,
  staff: boolean,
  load: (em: EntityManager) => Promise<CaseWire[]>,
): Promise<CaseOutWire[]> {
  const got = await read(a, async (em) => {
    const rows = await load(em);
    return {
      rows,
      f: await refFacts(em, { orderIds: rows.map((c) => c.orderId), invoiceIds: [] }),
    };
  });
  const names = await loadNames(
    got.rows.map((c) => c.athleteId),
    got.rows.flatMap((c) => [c.payerUserId, c.assigneeUserId, ...c.notes.map((n) => n.byUserId)]),
    got.f.labels,
  );
  const now = new Date();
  return got.rows.map((c) => presentCase(c, names, got.f, staff, now));
}

/** Payment-plan wires → the contract's `PaymentPlanView`. */
export async function presentPlans(
  a: Caller,
  load: (em: EntityManager) => Promise<PaymentPlanWire[]>,
): Promise<PlanOutWire[]> {
  const got = await read(a, async (em) => {
    const rows = await load(em);
    return {
      rows,
      f: await refFacts(em, { orderIds: [], invoiceIds: rows.map((p) => p.invoiceId) }),
    };
  });
  const names = await loadNames(
    [],
    got.rows.map((p) => p.payerUserId),
    got.f.labels,
  );
  return got.rows.map((p) => presentPlan(p, names, got.f));
}
