/*
 * R1-62: the pure parts of the finance screens — due dates in words, what needs attention on the
 * invoice list, the other invoices of one payer's family, and the part-payment plan of an invoice.
 * No figure is invented: every number is a sum of what the server returned.
 */

import { INVOICE_LIST_CAP, listCut } from "#components/platform/list-cut-model.ts";

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

export interface InvoiceLike {
  id: string;
  status: string;
  payerUserId: string;
  dueOn: string;
  amountDue: { amountMinor: number; currency: string };
  total: { amountMinor: number; currency: string };
}

export type DueKind = "none" | "overdue" | "today" | "tomorrow" | "soon";
export interface DueWords {
  kind: DueKind;
  /** Whole days: past due for `overdue`, to go for `soon`. */
  days: number;
}

const DAY = 86_400_000;
const utcDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Whole days from `today` to `dueOn` (negative once past due). Both are `YYYY-MM-DD`. */
export function daysUntil(dueOn: string, today: string): number {
  return Math.round((utcDay(dueOn) - utcDay(today)) / DAY);
}

/** How a due date reads on an open invoice: "3 days overdue", "due today", "due in 5 days". */
export function dueWords(dueOn: string, today: string, status: string): DueWords {
  if (!OPEN.has(status)) return { kind: "none", days: 0 };
  const d = daysUntil(dueOn, today);
  if (d < 0) return { kind: "overdue", days: -d };
  if (d === 0) return { kind: "today", days: 0 };
  if (d === 1) return { kind: "tomorrow", days: 1 };
  return { kind: "soon", days: d };
}

export interface Attention {
  overdueCount: number;
  overdueMinor: number;
  dueSoonCount: number;
  dueSoonMinor: number;
  partPaidCount: number;
  currency: string | null;
  /** The list reached the server's page size: every figure covers those rows only (N1). */
  cut: number | null;
}

/** What needs a person: overdue invoices, invoices falling due within `soonDays`, part-paid ones. */
export function invoiceAttention(
  rows: readonly InvoiceLike[],
  today: string,
  soonDays = 7,
): Attention {
  const a: Attention = {
    overdueCount: 0,
    overdueMinor: 0,
    dueSoonCount: 0,
    dueSoonMinor: 0,
    partPaidCount: 0,
    currency: rows[0]?.total.currency ?? null,
    cut: listCut(rows.length, INVOICE_LIST_CAP),
  };
  for (const r of rows) {
    if (!OPEN.has(r.status)) continue;
    const d = daysUntil(r.dueOn, today);
    if (r.status === "overdue" || d < 0) {
      a.overdueCount += 1;
      a.overdueMinor += r.amountDue.amountMinor;
    } else if (d <= soonDays) {
      a.dueSoonCount += 1;
      a.dueSoonMinor += r.amountDue.amountMinor;
    }
    if (r.status === "partially_paid") a.partPaidCount += 1;
  }
  return a;
}

export interface FamilyView<T extends InvoiceLike> {
  others: readonly T[];
  openCount: number;
  openMinor: number;
  currency: string;
  /** The list reached the server's page size: "no other invoices" and the sum cover those only (N1). */
  cut: number | null;
}

/** The other invoices of the same payer (the household), and what they still owe in all. */
export function familyOf<T extends InvoiceLike>(rows: readonly T[], invoice: T): FamilyView<T> {
  const mine = rows.filter((r) => r.payerUserId === invoice.payerUserId);
  const open = mine.filter(
    (r) => OPEN.has(r.status) && r.amountDue.currency === invoice.total.currency,
  );
  return {
    others: mine.filter((r) => r.id !== invoice.id),
    openCount: open.length,
    openMinor: open.reduce((s, r) => s + r.amountDue.amountMinor, 0),
    currency: invoice.total.currency,
    cut: listCut(rows.length, INVOICE_LIST_CAP),
  };
}

export interface PlanLike {
  id: string;
  invoiceId: string | null;
  status: string;
  instalments: readonly { n: number; status: string; dueOn: string; paidOn: string | null }[];
}

/** The live part-payment plan of an invoice (a cancelled plan is history, not the schedule). */
export function planFor<T extends PlanLike>(plans: readonly T[], invoiceId: string): T | null {
  const mine = plans.filter((p) => p.invoiceId === invoiceId);
  return mine.find((p) => p.status !== "cancelled") ?? null;
}

export interface PlanProgress {
  paid: number;
  count: number;
  overdue: number;
  nextDueOn: string | null;
}

export function planProgress(plan: PlanLike): PlanProgress {
  const left = plan.instalments.filter((i) => i.status !== "paid");
  return {
    paid: plan.instalments.length - left.length,
    count: plan.instalments.length,
    overdue: plan.instalments.filter((i) => i.status === "overdue" || i.status === "failed").length,
    nextDueOn: left.map((i) => i.dueOn).sort()[0] ?? null,
  };
}

/** Share of the total already paid, 0 to 100, whole numbers. */
export function paidPercent(totalMinor: number, dueMinor: number): number {
  if (totalMinor <= 0) return 0;
  const paid = Math.min(Math.max(totalMinor - dueMinor, 0), totalMinor);
  return Math.round((paid / totalMinor) * 100);
}

export type InvoiceActionId = "pdf" | "remind" | "record" | "credit" | "void";
export type InvoiceCost = "free" | "people" | "money" | "irreversible";

/** The drawer's actions in order of cost, only those this invoice and role allow. */
export function invoiceActionsByCost(i: {
  status: string;
  canManage: boolean;
  canRecord: boolean;
}): { id: InvoiceActionId; cost: InvoiceCost }[] {
  const open = OPEN.has(i.status);
  const out: { id: InvoiceActionId; cost: InvoiceCost }[] = [];
  if (i.canManage) out.push({ id: "pdf", cost: "free" });
  if (open && i.canManage) out.push({ id: "remind", cost: "people" });
  if (open && i.canRecord) out.push({ id: "record", cost: "money" });
  if (i.status === "partially_paid" && i.canManage) out.push({ id: "credit", cost: "money" });
  if (open && i.canManage) out.push({ id: "void", cost: "irreversible" });
  return out;
}
