import { formatMoney, type Money } from "@academorix/domain";

import type { HandleRecord } from "../../chat/functions/handles.function";

/*
 * The finance / front desk phase 4 tools (agent/tools/finance.ts), the pure part: overdue
 * invoices explained, unusual invoices found by plain rules (never a model's guess), and what a
 * payment-reminder confirmation is bound to. No Encore.
 *
 * Invoices are named by number and handle; the payer and athlete by first name only (a payer's
 * contact details are never read). Amounts are pre-formatted from integer minor units.
 *
 * Per-child AI consent (C9): an invoice about a child without an AI "yes" stays in the counts,
 * totals and age buckets and is listed by number, amount and age only — no athlete, team or payer
 * name (the payer names the child's family) — and its child is never in `athleteIds` (the
 * access-log line). An invoice about no child (athleteId null) is unchanged.
 */

type AddHandle = (r: HandleRecord) => string;

/** The fields of commerce's admin invoice row read here (AdminInvoiceRowWire). */
export interface AdminInvoiceLike {
  id: string;
  number: string;
  membershipId: string | null;
  athleteId: string | null;
  payerUserId: string;
  status: string;
  issuedOn: string;
  dueOn: string;
  subtotal: Money;
  total: Money;
  amountDue: Money;
  athleteName: string;
  payerName: string;
  teamName: string | null;
  remindedAt: string | null;
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);
const DAY = 86_400_000;
const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

export const daysOverdue = (dueOn: string, today: string): number =>
  Math.max(0, Math.floor((Date.parse(today) - Date.parse(dueOn)) / DAY));

/** May this invoice's names reach the model? (no child, or a child with an AI "yes") */
const nameable = (i: AdminInvoiceLike, allowed: ReadonlySet<string>) =>
  i.athleteId === null || allowed.has(i.athleteId);

const consentedIds = (list: readonly AdminInvoiceLike[], allowed: ReadonlySet<string>) =>
  list.map((i) => i.athleteId).filter((x): x is string => !!x && allowed.has(x));

const invoiceHandle = (i: AdminInvoiceLike, add: AddHandle, named: boolean) =>
  add({
    kind: "invoice",
    id: i.id,
    label: i.number,
    sub: named ? firstName(i.payerName) || null : null,
    at: i.dueOn,
    data: { number: i.number, amountDue: i.amountDue, status: i.status },
  });

/**
 * Open invoices past their due date, most overdue first (at most 25). `allowed`: the athletes with
 * an AI "yes" (aiAllowedAthletes over the invoices' athletes).
 */
export function overdueFacts(
  invoices: readonly AdminInvoiceLike[],
  today: string,
  add: AddHandle,
  allowed: ReadonlySet<string>,
) {
  const late = invoices
    .filter((i) => OPEN.has(i.status) && i.amountDue.amountMinor > 0 && i.dueOn < today)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const shown = late.slice(0, 25);
  const total = late.reduce((s, i) => s + i.amountDue.amountMinor, 0);
  const currency = late[0]?.amountDue.currency ?? null;
  const buckets = { upTo30Days: 0, from31To60Days: 0, over60Days: 0 };
  for (const i of late) {
    const d = daysOverdue(i.dueOn, today);
    if (d > 60) buckets.over60Days++;
    else if (d > 30) buckets.from31To60Days++;
    else buckets.upTo30Days++;
  }
  const mixed = late.some((i) => i.amountDue.currency !== currency);
  const withheld = shown.filter((i) => !nameable(i, allowed)).length;
  return {
    model: {
      count: late.length,
      ...(currency && !mixed ? { totalDue: formatMoney({ amountMinor: total, currency }) } : {}),
      byAge: buckets,
      ...(withheld ? { invoicesOfAthletesWithoutAiConsent: withheld } : {}),
      invoices: shown.map((i) => {
        const named = nameable(i, allowed);
        return {
          handle: invoiceHandle(i, add, named),
          number: i.number,
          payer: named ? firstName(i.payerName) || null : null,
          athlete: named ? firstName(i.athleteName) || null : null,
          team: named ? i.teamName : null,
          amountDue: formatMoney(i.amountDue),
          daysOverdue: daysOverdue(i.dueOn, today),
          remindedOn: i.remindedAt ? i.remindedAt.slice(0, 10) : null,
        };
      }),
    },
    raw: {
      count: late.length,
      totalDue: currency && !mixed ? { amountMinor: total, currency } : null,
      invoices: shown.map((i) => ({ number: i.number, amountDue: i.amountDue })),
    },
    athleteIds: consentedIds(shown, allowed),
  };
}

/** A plan's price, by membership (from commerce's memberships board). */
export interface PlanPriceLike {
  membershipId: string;
  planName: string;
  price: Money;
}

export type UnusualReason = "differs_from_plan_price" | "possible_duplicate";

/**
 * Unusual invoices by two rules, explained by the reason (never a guess):
 *
 * 1. differs from plan price: a membership invoice whose subtotal (before tax and discount) is
 *    not the plan's price in the same currency — more than 1% off either way;
 * 2. possible duplicate: two invoices that are not void for the same payer and athlete with the
 *    same total, issued within 7 days of each other (both are listed).
 */
export function unusualInvoices(
  invoices: readonly AdminInvoiceLike[],
  plans: readonly PlanPriceLike[],
): { invoice: AdminInvoiceLike; reasons: UnusualReason[]; planPrice: Money | null }[] {
  const byMembership = new Map(plans.map((p) => [p.membershipId, p]));
  const live = invoices.filter((i) => i.status !== "void" && i.status !== "voided");
  const out = new Map<
    string,
    { invoice: AdminInvoiceLike; reasons: Set<UnusualReason>; planPrice: Money | null }
  >();
  const flag = (i: AdminInvoiceLike, r: UnusualReason, planPrice: Money | null = null) => {
    const cur = out.get(i.id) ?? { invoice: i, reasons: new Set<UnusualReason>(), planPrice: null };
    cur.reasons.add(r);
    if (planPrice) cur.planPrice = planPrice;
    out.set(i.id, cur);
  };
  for (const i of live) {
    const plan = i.membershipId ? byMembership.get(i.membershipId) : undefined;
    if (!plan || plan.price.currency !== i.subtotal.currency || plan.price.amountMinor <= 0)
      continue;
    const off = Math.abs(i.subtotal.amountMinor - plan.price.amountMinor);
    if (off * 100 > plan.price.amountMinor) flag(i, "differs_from_plan_price", plan.price);
  }
  const sorted = [...live].sort((a, b) => a.issuedOn.localeCompare(b.issuedOn));
  for (let x = 0; x < sorted.length; x++)
    for (let y = x + 1; y < sorted.length; y++) {
      const a = sorted[x]!;
      const b = sorted[y]!;
      if (Date.parse(b.issuedOn) - Date.parse(a.issuedOn) > 7 * DAY) break;
      if (
        a.payerUserId === b.payerUserId &&
        a.athleteId === b.athleteId &&
        a.total.amountMinor === b.total.amountMinor &&
        a.total.currency === b.total.currency
      ) {
        flag(a, "possible_duplicate");
        flag(b, "possible_duplicate");
      }
    }
  return [...out.values()].map((v) => ({
    invoice: v.invoice,
    reasons: [...v.reasons],
    planPrice: v.planPrice,
  }));
}

/** Unusual invoices for the model (at most 20), each with its reasons. `allowed` as overdueFacts. */
export function unusualFacts(
  found: ReturnType<typeof unusualInvoices>,
  add: AddHandle,
  allowed: ReadonlySet<string>,
) {
  const shown = found.slice(0, 20);
  const withheld = shown.filter((u) => !nameable(u.invoice, allowed)).length;
  return {
    model: {
      count: found.length,
      ...(withheld ? { invoicesOfAthletesWithoutAiConsent: withheld } : {}),
      invoices: shown.map((u) => ({
        handle: invoiceHandle(u.invoice, add, nameable(u.invoice, allowed)),
        number: u.invoice.number,
        payer: nameable(u.invoice, allowed) ? firstName(u.invoice.payerName) || null : null,
        issuedOn: u.invoice.issuedOn,
        status: u.invoice.status,
        subtotal: formatMoney(u.invoice.subtotal),
        total: formatMoney(u.invoice.total),
        ...(u.planPrice ? { planPrice: formatMoney(u.planPrice) } : {}),
        reasons: u.reasons,
      })),
    },
    raw: {
      count: found.length,
      invoices: shown.map((u) => ({ number: u.invoice.number, total: u.invoice.total })),
    },
    athleteIds: consentedIds(
      shown.map((u) => u.invoice),
      allowed,
    ),
  };
}

/** Only an open invoice with something due can be reminded (commerce re-checks it). */
export const remindable = (i: Pick<AdminInvoiceLike, "status" | "amountDue">) =>
  OPEN.has(i.status) && i.amountDue.amountMinor > 0;

/** What a payment-reminder confirmation is bound to: the invoice ids, sorted. */
export const reminderSubject = (invoiceIds: readonly string[]): Record<string, unknown> => ({
  invoiceIds: [...new Set(invoiceIds)].sort(),
});

export const REMIND_MAX = 10;
