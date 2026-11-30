/*
 * The money figures the FinanceOverview and FinanceInvoices boards draw (ACA-2646), as plain
 * functions: billed and collected for a period, what is owed now (not yet due, overdue and how old),
 * billed against collected per month, revenue by programme, shares for a bar list, and the money
 * brief's sentences. Every figure is a sum of the invoices the server returned, in one currency;
 * nothing is stored or guessed, and an invoice of another currency is left out, never converted.
 */

import { daysUntil } from "./finance-model.ts";

interface Money {
  amountMinor: number;
  currency: string;
}

export interface BilledInvoice {
  status: string;
  issuedOn: string;
  dueOn: string;
  total: Money;
  amountDue: Money;
  tax: Money;
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);
/** A draft is not billed yet and a void one is not billed at all. */
const isBilled = (status: string) => status !== "draft" && status !== "void";
const inPeriod = (iso: string, from: string, to: string) => {
  const d = iso.slice(0, 10);
  return d >= from && d <= to;
};
/** What has come in on one invoice: the total less what is still due, never below nothing. */
const paidOn = (r: BilledInvoice) =>
  Math.min(Math.max(r.total.amountMinor - r.amountDue.amountMinor, 0), r.total.amountMinor);

/** Past due and still owed: the server's overdue status, or an open invoice whose due day has gone. */
export function isOverdue(r: Pick<BilledInvoice, "status" | "dueOn">, today: string): boolean {
  return OPEN.has(r.status) && (r.status === "overdue" || daysUntil(r.dueOn, today) < 0);
}

/** Still owed and not yet due. */
export function isOpenNotDue(r: Pick<BilledInvoice, "status" | "dueOn">, today: string): boolean {
  return OPEN.has(r.status) && !isOverdue(r, today);
}

export interface PeriodBilling {
  /** Invoices issued in the period (not drafts or voids). */
  count: number;
  billedMinor: number;
  collectedMinor: number;
  /** Collected over billed, 0 to 1; null when nothing was billed. */
  share: number | null;
}

/** Billed and collected on the invoices issued between `from` and `to` (both `YYYY-MM-DD`). */
export function periodBilling(
  rows: readonly BilledInvoice[],
  p: { from: string; to: string; currency: string },
): PeriodBilling {
  const mine = rows.filter(
    (r) =>
      isBilled(r.status) && r.total.currency === p.currency && inPeriod(r.issuedOn, p.from, p.to),
  );
  const billedMinor = mine.reduce((s, r) => s + r.total.amountMinor, 0);
  const collectedMinor = mine.reduce((s, r) => s + paidOn(r), 0);
  return {
    count: mine.length,
    billedMinor,
    collectedMinor,
    share: billedMinor > 0 ? collectedMinor / billedMinor : null,
  };
}

export interface OwedNow {
  notDueCount: number;
  notDueMinor: number;
  overdueCount: number;
  overdueMinor: number;
  /** Days past due of the oldest overdue invoice; 0 when none is overdue. */
  oldestDays: number;
}

/** What families owe today: not yet due, and overdue with the oldest one's age. */
export function owedNow(rows: readonly BilledInvoice[], today: string, currency: string): OwedNow {
  const o: OwedNow = {
    notDueCount: 0,
    notDueMinor: 0,
    overdueCount: 0,
    overdueMinor: 0,
    oldestDays: 0,
  };
  for (const r of rows) {
    if (r.amountDue.currency !== currency || !OPEN.has(r.status)) continue;
    if (isOverdue(r, today)) {
      o.overdueCount += 1;
      o.overdueMinor += r.amountDue.amountMinor;
      o.oldestDays = Math.max(o.oldestDays, -daysUntil(r.dueOn, today));
    } else {
      o.notDueCount += 1;
      o.notDueMinor += r.amountDue.amountMinor;
    }
  }
  return o;
}

export type AgeBucketId = "week" | "month" | "twoMonths" | "older";
export interface AgeBucket {
  id: AgeBucketId;
  count: number;
  minor: number;
}

/** The board's four ages of overdue money: 1 to 7 days, 8 to 30, 31 to 60, over 60. */
export function overdueByAge(
  rows: readonly BilledInvoice[],
  today: string,
  currency: string,
): { buckets: AgeBucket[]; count: number; minor: number } {
  const buckets: AgeBucket[] = [
    { id: "week", count: 0, minor: 0 },
    { id: "month", count: 0, minor: 0 },
    { id: "twoMonths", count: 0, minor: 0 },
    { id: "older", count: 0, minor: 0 },
  ];
  let count = 0;
  let minor = 0;
  for (const r of rows) {
    if (r.amountDue.currency !== currency || !isOverdue(r, today)) continue;
    // The server may call an invoice overdue on its due day: that is the first day.
    const days = Math.max(-daysUntil(r.dueOn, today), 1);
    const b = buckets[days <= 7 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : 3];
    if (!b) continue;
    b.count += 1;
    b.minor += r.amountDue.amountMinor;
    count += 1;
    minor += r.amountDue.amountMinor;
  }
  return { buckets, count, minor };
}

/** Billed against collected per issue month (`YYYY-MM`), in the order the months are given. */
export function billedByMonth(
  rows: readonly BilledInvoice[],
  months: readonly string[],
  currency: string,
): { month: string; billedMinor: number; collectedMinor: number }[] {
  return months.map((month) => {
    const mine = rows.filter(
      (r) => isBilled(r.status) && r.total.currency === currency && r.issuedOn.startsWith(month),
    );
    return {
      month,
      billedMinor: mine.reduce((s, r) => s + r.total.amountMinor, 0),
      collectedMinor: mine.reduce((s, r) => s + paidOn(r), 0),
    };
  });
}

export interface ShareLine<K> {
  key: K;
  minor: number;
  /** This line over the sum of every line, 0 to 1 (0 when the sum is nothing). */
  share: number;
}

/** Lines as shares of their sum, the largest first; the unattributed line (key null) last. */
export function shares<K>(
  lines: readonly { key: K | null; minor: number }[],
): ShareLine<K | null>[] {
  const sum = lines.reduce((s, l) => s + Math.max(l.minor, 0), 0);
  return lines
    .map((l) => ({ key: l.key, minor: l.minor, share: sum > 0 ? Math.max(l.minor, 0) / sum : 0 }))
    .sort((a, b) => (a.key === null ? 1 : b.key === null ? -1 : b.minor - a.minor));
}

/**
 * Revenue by programme for the invoices issued in the period: each invoice's total net of VAT
 * (discounts are already off the total), under the programme `programmeOf` names for it (null:
 * not attributed to a programme).
 */
export function revenueByProgramme<R extends BilledInvoice, K extends string>(
  rows: readonly R[],
  p: { from: string; to: string; currency: string },
  programmeOf: (r: R) => K | null,
): ShareLine<K | null>[] {
  const sums = new Map<K | null, number>();
  for (const r of rows) {
    if (!isBilled(r.status) || r.total.currency !== p.currency) continue;
    if (!inPeriod(r.issuedOn, p.from, p.to)) continue;
    const key = programmeOf(r);
    sums.set(key, (sums.get(key) ?? 0) + r.total.amountMinor - r.tax.amountMinor);
  }
  return shares([...sums.entries()].map(([key, minor]) => ({ key, minor })));
}

/**
 * The sport a team name stands for, from the academy's teams. A name two teams of different
 * sports share stands for neither (null), so revenue is never put under the wrong programme.
 */
export function sportByTeamName<S extends string>(
  teams: readonly { name: string; sportKey: S }[],
): (name: string | null | undefined) => S | null {
  const seen = new Map<string, S | null>();
  for (const t of teams) {
    const before = seen.get(t.name);
    seen.set(t.name, before === undefined || before === t.sportKey ? t.sportKey : null);
  }
  return (name) => (name ? (seen.get(name) ?? null) : null);
}

/** One sentence of the money brief: a catalog key and its values (the screen translates it). */
export interface MoneyBriefLine {
  key:
    | "console.finance.overview.brief.collected"
    | "console.finance.overview.brief.nothingBilled"
    | "console.finance.overview.brief.overdue"
    | "console.finance.overview.brief.overdueNone"
    | "console.finance.overview.brief.profit"
    | "console.finance.overview.brief.loss"
    | "console.finance.overview.brief.nothingYet";
  values: Record<string, string | number>;
}

/** The figures the brief reads, already written in the person's formats where they are words. */
export interface MoneyBriefInput {
  /** "78%"; null when nothing was billed in the period. */
  collectedShare: string | null;
  notDue: string;
  overdue: { count: number; amount: string } | null;
  profit: { negative: boolean; amount: string } | null;
}

/**
 * The money brief (FinanceOverview): how much of what was billed is in and what is not due yet,
 * then what is overdue, then the profit. Figures only: no family or child is ever named.
 */
export function moneyBriefLines(input: MoneyBriefInput): MoneyBriefLine[] {
  const lines: MoneyBriefLine[] = [];
  if (input.collectedShare !== null)
    lines.push({
      key: "console.finance.overview.brief.collected",
      values: { share: input.collectedShare, notDue: input.notDue },
    });
  else lines.push({ key: "console.finance.overview.brief.nothingBilled", values: {} });
  if (input.overdue)
    lines.push(
      input.overdue.count > 0
        ? {
            key: "console.finance.overview.brief.overdue",
            values: { amount: input.overdue.amount, count: input.overdue.count },
          }
        : { key: "console.finance.overview.brief.overdueNone", values: {} },
    );
  if (input.profit)
    lines.push({
      key: input.profit.negative
        ? "console.finance.overview.brief.loss"
        : "console.finance.overview.brief.profit",
      values: { amount: input.profit.amount },
    });
  const said = lines.some((l) => l.key !== "console.finance.overview.brief.nothingBilled");
  return said ? lines : [{ key: "console.finance.overview.brief.nothingYet", values: {} }];
}
