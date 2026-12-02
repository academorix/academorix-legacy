import { formatMoney, type Money } from "@academorix/domain";

import type { HandleRecord } from "../../chat/functions/handles.function";
import { daysOverdue, type AdminInvoiceLike } from "./finance-rule.function";
import { firstName, percentOf } from "./role-facts";

/*
 * The finance role tools (agent/tools/finance-desk.ts, ACA-2722), the pure part:
 *
 *   payment_status   one invoice's status: total, paid, due, dates, days overdue, last reminder;
 *                    the payer and athlete by first name only, and only while the invoice's child
 *                    has an AI "yes" (otherwise by number, money and dates only)
 *   revenue_summary  reports' finance figures as totals: collected, invoiced, overdue and refunds
 *                    this month against last, the on-time rate, six months and the ageing buckets.
 *                    Figures in other currencies stay apart, never converted or added
 *
 * Money is integer minor units, formatted for the model; arithmetic stays in minor units and only
 * within one currency. No payer contact, card, bank detail or payment id is ever read.
 */

type AddHandle = (r: HandleRecord) => string;

// --- payment_status -----------------------------------------------------------------------------

export const INVOICE_NOT_FOUND = "No invoice with that number: check it, or use overdue_invoices.";
export const INVOICE_NEEDED = "Name the invoice: its handle or its number.";

const normal = (n: string) => n.trim().toUpperCase().replace(/\s+/g, "");

/** The invoice with this number (case and spaces ignored), or null. */
export const invoiceByNumber = (
  invoices: readonly AdminInvoiceLike[],
  number: string,
): AdminInvoiceLike | null => invoices.find((i) => normal(i.number) === normal(number)) ?? null;

/** What has been paid: total minus what is due, in minor units, when both share a currency. */
export function paidOf(i: Pick<AdminInvoiceLike, "total" | "amountDue">): Money | null {
  if (i.total.currency !== i.amountDue.currency) return null;
  return {
    amountMinor: Math.max(0, i.total.amountMinor - i.amountDue.amountMinor),
    currency: i.total.currency,
  };
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

/** One invoice's payment status. `named`: the invoice is about no child or a consented one. */
export function paymentStatusFacts(
  i: AdminInvoiceLike,
  today: string,
  named: boolean,
  add: AddHandle,
) {
  const paid = paidOf(i);
  const late = OPEN.has(i.status) && i.amountDue.amountMinor > 0 && i.dueOn < today;
  return {
    model: {
      handle: add({
        kind: "invoice",
        id: i.id,
        label: i.number,
        sub: named ? firstName(i.payerName) || null : null,
        at: i.dueOn,
        data: { number: i.number, amountDue: i.amountDue, status: i.status },
      }),
      number: i.number,
      status: i.status,
      total: formatMoney(i.total),
      paid: paid ? formatMoney(paid) : null,
      amountDue: formatMoney(i.amountDue),
      issuedOn: i.issuedOn,
      dueOn: i.dueOn,
      daysOverdue: late ? daysOverdue(i.dueOn, today) : 0,
      remindedOn: i.remindedAt ? i.remindedAt.slice(0, 10) : null,
      ...(named
        ? {
            payer: firstName(i.payerName) || null,
            athlete: i.athleteId ? firstName(i.athleteName) || null : null,
            team: i.teamName,
          }
        : { aboutAChildWithoutAiConsent: true }),
    },
    raw: { total: i.total, paid, amountDue: i.amountDue },
    athleteIds: named && i.athleteId ? [i.athleteId] : [],
  };
}

// --- revenue_summary ----------------------------------------------------------------------------

export interface MetricLike {
  value: number | null;
  previous: number | null;
}

/** reports' FinanceStatsWire, the fields read here. */
export interface FinanceStatsLike {
  asOf: string;
  currency: string;
  collected: MetricLike;
  invoiced: MetricLike;
  overdue: MetricLike;
  onTimeRate: MetricLike;
  monthly: { month: string; invoicedMinor: number; collectedMinor: number }[];
  ageing: { id: string; label: string; amountMinor: number; count: number }[];
  refunds: { count: MetricLike; amountMinor: MetricLike };
  otherCurrencies: {
    currency: string;
    invoicedMinor: number;
    collectedMinor: number;
    overdueMinor: number;
  }[];
}

const moneyOf = (amountMinor: number | null, currency: string) =>
  amountMinor === null ? null : formatMoney({ amountMinor: Math.round(amountMinor), currency });

const moneyMetric = (m: MetricLike, currency: string) => ({
  thisMonth: moneyOf(m.value, currency),
  lastMonth: moneyOf(m.previous, currency),
});

/** The academy's revenue as totals (reports.finance decides who may read it). */
export function revenueFacts(f: FinanceStatsLike) {
  const c = f.currency;
  return {
    model: {
      asOf: f.asOf.slice(0, 10),
      currency: c,
      collected: moneyMetric(f.collected, c),
      invoiced: moneyMetric(f.invoiced, c),
      overdue: moneyMetric(f.overdue, c),
      onTimePercent: {
        thisMonth: percentOf(f.onTimeRate.value),
        lastMonth: percentOf(f.onTimeRate.previous),
      },
      refunds: {
        countThisMonth: f.refunds.count.value,
        amountThisMonth: moneyOf(f.refunds.amountMinor.value, c),
      },
      lastSixMonths: f.monthly.slice(-6).map((m) => ({
        month: m.month,
        invoiced: moneyOf(m.invoicedMinor, c),
        collected: moneyOf(m.collectedMinor, c),
      })),
      overdueByAge: f.ageing.map((b) => ({
        days: b.label,
        invoices: b.count,
        amount: moneyOf(b.amountMinor, c),
      })),
      ...(f.otherCurrencies.length
        ? {
            otherCurrenciesNotAdded: f.otherCurrencies.map((o) => ({
              currency: o.currency,
              invoiced: moneyOf(o.invoicedMinor, o.currency),
              collected: moneyOf(o.collectedMinor, o.currency),
              overdue: moneyOf(o.overdueMinor, o.currency),
            })),
          }
        : {}),
    },
    raw: {
      collected:
        f.collected.value === null ? null : { amountMinor: f.collected.value, currency: c },
      invoiced: f.invoiced.value === null ? null : { amountMinor: f.invoiced.value, currency: c },
      overdue: f.overdue.value === null ? null : { amountMinor: f.overdue.value, currency: c },
      monthly: f.monthly.slice(-6).map((m) => ({
        month: m.month,
        invoiced: { amountMinor: m.invoicedMinor, currency: c },
        collected: { amountMinor: m.collectedMinor, currency: c },
      })),
    },
  };
}
