import {
  cashOutBlocker,
  checkTillClose,
  receiptNumber,
  tillReviewBlocker,
  tillTotals,
  type TillMovementKind,
  type TillPaymentMethod,
  type TillStatus,
  type TillTotals,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { commerce, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import type { ActionContext, ActionResult, Caller } from "#lib/kit/action";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../front_desk/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CashierSessionRow,
  TillMovementRow,
  type CashierSession,
  type TillMovement,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  receiptPrefix,
  tillReviewThreshold,
} from "../../reception/listeners/settings-read.listener";
import { deskDay, type DeskDay } from "../../reception/functions/shared.function";
import { tillAmountTaken } from "../functions/till-taken.function";
import type {
  TillDayWire,
  TillMovementWire,
  TillReceiptWire,
  TillSessionWire,
  TillStateWire,
  TillTotalsWire,
} from "../../front_desk/functions/wire.function";
import { gate } from "../../front_desk/functions/gate.function";
import { callerName } from "../../front_desk/functions/caller-name";

/*
 * Cash handling at the desk (X.71). A cashier opens a till with a float, records cash in / out,
 * takes desk payments (commerce posts them to the ledger; the till keeps the receipt) and closes
 * by counting the drawer. A variance over the threshold waits for a second person
 * (`finance.manage`, never the cashier). Desk payments refuse without an open till: commerce's
 * `recordDeskPayment` is internal, and this is the only way in.
 */

const DESK = "payments.record_desk";
const auditPath = (a: AuthData) => a.grantedPaths[0] ?? "root";

function requireDesk(a: AuthData) {
  requirePermission(a, DESK, null);
}

/** Desk staff run tills; finance reads every till and reviews variances. */
function requireTillReader(a: AuthData) {
  if (!can(a, DESK, null) && !can(a, "finance.manage", null))
    throw coded.permissionDenied(
      "front_desk_your_role_cannot_see",
      "your role can't see the tills",
    );
}

const moneyOf = (amountMinor: number, currency: string) => ({ amountMinor, currency });

function totalsWire(t: TillTotals, currency: string): TillTotalsWire {
  return {
    float: moneyOf(t.floatMinor, currency),
    cashIn: moneyOf(t.cashInMinor, currency),
    cashOut: moneyOf(t.cashOutMinor, currency),
    cashTaken: moneyOf(t.cashTakenMinor, currency),
    cardTaken: moneyOf(t.cardTakenMinor, currency),
    payments: t.payments,
    expectedCash: moneyOf(t.expectedCashMinor, currency),
  };
}

function movementWire(m: TillMovement): TillMovementWire {
  return {
    id: m.id,
    sessionId: m.sessionId,
    kind: m.kind,
    method: m.method ?? null,
    amount: moneyOf(m.amountMinor, m.currency),
    note: m.note ?? null,
    orderId: m.orderId ?? null,
    orderNumber: m.orderNumber ?? null,
    invoiceNumber: m.invoiceNumber ?? null,
    payerName: m.payerName ?? null,
    reference: m.reference ?? null,
    receiptNumber: m.receiptNumber ?? null,
    at: m.at.toISOString(),
    byName: m.byName,
  };
}

const asMove = (m: TillMovement) => ({
  kind: m.kind as TillMovementKind,
  method: (m.method ?? null) as TillPaymentMethod | null,
  amountMinor: m.amountMinor,
});

const totalsOf = (s: CashierSession, moves: TillMovement[]) =>
  tillTotals(s.floatMinor, moves.map(asMove));

function sessionWire(a: AuthData, s: CashierSession, moves: TillMovement[]): TillSessionWire {
  const totals = totalsOf(s, moves);
  const status = s.status as TillStatus;
  return {
    id: s.id,
    cashierUserId: s.cashierUserId,
    cashierName: s.cashierName,
    status,
    currency: s.currency,
    openedAt: s.openedAt.toISOString(),
    closedAt: s.closedAt?.toISOString() ?? null,
    totals: totalsWire(totals, s.currency),
    counted: s.countedMinor == null ? null : moneyOf(s.countedMinor, s.currency),
    variance: s.varianceMinor == null ? null : moneyOf(s.varianceMinor, s.currency),
    varianceReason: s.varianceReason ?? null,
    reviewedByName: s.reviewedByName ?? null,
    reviewedAt: s.reviewedAt?.toISOString() ?? null,
    reviewNote: s.reviewNote ?? null,
    movements: moves.map(movementWire),
    mine: s.cashierUserId === a.userID,
    can: {
      review:
        status === "pending_review" &&
        can(a, "finance.manage", null) &&
        !tillReviewBlocker({ status, cashierUserId: s.cashierUserId, reviewerUserId: a.userID }),
    },
  };
}

async function movesOf(em: EntityManager, ids: string[]): Promise<Map<string, TillMovement[]>> {
  const rows = ids.length
    ? await em.find(
        TillMovementRow,
        { sessionId: { $in: ids as never[] } },
        { orderBy: { at: "asc" } },
      )
    : [];
  const out = new Map<string, TillMovement[]>(ids.map((id) => [id, []]));
  for (const r of rows) out.get(r.sessionId)!.push(r);
  return out;
}

/** The caller's live till (open), if any. */
const openTillOf = (em: EntityManager, a: AuthData) =>
  em.findOne(CashierSessionRow, { cashierUserId: a.userID as never, status: "open" });

const movesOfOne = async (em: EntityManager, s: CashierSession) =>
  (await movesOf(em, [s.id])).get(s.id)!;

async function present(em: EntityManager, a: AuthData, s: CashierSession) {
  return sessionWire(a, s, await movesOfOne(em, s));
}

/** The role check and the settings read that ran before the connection; returns the threshold. */
export async function prepareTillState(a: Caller): Promise<number> {
  requireTillReader(a);
  return tillReviewThreshold(a.tenantID);
}

/** The caller's till (open or waiting for review) and what they may do. */
export async function tillStateHandler(
  { a, em }: ActionContext,
  threshold: number,
): Promise<TillStateWire> {
  const s = await em.findOne(
    CashierSessionRow,
    { cashierUserId: a.userID as never, status: { $in: ["open", "pending_review"] } },
    { orderBy: { openedAt: "desc" } },
  );
  const pending = can(a, "finance.manage", null)
    ? await em.count(CashierSessionRow, {
        status: "pending_review",
        cashierUserId: { $ne: a.userID as never },
      })
    : 0;
  return {
    session: s ? await present(em, a, s) : null,
    reviewThreshold: moneyOf(threshold, s?.currency ?? "AED"),
    awaitingReview: pending,
    can: { run: can(a, DESK, null), review: can(a, "finance.manage", null) },
  };
}

/** The float check that ran after the permission and before the key checks. */
export function prepareOpenTill(req: { floatMinor: number }): void {
  if (!Number.isSafeInteger(req.floatMinor) || req.floatMinor < 0)
    throw coded.invalidArgument(
      "front_desk_float_is_whole_non",
      "The float is a whole, non-negative amount",
    );
}

/** The academy's reporting currency source: tenancy is called inside the replay, ahead of the database. */
export async function openTillBefore(_a: Caller, _req: { floatMinor: number }) {
  return (await tenancy.context()).tenant;
}

/** Open a till with the float counted into the drawer. One live till per cashier. */
export async function openTillHandler(
  { a, em }: ActionContext,
  req: { floatMinor: number },
  _prepared: void,
  tenant: Awaited<ReturnType<typeof openTillBefore>>,
): Promise<ActionResult<TillSessionWire>> {
  const live = await em.findOne(CashierSessionRow, {
    cashierUserId: a.userID as never,
    status: { $in: ["open", "pending_review"] },
  });
  if (live?.status === "open")
    throw coded.failedPrecondition(
      "front_desk_your_till_is_already_open",
      "Your till is already open",
    );
  if (live)
    throw coded.failedPrecondition(
      "front_desk_your_last_till_is_waiting",
      "Your last till is waiting for a variance review before you open another",
    );
  const row = em.create(CashierSessionRow, {
    id: newPublicId("cashierSession"),
    tenantId: a.tenantID as never,
    cashierUserId: a.userID as never,
    cashierName: await callerName(a),
    status: "open",
    currency: tenant.reportingCurrency,
    floatMinor: req.floatMinor,
    openedAt: new Date(),
  });
  await em.flush();
  const s = await present(em, a, row);
  return {
    out: s,
    audit: {
      scopePath: auditPath(a),
      target: { type: "cashier_session", id: s.id, label: s.cashierName },
      changes: [{ field: "floatMinor", after: req.floatMinor, class: "internal" }],
    },
  };
}

/** Cash put into (change from the safe) or taken out of (to the safe, petty cash) the drawer. */
export const recordTillMovement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/till/movements",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    amountMinor: number;
    note: string;
  }): Promise<TillSessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireDesk(a);
      if (req.kind !== "cash_in" && req.kind !== "cash_out")
        throw coded.invalidArgument(
          "front_desk_kind_is_cash_in_or_cash",
          "kind is cash_in or cash_out",
        );
      if (!Number.isSafeInteger(req.amountMinor) || req.amountMinor <= 0)
        throw coded.invalidArgument(
          "front_desk_amount_is_positive_whole",
          "The amount is a positive whole number of minor units",
        );
      const note = req.note.trim();
      if (note.length < 3 || note.length > 200)
        throw coded.invalidArgument(
          "front_desk_say_what_cash_is",
          "Say what the cash is for (3–200 characters)",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTillMovement",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const s = await openTillOf(em, a);
            if (!s)
              throw coded.failedPrecondition(
                "front_desk_open_your_till_first",
                "Open your till first",
              );
            if (req.kind === "cash_out") {
              const why = cashOutBlocker(totalsOf(s, await movesOfOne(em, s)), req.amountMinor);
              if (why) throw coded.failedPrecondition("front_desk_failed_precondition", why);
            }
            const m = em.create(TillMovementRow, {
              id: newPublicId("tillMovement"),
              tenantId: a.tenantID as never,
              sessionId: s.id as never,
              kind: req.kind,
              amountMinor: req.amountMinor,
              currency: s.currency,
              note,
              at: new Date(),
              byUserId: a.userID as never,
              byName: await callerName(a),
            });
            await em.flush();
            return { s, m };
          });
          await recordAudit(a, a.tenantID, {
            action: `till.${req.kind}`,
            scopePath: auditPath(a),
            target: { type: "cashier_session", id: out.s.id, label: out.s.cashierName },
            changes: [
              { field: "amountMinor", after: req.amountMinor, class: "internal" },
              { field: "note", after: note, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return withTenant(orm, a, (em) => present(em, a, out.s));
        },
      );
    }),
);

/**
 * Take a desk payment on the caller's open till: commerce settles the order's whole amount due
 * (cash drawer or card terminal → ledger, invoice + order paid, audited), then the till records
 * it with the next receipt number (returned). Refused without an open till.
 * `card_on_file` (ACA-2442): commerce charges the payer's saved card (`paymentMethodId`) with the
 * payer's consent (`payerConsented`); the invoice settles when the provider confirms, and the
 * till keeps it as a card line (never the drawer's cash).
 */
export const takeTillPayment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/till/orders/:orderId/payment",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    orderId: string;
    method: string;
    reference: string;
    /** `card_on_file`: the payer's saved card to charge. */
    paymentMethodId?: string | null;
    /** `card_on_file`: staff confirm the payer agreed to the charge. */
    payerConsented?: boolean;
  }): Promise<TillMovementWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireDesk(a);
      if (req.method !== "cash" && req.method !== "card_terminal" && req.method !== "card_on_file")
        throw coded.invalidArgument(
          "front_desk_method_is_cash_or_card_terminal",
          "method is cash, card_terminal or card_on_file",
        );
      fromPublicId("order", req.orderId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "takeTillPayment",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const till = await withTenant(orm, a, (em) => openTillOf(em, a));
          if (!till)
            throw coded.failedPrecondition(
              "front_desk_open_your_till_before_taking",
              "Open your till before taking a payment",
            );
          // Read before taking money: unreadable settings refuse the payment, not just the receipt.
          const prefix = await receiptPrefix();
          const before = await commerce.deskOrder({ id: req.orderId });
          // What the receipt keeps of the settled order (commerce's order view).
          let after: {
            id: string;
            number: string;
            currency: string;
            invoice: { number: string } | null;
            payer: { name: string };
          };
          let amountMinor: number;
          let reference: string;
          if (req.method === "card_on_file") {
            const charged = await commerce.chargeDeskCardOnFile({
              idempotencyKey: `till:${req.idempotencyKey}`,
              id: req.orderId,
              paymentMethodId: req.paymentMethodId ?? "",
              payerConsented: req.payerConsented === true,
            });
            after = charged.order;
            amountMinor = charged.cardCharge.amount.amountMinor;
            // The receipt names the card the way a statement does: brand and last 4 only.
            reference = `${charged.cardCharge.brand}${
              charged.cardCharge.last4 ? ` •••• ${charged.cardCharge.last4}` : ""
            }`;
          } else {
            // Cash without a slip number: the order number is the commerce reference.
            reference = req.reference.trim() || before.number;
            const paid = await commerce.recordDeskPayment({
              idempotencyKey: `till:${req.idempotencyKey}`,
              id: req.orderId,
              method: req.method as Exclude<TillPaymentMethod, "card_on_file">,
              reference,
            });
            after = paid;
            // What the drawer / terminal took, cash rounding included (matches commerce's cash_desk).
            // MB-8 (ACA-743): checked, never `|| amountDue`; 0 = no trustworthy figure (refused below).
            amountMinor =
              tillAmountTaken({
                method: req.method as Exclude<TillPaymentMethod, "card_on_file">,
                currency: paid.currency,
                deskTaken: paid.deskTaken,
                before,
              }) ?? 0;
          }
          const m = await withTenant(orm, a, async (em) => {
            const done = await em.findOne(TillMovementRow, {
              orderId: req.orderId,
              kind: "payment",
            });
            if (done) return done;
            // No figure the till can trust: refuse rather than file a zero or a guess. The payment
            // is recorded in commerce; a retry with the same key replays it and files the movement.
            if (!(amountMinor > 0))
              throw coded.failedPrecondition(
                "front_desk_failed_precondition",
                "The payment was recorded but the amount taken did not come back; try again to file it on the till",
              );
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `receipts:${a.tenantID}`,
            ]);
            const [next] = await em.execute<{ n: number }[]>(
              "SELECT coalesce(max(receipt_seq), 0)::int + 1 AS n FROM till_movements",
            );
            const n = next!.n;
            const row = em.create(TillMovementRow, {
              id: newPublicId("tillMovement"),
              tenantId: a.tenantID as never,
              sessionId: till.id as never,
              kind: "payment",
              method: req.method,
              amountMinor,
              currency: after.currency,
              orderId: after.id,
              orderNumber: after.number,
              invoiceNumber: after.invoice?.number ?? null,
              payerName: after.payer.name,
              reference,
              receiptSeq: n,
              receiptNumber: receiptNumber(n, prefix),
              at: new Date(),
              byUserId: a.userID as never,
              byName: await callerName(a),
            });
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "till.payment_taken",
            scopePath: auditPath(a),
            target: {
              type: "cashier_session",
              id: till.id,
              label: m.receiptNumber ?? till.cashierName,
            },
            changes: [
              { field: "orderId", after: after.id, class: "public" },
              { field: "method", after: req.method, class: "public" },
              { field: "amountMinor", after: amountMinor, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return movementWire(m);
        },
      );
    }),
);

/**
 * Close the caller's till with the counted drawer. Exact or within the threshold → closed;
 * over it → waits for a second person's review. Any variance needs a reason.
 */
export const closeTill = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/till/close",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    countedMinor: number;
    reason?: string | null;
  }): Promise<TillSessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireDesk(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "closeTill",
          key: req.idempotencyKey,
        },
        async () => {
          const threshold = await tillReviewThreshold(a.tenantID);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const s = await openTillOf(em, a);
            if (!s)
              throw coded.failedPrecondition(
                "front_desk_you_have_no_open_till",
                "You have no open till to close",
              );
            const check = checkTillClose({
              totals: totalsOf(s, await movesOfOne(em, s)),
              countedMinor: req.countedMinor,
              reason: req.reason ?? null,
              threshold,
            });
            if (check.blocker)
              throw coded.invalidArgument("front_desk_invalid_argument", check.blocker);
            s.status = check.needsReview ? "pending_review" : "closed";
            s.closedAt = new Date();
            s.countedMinor = req.countedMinor;
            s.expectedMinor = check.expectedCashMinor;
            s.varianceMinor = check.varianceMinor;
            s.varianceReason = req.reason?.trim() || null;
            await em.flush();
            return { s, check };
          });
          await recordAudit(a, a.tenantID, {
            action: out.check.needsReview ? "till.close_requested" : "till.closed",
            scopePath: auditPath(a),
            target: { type: "cashier_session", id: out.s.id, label: out.s.cashierName },
            changes: [
              { field: "countedMinor", after: req.countedMinor, class: "internal" },
              { field: "expectedMinor", after: out.check.expectedCashMinor, class: "internal" },
              { field: "varianceMinor", after: out.check.varianceMinor, class: "internal" },
              { field: "status", before: "open", after: out.s.status, class: "public" },
            ],
            reason: out.s.varianceReason ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          return withTenant(orm, a, (em) => present(em, a, out.s));
        },
      );
    }),
);

/** Four-eyes: a second person (finance, never the cashier) signs off a variance → closed. */
export const reviewTill = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/front-desk/till/:sessionId/review",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    sessionId: string;
    note: string;
  }): Promise<TillSessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "finance.manage", null);
      fromPublicId("cashierSession", req.sessionId);
      const note = req.note.trim();
      if (note.length < 3)
        throw coded.invalidArgument("front_desk_add_short_note", "Add a short note for the record");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "reviewTill",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const s = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(CashierSessionRow, { id: req.sessionId as never });
            if (!row) throw coded.notFound("front_desk_till_not_found", "till not found");
            const why = tillReviewBlocker({
              status: row.status as TillStatus,
              cashierUserId: row.cashierUserId,
              reviewerUserId: a.userID,
            });
            if (why) throw coded.failedPrecondition("front_desk_failed_precondition", why);
            row.status = "closed";
            row.reviewedBy = a.userID as never;
            row.reviewedByName = await callerName(a);
            row.reviewedAt = new Date();
            row.reviewNote = note;
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "till.variance_approved",
            scopePath: auditPath(a),
            target: { type: "cashier_session", id: s.id, label: s.cashierName },
            changes: [
              { field: "varianceMinor", after: s.varianceMinor ?? 0, class: "internal" },
              { field: "status", before: "pending_review", after: "closed", class: "public" },
            ],
            reason: note,
            idempotencyKey: req.idempotencyKey,
          });
          return withTenant(orm, a, (em) => present(em, a, s));
        },
      );
    }),
);

/** The role check and the date check that ran before the connection; returns the day it resolved. */
export async function prepareTillDay(a: Caller, q: { date?: string }): Promise<DeskDay> {
  requireTillReader(a);
  return deskDay(q.date);
}

/**
 * The day at the desk (end of day / Z-report): every till opened that day with its movements,
 * plus the day's totals and the tills still waiting for a review (any day).
 */
export async function tillDayHandler(
  { a, em }: ActionContext,
  _q: { date?: string },
  day: DeskDay,
): Promise<TillDayWire> {
  const rows = await em.find(
    CashierSessionRow,
    {
      $or: [
        { openedAt: { $gte: day.start, $lt: day.end } },
        { status: { $in: ["open", "pending_review"] } },
      ],
    },
    { orderBy: { openedAt: "asc" } },
  );
  const moves = await movesOf(
    em,
    rows.map((r) => r.id),
  );
  const sessions = rows.map((r) => sessionWire(a, r, moves.get(r.id)!));
  const all = rows.flatMap((r) =>
    moves
      .get(r.id)!
      .filter((m) => m.at >= day.start && m.at < day.end)
      .map(asMove),
  );
  const currency = rows[0]?.currency ?? (await tenancy.context()).tenant.reportingCurrency;
  const today = rows.filter((r) => r.openedAt >= day.start && r.openedAt < day.end);
  const sum = (f: (r: CashierSession) => number | null | undefined) =>
    today.reduce((n, r) => n + (f(r) ?? 0), 0);
  return {
    date: day.date,
    sessions,
    totals: totalsWire(
      tillTotals(
        sum((r) => r.floatMinor),
        all,
      ),
      currency,
    ),
    counted: moneyOf(
      sum((r) => r.countedMinor),
      currency,
    ),
    variance: moneyOf(
      sum((r) => r.varianceMinor),
      currency,
    ),
    openTills: rows.filter((r) => r.status === "open").length,
    awaitingReview: rows.filter((r) => r.status === "pending_review").length,
  };
}

/**
 * The role check, the id check and the tenancy read that ran before the connection; returns the
 * academy (its name is on the receipt).
 */
export async function prepareTillReceipt(a: Caller, req: { movementId: string }) {
  requireTillReader(a);
  fromPublicId("tillMovement", req.movementId);
  const { tenant } = await tenancy.context();
  return tenant;
}

/** One receipt (a desk payment), for print. */
export async function tillReceiptHandler(
  { em }: ActionContext,
  req: { movementId: string },
  tenant: Awaited<ReturnType<typeof prepareTillReceipt>>,
): Promise<TillReceiptWire> {
  const m = await em.findOne(TillMovementRow, {
    id: req.movementId as never,
    kind: "payment",
  });
  if (!m || !m.receiptNumber)
    throw coded.notFound("front_desk_receipt_not_found", "receipt not found");
  return {
    ...movementWire(m),
    receiptNumber: m.receiptNumber,
    academyName: tenant.name,
  };
}
