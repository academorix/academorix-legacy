import { createHash } from "node:crypto";
import { coded } from "#lib/errors";

import {
  buildZatcaInvoice,
  cardPaymentEntries,
  computeTax,
  deskPaymentEntries,
  invoiceIssuedEntries,
  localDateIn,
  timezoneForCountry,
  manualPaymentEntries,
  receivableAccount,
  transitionOrder,
  walletPaymentEntries,
  zatcaReadiness,
  ZATCA_FIRST_PIH,
  type LedgerEntry,
  type Order as DomainOrder,
  type ZatcaAddress,
  type ZatcaParty,
  vatIncludedFor,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import {
  InvoiceRow,
  MembershipRow,
  OrderRow,
  PaymentPlanRow,
  type Invoice,
  type Order,
} from "../../../database/entities/entities";
import { assertCanIssueOrAlert, type Issuer } from "../../commerce/services/issuer.service";
import { loadNames, scopeNames } from "../../commerce/services/names.service";
import { buildSnapshot } from "../../commerce/functions/snapshot.function";
import { freezeFx, frozenFxOf, reportingCurrencyOf } from "../../commerce/services/fx.service";
import { invoicePayments, lockInvoice, post } from "../../commerce/services/ledger.service";
import { actorUserId, type Tx } from "../../commerce/services/op.service";
import { numberingAt, takeNumber } from "../../commerce/services/numbering.service";
import { salesPolicyAt, withEntry } from "../../tax/services/tax-policy.service";
import { loadSettings, type Settings } from "../../settings/functions/settings.function";
import { isZatcaB2b } from "../../commerce/actions/school-split";
import { stamp } from "../../zatca/services/einvoice.service";
import { confirmPaidPaygBooking } from "../../entitlements/functions/payg-confirm.function";
import { invoiceCountry, VAT_INCLUDED_KEY } from "../../commerce/functions/family-price.function";
import { tenantValues } from "../../settings/listeners/settings-read.listener";
import { grantPacksForInvoice } from "../../entitlements/services/units.service";
import type { InvoiceChangedV1, ReportingFxV1 } from "../../../infra/topics";
import type { InvoiceWire, Money } from "../../commerce/functions/wire.function";

export const money = (amountMinor: number, currency: string): Money => ({ amountMinor, currency });
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface IssueLine {
  description: string;
  quantity: number;
  unitMinor: number;
  discountMinor: number;
}

export interface IssueInput {
  issuer: Issuer;
  scopeId: string;
  payerUserId: string;
  athleteId: string | null;
  membershipId: string | null;
  orderId: string | null;
  lines: IssueLine[];
  settings: Settings;
  dueOn?: string;
  /** Order lines are priced already (currency decided); invoices follow them. */
  currency?: string;
  /** A note for the payer (one-off invoices from the console). */
  notes?: string | null;
  /** How the line prices were typed (`gross` = VAT included); absent = the academy's setting. */
  taxEntry?: "gross" | "net";
  /** The payer's display name for the snapshot when the payer id is the walk-in payer (a guest). */
  payerName?: string | null;
  /**
   * A business buyer (a school billed through the walk-in payer, ACA-783): its address line and
   * tax number go in the snapshot, and its ZATCA party on a KSA document (`zatcaBuyerKind`).
   */
  buyer?: { address: string | null; taxNumber: string | null; zatca: ZatcaParty | null } | null;
  /**
   * A balance migrated from another system (2.29): no VAT (it was taxed there), no e-invoice,
   * and the other side of the posting is `opening_balances`, not revenue.
   */
  openingBalance?: boolean;
}

async function snapshotAtIssue(input: IssueInput) {
  const [names, branches] = await Promise.all([
    input.payerName ? null : loadNames([], [input.payerUserId]).catch(() => null),
    scopeNames().catch(() => null),
  ]);
  return buildSnapshot(
    input.issuer,
    input.payerName ?? names?.payer(input.payerUserId).name ?? "",
    branches?.get(input.scopeId) ?? null,
    input.buyer ? { address: input.buyer.address, taxNumber: input.buyer.taxNumber } : null,
  );
}

/** Issue a tax invoice: line-level VAT by the issuer's regime, the ledger posting, ZATCA data. */
export async function issueInvoice(tx: Tx, input: IssueInput): Promise<Invoice> {
  const { em } = tx;
  // An opening balance migrates a balance taxed elsewhere; every other invoice needs a complete entity.
  if (!input.openingBalance) await assertCanIssueOrAlert(tx.tenantID, input.issuer, tx.today);
  const currency = input.currency ?? input.issuer.currency;
  const rate = input.openingBalance ? 0 : input.issuer.regime.rateBps;
  const policy = withEntry(await salesPolicyAt(tx.actor, input.scopeId), input.taxEntry);
  const tax = computeTax(input.lines, rate, policy, currency);
  const id = newPublicId("invoice");
  // The academy's calendar day (its entity's country zone), not the UTC date (money audit D-L6).
  const issueDay = localDateIn(tx.now, timezoneForCountry(input.issuer.entity?.country));
  const numbering = await numberingAt(tx.actor, input.scopeId, input.settings);
  const number = await takeNumber(em, numbering, "invoice", input.issuer.entity?.id ?? null);
  const row = em.create(InvoiceRow, {
    id,
    tenantId: tx.tenantID as never,
    scopeId: input.scopeId as never,
    scopePath: input.issuer.scopePath,
    number,
    payerUserId: input.payerUserId as never,
    athleteId: (input.athleteId ?? null) as never,
    membershipId: (input.membershipId ?? null) as never,
    orderId: (input.orderId ?? null) as never,
    status: "issued",
    currency,
    lines: input.lines.map((l, i) => ({
      description: l.description,
      quantity: l.quantity,
      // The unit price as rounded to the provider step (KWD / BHD / OMR), so rows add up.
      unitMinor: tax.lines[i]!.grossMinor / l.quantity,
      discountMinor: tax.lines[i]!.discountMinor,
      netMinor: tax.lines[i]!.netMinor,
      taxMinor: tax.lines[i]!.taxMinor,
    })),
    subtotalMinor: tax.subtotal,
    discountMinor: tax.discount,
    taxMinor: tax.tax,
    totalMinor: tax.total,
    rateBps: rate,
    entityId: (input.issuer.entity?.id ?? null) as never,
    issuedOn: issueDay,
    dueOn: input.dueOn ?? addDays(issueDay, numbering.dueDays),
    paidOn: null,
    zatca: null,
    voidedAt: null,
    voidReason: null,
    remindedAt: null,
    notes: input.notes ?? null,
    // Who issued and to whom, as at now: documents render from this, never from the live entity.
    snapshot: await snapshotAtIssue(input),
    createdAt: tx.now,
    updatedAt: tx.now,
  });
  if (!input.openingBalance && input.issuer.regime.eInvoicing === "zatca" && input.issuer.entity)
    row.zatca = (await zatcaFor(
      em,
      fromPublicId("tenant", tx.tenantID),
      input.issuer,
      { ...row, kind: "invoice" },
      388,
      null,
      input.buyer?.zatca ?? null,
    )) as never;
  await em.flush();
  if (tax.total > 0)
    await post(em, {
      kind: "invoice_issued",
      memo: `Invoice ${number}`,
      entries: input.openingBalance
        ? [
            { account: receivableAccount(input.payerUserId), amountMinor: tax.total, currency },
            { account: "opening_balances", amountMinor: -tax.total, currency },
          ]
        : invoiceIssuedEntries(input.payerUserId, tax.net, tax.tax, currency),
      ref: { invoiceId: id, orderId: input.orderId },
      costCentre: input.issuer.scopePath,
      actorUserId: actorUserId(tx.actor),
      key: `invoice_issued:${id}`,
      at: tx.now,
    });
  // D-2: an open invoice reports at the ECB rate of its issue day, frozen.
  if (tax.total > 0)
    await freezeFx(tx, {
      subject: "invoice",
      subjectKey: id,
      invoiceId: id,
      currency,
      amountMinor: tax.total,
      to: reportingCurrencyOf(input.settings),
    });
  if (tax.total === 0) {
    row.status = "paid";
    row.paidOn = tx.today;
  }
  await tx.emit({
    topic: "invoice-changed",
    message: await invoiceEvent(tx, row, "issued", tax.total),
  });
  await tx.audit({
    action: "invoice.issued",
    scopePath: row.scopePath,
    target: { type: "invoice", id, label: number, athleteId: input.athleteId },
    changes: [
      { field: "total", after: tax.total, class: "public" },
      { field: "tax", after: tax.tax, class: "public" },
      { field: "issuerEntityId", after: input.issuer.entity?.id ?? null, class: "internal" },
    ],
    dedupeKey: `invoice.issued:${id}`,
  });
  return row;
}

export async function invoiceEvent(
  tx: Pick<Tx, "tenantID" | "now" | "em">,
  inv: Invoice,
  kind: InvoiceChangedV1["kind"],
  amountDueMinor: number,
  dayOffset = 0,
  dedupe?: string,
  autopayOn?: string,
  payBy?: string,
) {
  return {
    version: 1 as const,
    dedupeKey: dedupe ?? `invoice-${kind}:${inv.id}`,
    tenantId: tx.tenantID,
    kind,
    invoiceId: inv.id,
    number: inv.number,
    payerUserId: inv.payerUserId,
    athleteId: inv.athleteId ?? null,
    scopePath: inv.scopePath,
    total: money(inv.totalMinor, inv.currency),
    amountDue: money(amountDueMinor, inv.currency),
    dueOn: inv.dueOn,
    dayOffset,
    ...(autopayOn ? { autopayOn } : {}),
    ...(payBy ? { payBy } : {}),
    reporting: await invoiceEventReporting(tx.em, inv),
    occurredAt: tx.now.toISOString(),
  };
}

/**
 * A payment's own mark on its invoice event: the amount that came in and its frozen amount in the
 * reporting currency. Reports book the collection from these, so it is right and dated by the
 * payment however late or out of order the event arrives (ACA-2010).
 */
async function withPayment(
  em: EntityManager,
  inv: Invoice,
  event: Awaited<ReturnType<typeof invoiceEvent>>,
  key: string,
  amountMinor: number,
) {
  const own = event.reporting
    ? (await frozenFxOf(em, inv.id)).payments.find(
        (p) => p.subjectKey === key && p.currency === event.reporting?.currency,
      )
    : undefined;
  return {
    ...event,
    paid: money(amountMinor, inv.currency),
    reporting:
      event.reporting && own ? { ...event.reporting, paidMinor: own.amountMinor } : event.reporting,
  };
}

/**
 * The invoice's `reporting` for an event (rows 2.48 / 2.73): the total at the invoice's frozen
 * rate, and the amount still due less every payment's own frozen amount — so the drop between
 * two events' `amountDueMinor` is exactly the payment's frozen amount, and a report never
 * recomputes a rate. Null when the invoice froze none (an old row, or no rate then): subscribers
 * keep the money in its own currency, listed apart.
 */
export async function invoiceEventReporting(
  em: EntityManager,
  inv: Invoice,
): Promise<(ReportingFxV1 & { totalMinor: number; amountDueMinor: number }) | null> {
  const { invoice, payments } = await frozenFxOf(em, inv.id);
  if (!invoice) return null;
  const paid = payments
    .filter((p) => p.currency === invoice.currency)
    .reduce((n, p) => n + p.amountMinor, 0);
  return {
    currency: invoice.currency,
    rate: invoice.rate,
    source: invoice.source,
    fetchedAt: invoice.fetchedAt.toISOString(),
    totalMinor: invoice.amountMinor,
    // Not clamped: with the payment rate above the invoice's, the paid drop must still equal the
    // payments' frozen sum; reports only read the due of open invoices with a positive due.
    amountDueMinor: invoice.amountMinor - paid,
  };
}

/**
 * Review L2: the academy's `commerce.prices.vatIncluded` value, read ONCE per request and outside
 * any transaction (a settings read is a service call), then handed to every `invoiceWire`.
 */
export interface VatIncludedSetting {
  value: unknown;
}

export async function vatIncludedSetting(tenantId: string): Promise<VatIncludedSetting> {
  const values = await tenantValues(tenantId).catch(() => null);
  return { value: values?.get(VAT_INCLUDED_KEY) };
}

/** What is still owed on an invoice (minor units, ≥ 0) — no settings read. */
export async function invoiceDueMinor(em: EntityManager, inv: Invoice): Promise<number> {
  return Math.max(0, inv.totalMinor - (await invoicePayments(em, inv.id)).settled);
}

export async function invoiceWire(
  em: EntityManager,
  inv: Invoice,
  /** Review L2: pass the request's pre-read value; without it the value is read here. */
  vat?: VatIncludedSetting,
): Promise<InvoiceWire> {
  const paid = await invoicePayments(em, inv.id);
  const c = inv.currency;
  const pricesVatIncluded = await invoiceShowsVatIncluded(em, inv, vat);
  return {
    id: inv.id,
    number: inv.number,
    membershipId: inv.membershipId ?? null,
    athleteId: inv.athleteId ?? null,
    payerUserId: inv.payerUserId,
    status: inv.status,
    issuedOn: inv.issuedOn,
    dueOn: inv.dueOn,
    lines: inv.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unit: money(l.unitMinor, c),
      total: money(l.netMinor + l.taxMinor, c),
      tax: money(l.taxMinor, c),
    })),
    subtotal: money(inv.subtotalMinor, c),
    discount: money(inv.discountMinor, c),
    tax: money(inv.taxMinor, c),
    total: money(inv.totalMinor, c),
    amountDue: money(Math.max(0, inv.totalMinor - paid.settled), c),
    paidOn: inv.paidOn ?? null,
    scopeId: inv.scopeId,
    orderId: inv.orderId ?? null,
    issuerEntityId: inv.entityId ?? null,
    rateBps: inv.rateBps,
    pricesVatIncluded,
  };
}

/** Item 9: whether the invoice's entity shows family prices with VAT included. */
async function invoiceShowsVatIncluded(
  em: EntityManager,
  inv: Invoice,
  vat?: VatIncludedSetting,
): Promise<boolean> {
  let setting = vat;
  if (!setting) {
    const [row] = await em.execute<{ t: string | null }[]>(
      `SELECT NULLIF(current_setting('app.tenant_id', true), '') AS t`,
    );
    setting = row?.t ? await vatIncludedSetting(toPublicId("tenant", row.t)) : { value: undefined };
  }
  return vatIncludedFor(
    setting.value,
    inv.entityId ?? null,
    invoiceCountry(inv.snapshot?.supplier?.country, inv.currency),
  );
}

export const PAYABLE = new Set(["issued", "partially_paid", "overdue"]);

export type PaymentKind =
  | { kind: "wallet"; allocations: { grantId: string; amountMinor: number }[] }
  | { kind: "card"; providerRef: string | null }
  /** `roundingMinor`: cash rounding at the desk, tendered minus due (the drawer vs the invoice). */
  | { kind: "desk"; method: "cash" | "card_terminal"; reference: string; roundingMinor?: number }
  /** Recorded by staff: bank transfer or cash taken outside the desk flow (pilot fallback). */
  | { kind: "manual"; method: "transfer" | "cash"; reference: string };

/**
 * Take the invoice lock and bring the loaded row's status up to date (another transaction may have
 * paid or voided it since it was read). Every money move on an invoice calls this first.
 */
export async function syncInvoiceUnderLock(tx: Pick<Tx, "em" | "tenantID">, inv: Invoice) {
  await lockInvoice(tx.em, tx.tenantID, inv.id);
  const rows = await tx.em.execute<{ status: string }[]>(
    `SELECT status FROM invoices WHERE id = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [fromPublicId("invoice", inv.id)],
  );
  if (rows[0] && rows[0].status !== inv.status) inv.status = rows[0].status as Invoice["status"];
}

/**
 * Post a payment against an invoice (never more than is due), then move the invoice — and its
 * order, instalment plan and membership — along. Idempotent on `key`.
 */
export async function applyPayment(
  tx: Tx,
  inv: Invoice,
  amountMinor: number,
  how: PaymentKind,
  key: string,
  /** A card payment's Stripe settlement (decision D-2); absent = the ECB rate. */
  stripeFx?: { settlementCurrency: string; exchangeRate: number | null } | null,
): Promise<{ posted: boolean; due: number }> {
  const { em } = tx;
  // Serialise payments on one invoice (two staff, a payer and a webhook): the amount due is read
  // under the lock, after any earlier payment committed (audit 1, L5).
  await syncInvoiceUnderLock(tx, inv);
  if (!PAYABLE.has(inv.status))
    throw coded.failedPrecondition(
      "commerce_this_invoice_is_not_payable",
      "This invoice is not payable",
    );
  const before = await invoicePayments(em, inv.id);
  const due = inv.totalMinor - before.settled;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw coded.invalidArgument(
      "commerce_payment_must_be_positive_whole_number",
      "Payment must be a positive whole number of minor units",
    );
  if (amountMinor > due)
    throw coded.failedPrecondition(
      "commerce_that_s_more_than_amount_due",
      "That's more than the amount due",
    );
  const c = inv.currency;
  const entries: LedgerEntry[] =
    how.kind === "wallet"
      ? walletPaymentEntries(inv.payerUserId, amountMinor, c)
      : how.kind === "card"
        ? cardPaymentEntries(inv.payerUserId, amountMinor, c)
        : how.kind === "manual"
          ? manualPaymentEntries(inv.payerUserId, amountMinor, c, how.method)
          : [
              ...deskPaymentEntries(inv.payerUserId, amountMinor, c, how.method),
              ...(how.roundingMinor
                ? ([
                    { account: "cash_desk", amountMinor: how.roundingMinor, currency: c },
                    { account: "adjustments", amountMinor: -how.roundingMinor, currency: c },
                  ] satisfies LedgerEntry[])
                : []),
            ];
  const r = await post(em, {
    kind:
      how.kind === "wallet"
        ? "wallet_payment"
        : how.kind === "card"
          ? "card_payment"
          : "desk_payment",
    memo:
      how.kind === "wallet"
        ? `Wallet credit · ${inv.number}`
        : how.kind === "card"
          ? `Card payment · ${inv.number}`
          : how.kind === "manual"
            ? `${how.method === "transfer" ? "Bank transfer" : "Cash"} · ${inv.number} · ${how.reference}`
            : `Desk payment (${how.method.replace("_", " ")}) · ${inv.number} · ${how.reference}`,
    entries,
    ref: { invoiceId: inv.id, orderId: inv.orderId },
    costCentre: inv.scopePath,
    allocations: how.kind === "wallet" ? how.allocations : [],
    actorUserId: actorUserId(tx.actor),
    key,
    at: tx.now,
  });
  if (r.created)
    await freezeFx(tx, {
      subject: "payment",
      subjectKey: key,
      invoiceId: inv.id,
      currency: c,
      amountMinor,
      to: reportingCurrencyOf(await loadSettings(em)),
      stripe: stripeFx,
    });
  const left = due - (r.created ? amountMinor : 0);
  inv.status = left === 0 ? "paid" : "partially_paid";
  inv.updatedAt = tx.now;
  if (left === 0) {
    inv.paidOn = tx.today;
    await settleDependents(tx, inv);
    const base = await invoiceEvent(tx, inv, "paid", 0);
    await tx.emit({
      topic: "invoice-changed",
      message: r.created ? await withPayment(em, inv, base, key, amountMinor) : base,
    });
    // A GUEST invoice (an outside hirer, V21) also says so on its own topic, once, for its caller: its payer is the
    // walk-in payer, so `invoice-changed` carries nothing the caller can use. Keyed by the order's externalRef.
    const ref = inv.orderId
      ? (await em.findOne(OrderRow, { id: inv.orderId as never }, { filters: { scope: false } }))
          ?.externalRef
      : null;
    if (ref?.startsWith("hire-quote:"))
      await tx.emit({
        topic: "guest-invoice-paid",
        message: {
          version: 1,
          dedupeKey: `guest-invoice-paid:${inv.id}`,
          tenantId: tx.tenantID,
          externalRef: ref,
          invoiceId: inv.id,
          amountMinor: inv.totalMinor,
          currency: inv.currency,
          paidAt: tx.now.toISOString(),
        },
      });
  } else if (r.created) {
    // A part payment is an event too (money audit J-L5): the finance dashboard's collections and the
    // payer's receipt follow every payment, not only the one that brings the amount due to zero.
    // Its dedupe key is this payment's own posting key, so a redelivery counts once.
    const base = await invoiceEvent(
      tx,
      inv,
      "payment_received",
      left,
      0,
      `invoice-payment_received:${key}`,
    );
    await tx.emit({
      topic: "invoice-changed",
      message: await withPayment(em, inv, base, key, amountMinor),
    });
  }
  if (r.created)
    await tx.audit({
      action: "invoice.paid",
      scopePath: inv.scopePath,
      target: { type: "invoice", id: inv.id, label: inv.number, athleteId: inv.athleteId ?? null },
      changes: [
        {
          field: "method",
          after: how.kind === "desk" || how.kind === "manual" ? how.method : how.kind,
          class: "public",
        },
        { field: "amountMinor", after: amountMinor, class: "public" },
        ...(how.kind === "desk" && how.roundingMinor
          ? [{ field: "cashRoundingMinor", after: how.roundingMinor, class: "public" as const }]
          : []),
        ...(how.kind === "desk" || how.kind === "manual"
          ? [{ field: "reference", after: how.reference, class: "internal" as const }]
          : []),
        {
          field: "status",
          before: before.total === 0 ? "issued" : "partially_paid",
          after: inv.status,
          class: "public",
        },
      ],
    });
  return { posted: r.created, due: left };
}

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/**
 * The memberships an invoice bills: its own, or — for a consolidated family invoice (spec 058
 * E.34) — every child's, from `invoice_memberships`. Ids as the entities hold them (mbr_…).
 */
export async function membershipsOfInvoice(em: EntityManager, inv: Invoice): Promise<string[]> {
  if (inv.membershipId) return [inv.membershipId];
  const rows = await em.execute<{ m: string }[]>(
    `SELECT membership_id::text AS m FROM invoice_memberships
      WHERE tenant_id = ${TENANT} AND invoice_id = ? ORDER BY line_index`,
    [fromPublicId("invoice", inv.id)],
  );
  return rows.map((r) => toPublicId("membership", r.m));
}

/** Link a family invoice's lines to the memberships they bill (line i ↔ members[i]). */
export async function linkFamilyInvoice(
  tx: Tx,
  invoiceId: string,
  members: readonly { id: string; athleteId: string }[],
) {
  for (const [i, m] of members.entries())
    await tx.em.execute(
      `INSERT INTO invoice_memberships (tenant_id, invoice_id, membership_id, athlete_id, line_index)
       VALUES (${TENANT}, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [
        fromPublicId("invoice", invoiceId),
        fromPublicId("membership", m.id),
        fromPublicId("athlete", m.athleteId),
        i,
      ],
    );
}

/**
 * Other overdue invoices billing this membership, its own or a family invoice it is a line of.
 * `paid` is the invoice being settled (its new status isn't flushed yet).
 */
async function overdueFor(em: EntityManager, membershipId: string, paid: string): Promise<number> {
  const m = fromPublicId("membership", membershipId);
  const rows = await em.execute<{ n: number }[]>(
    `SELECT COUNT(*)::int AS n FROM invoices i
      WHERE i.tenant_id = ${TENANT} AND i.status = 'overdue' AND i.id <> ?
        AND (i.membership_id = ?
             OR i.id IN (SELECT invoice_id FROM invoice_memberships
                          WHERE tenant_id = ${TENANT} AND membership_id = ?))`,
    [fromPublicId("invoice", paid), m, m],
  );
  return rows[0]?.n ?? 0;
}

/**
 * An invoice became fully paid: its order → paid, its plan → completed, a past-due membership →
 * active (each child's, on a family invoice), its session packs → credit lots.
 */
async function settleDependents(tx: Tx, inv: Invoice) {
  const { em } = tx;
  if (inv.orderId) {
    const o = await em.findOne(OrderRow, { id: inv.orderId as never });
    if (o && o.status === "pending_payment") {
      applyTransition(o, "paid", {
        at: tx.now.toISOString(),
        byUserId: actorUserId(tx.actor),
        note: null,
      });
      o.paidOn = tx.today;
    }
  }
  for (const p of await em.find(PaymentPlanRow, { invoiceId: inv.id as never, status: "active" })) {
    p.instalments = p.instalments.map((i) =>
      i.status === "paid" ? i : { ...i, status: "paid", paidOn: tx.today },
    );
    p.status = "completed";
  }
  for (const mid of await membershipsOfInvoice(em, inv)) {
    const m = await em.findOne(MembershipRow, { id: mid as never });
    // Dunning suspension is the one pause without `pausedAt` (a family / desk pause always sets it).
    const suspended = m?.status === "paused" && !m.pausedAt;
    if (m && (m.status === "past_due" || suspended)) {
      const overdue = await overdueFor(em, m.id, inv.id);
      if (overdue === 0) {
        m.status = "active";
        // Spec 058 E.40: reinstated — its allowance units are usable again (they were frozen,
        // never removed), so nothing is re-granted.
        if (suspended)
          await tx.audit({
            action: "membership.reinstated",
            scopePath: m.scopePath,
            target: { type: "membership", id: m.id, athleteId: m.athleteId, label: m.planName },
            changes: [{ field: "status", before: "paused", after: "active", class: "public" }],
            reason: `Invoice ${inv.number} paid`,
            dedupeKey: `membership.reinstated:${m.id}:${inv.id}`,
          });
      }
    }
  }
  // Spec 058 E.9: a paid session pack becomes a credit lot, once per order line.
  await grantPacksForInvoice(tx, inv);
  // D4 (billing day 1): a paid online pay-as-you-go session confirms its held booking.
  await confirmPaidPaygBooking(tx, inv);
}

/** Move an order row through the domain state machine (throws a precondition error if illegal). */
export function applyTransition(
  o: Order,
  to: string,
  change: { at: string; byUserId: string | null; note: string | null },
) {
  try {
    const next = transitionOrder(
      {
        status: o.status,
        history: o.history,
        paidOn: o.paidOn ?? null,
        fulfilledOn: o.fulfilledOn ?? null,
      } as unknown as DomainOrder,
      to as DomainOrder["status"],
      {
        at: change.at,
        byUserId: change.byUserId as DomainOrder["createdByUserId"] | null,
        note: change.note,
      },
    );
    o.status = next.status;
    o.history = next.history.map((h) => ({
      ...h,
      byUserId: h.byUserId ?? null,
      note: h.note ?? null,
    }));
    o.paidOn = next.paidOn;
    o.fulfilledOn = next.fulfilledOn;
    o.updatedAt = new Date(change.at);
  } catch (e) {
    if (e instanceof Error && e.name === "OrderTransitionError")
      throw coded.failedPrecondition("commerce_billing_not_allowed_now", e.message);
    throw e;
  }
}

// --- ZATCA ---------------------------------------------------------------------------------------

export interface ZatcaProfileJson {
  enabled: boolean;
  defaultKind: "simplified" | "standard";
  address: ZatcaAddress;
  invoicePrefix: string;
  onboarding: "not_started" | "compliance_csid" | "production_csid";
}

export async function zatcaProfile(em: EntityManager, tenantUuid: string, entityId: string) {
  const rows = await em.execute<{ profile: ZatcaProfileJson; icv: string; last_hash: string }[]>(
    `SELECT profile, icv::text AS icv, last_hash FROM zatca_profiles WHERE tenant_id = ?::uuid AND entity_id = ?`,
    [tenantUuid, fromPublicId("entity", entityId)],
  );
  return rows[0]
    ? { profile: rows[0].profile, icv: Number(rows[0].icv), lastHash: rows[0].last_hash }
    : null;
}

export function zatcaSeller(issuer: Issuer, profile: ZatcaProfileJson | null): ZatcaParty {
  return {
    name: issuer.entity?.legalName ?? "",
    vatNumber: issuer.entity?.vatNumber ?? null,
    crNumber: issuer.entity?.crNumber ?? null,
    address: profile?.address ?? null,
  };
}

/**
 * A buyer with a Saudi VAT number and a full address makes a STANDARD (B2B, cleared) tax invoice
 * (ACA-783: a school); any other document keeps the entity's default kind.
 */
export function zatcaKindFor(
  buyer: ZatcaParty | null,
  fallback: "simplified" | "standard",
): "simplified" | "standard" {
  return buyer && isZatcaB2b(buyer.vatNumber, buyer.address) ? "standard" : fallback;
}

/** A string field of a stored JSON object, or null. */
const jsonText = (o: object, k: string): string | null => {
  const v: unknown = Reflect.get(o, k);
  return typeof v === "string" && v ? v : null;
};

/** The buyer party stored on an issued document's ZATCA data, or null (a B2C document has none). */
export function zatcaBuyerOf(zatca: Record<string, unknown> | null | undefined): ZatcaParty | null {
  const b = zatca?.buyer;
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const name = jsonText(b, "name");
  if (!name) return null;
  const a: unknown = Reflect.get(b, "address");
  let address: ZatcaAddress | null = null;
  if (a && typeof a === "object" && !Array.isArray(a)) {
    const street = jsonText(a, "street");
    const buildingNumber = jsonText(a, "buildingNumber");
    const district = jsonText(a, "district");
    const city = jsonText(a, "city");
    const postalCode = jsonText(a, "postalCode");
    const country = jsonText(a, "country");
    const additionalNumber = jsonText(a, "additionalNumber");
    if (street && buildingNumber && district && city && postalCode && country)
      address = {
        street,
        buildingNumber,
        district,
        city,
        postalCode,
        country,
        ...(additionalNumber ? { additionalNumber } : {}),
      };
  }
  return { name, vatNumber: jsonText(b, "vatNumber"), crNumber: jsonText(b, "crNumber"), address };
}

/** The document a ZATCA record is built for: an invoice, or a credit note against one. */
export interface ZatcaDoc {
  kind: "invoice" | "credit_note";
  id: string;
  number: string;
  createdAt: Date;
  currency: string;
  rateBps: number;
  lines: readonly {
    description: string;
    quantity: number;
    unitMinor: number;
    discountMinor: number;
    netMinor?: number;
    taxMinor?: number;
  }[];
}

/**
 * Build the ZATCA data model (UBL fields, line VAT, QR TLV tags 1–5) and advance the entity's
 * invoice counter (ICV) and previous-invoice-hash chain. Phase 2: when the entity is onboarded
 * (production CSID) and enabled, the document is also signed, its QR carries tags 6–9 and it
 * is queued for clearance / reporting (zatca/einvoice.ts); the chain then follows the signed
 * invoice hash.
 */
async function zatcaFor(
  em: EntityManager,
  tenantUuid: string,
  issuer: Issuer,
  doc: ZatcaDoc,
  typeCode: 388 | 381,
  billingReference: { invoiceNumber: string; reason: string } | null,
  /** A business buyer (a school, ACA-783; a credit note repeats its invoice's buyer). */
  buyer: ZatcaParty | null = null,
) {
  const entityId = issuer.entity!.id;
  const found = await zatcaProfile(em, tenantUuid, entityId);
  const icv = found?.icv ?? 1;
  const data = buildZatcaInvoice({
    uuid: fromPublicId(doc.kind === "invoice" ? "invoice" : "creditNote", doc.id),
    number: doc.number,
    kind: zatcaKindFor(buyer, found?.profile.defaultKind ?? "simplified"),
    typeCode,
    issuedAt: doc.createdAt.toISOString(),
    icv,
    previousInvoiceHash: found?.lastHash ?? ZATCA_FIRST_PIH,
    currency: doc.currency,
    seller: zatcaSeller(issuer, found?.profile ?? null),
    buyer,
    billingReference,
    rateBps: doc.rateBps,
    lines: doc.lines.map((l) => ({
      name: l.description,
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      discountMinor: l.discountMinor,
      netMinor: l.netMinor,
      taxMinor: l.taxMinor,
    })),
  });
  const signed = await stamp(em, tenantUuid, found?.profile.enabled ?? false, {
    entityId,
    documentId: doc.id,
    documentKind: doc.kind,
    data,
  });
  const hash =
    signed?.invoiceHash ??
    createHash("sha256")
      .update(JSON.stringify({ ...data, qr: undefined }))
      .digest("base64");
  await em.execute(
    `INSERT INTO zatca_profiles (tenant_id, entity_id, profile, icv, last_hash, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, ?, ?, now())
     ON CONFLICT (tenant_id, entity_id) DO UPDATE SET icv = EXCLUDED.icv, last_hash = EXCLUDED.last_hash, updated_at = now()`,
    [
      fromPublicId("entity", entityId),
      JSON.stringify(
        found?.profile ?? {
          enabled: false,
          defaultKind: "simplified",
          address: {
            street: "",
            buildingNumber: "",
            district: "",
            city: "",
            postalCode: "",
            country: "SA",
          },
          invoicePrefix: "",
          onboarding: "not_started",
        },
      ),
      icv + 1,
      hash,
    ],
  );
  return {
    ...data,
    ...(signed ? { qr: signed.qr, invoiceHash: signed.invoiceHash, submission: "pending" } : {}),
    readiness: zatcaReadiness(zatcaSeller(issuer, found?.profile ?? null)),
  };
}

export { zatcaFor };
export const publicInvoice = (uuid: string) => toPublicId("invoice", uuid);
