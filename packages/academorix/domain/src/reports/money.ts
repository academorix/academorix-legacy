/**
 * Money reports that are NOT the P&L: cash collection and arrears. The P&L (revenue
 * recognised on issue, net of VAT, minus costs) is finance ops' `profitAndLoss` — these
 * answer "did the money come in?" and "who owes what, for how long?".
 *
 *   invoiced   gross amount raised on the payers' receivables (invoice_issued postings)
 *   collected  receivable credits from payments — card, wallet or at the desk
 *
 * Both read the ONE double-entry ledger; refunds and credit notes are the P&L's business.
 */
import type { Id, IsoDate } from "../core/ids";
import type { Invoice } from "../billing/billing";
import type { LedgerTransaction, LedgerTxnKind } from "../commerce/ledger";

export const COLLECTION_KINDS: readonly LedgerTxnKind[] = [
  "card_payment",
  "wallet_payment",
  "desk_payment",
];

export interface RevenueMonth {
  /** `YYYY-MM`. */
  month: string;
  invoicedMinor: number;
  collectedMinor: number;
}

export interface RevenueSeries {
  currency: string;
  months: readonly RevenueMonth[];
  invoicedMinor: number;
  collectedMinor: number;
  /** collected / invoiced over the whole range (can pass 1 when old debt is paid). */
  collectionRate: number | null;
}

/** Every `YYYY-MM` from `from` to `to`, inclusive. */
export function monthsBetween(from: IsoDate, to: IsoDate): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/**
 * Invoiced vs collected per month, one currency. `include` narrows to a branch / sport
 * (the caller resolves a transaction's invoice to its athlete's team).
 */
export function revenueSeries(
  txns: readonly LedgerTransaction[],
  range: { from: IsoDate; to: IsoDate },
  currency: string,
  include: (t: LedgerTransaction) => boolean = () => true,
): RevenueSeries {
  const months = new Map(
    monthsBetween(range.from, range.to).map((m) => [m, { invoicedMinor: 0, collectedMinor: 0 }]),
  );
  for (const t of txns) {
    const day = t.at.slice(0, 10);
    if (day < range.from || day > range.to) continue;
    const bucket = months.get(day.slice(0, 7));
    if (!bucket || !include(t)) continue;
    for (const e of t.entries) {
      if (e.currency !== currency || !e.account.startsWith("receivable:")) continue;
      if (t.kind === "invoice_issued" && e.amountMinor > 0) bucket.invoicedMinor += e.amountMinor;
      else if (COLLECTION_KINDS.includes(t.kind) && e.amountMinor < 0)
        bucket.collectedMinor -= e.amountMinor;
    }
  }
  const rows = [...months.entries()].map(([month, v]) => ({ month, ...v }));
  const invoicedMinor = rows.reduce((n, r) => n + r.invoicedMinor, 0);
  const collectedMinor = rows.reduce((n, r) => n + r.collectedMinor, 0);
  return {
    currency,
    months: rows,
    invoicedMinor,
    collectedMinor,
    collectionRate: invoicedMinor > 0 ? collectedMinor / invoicedMinor : null,
  };
}

// --- arrears ageing ----------------------------------------------------------------------

export type AgeingBucket = "0_30" | "31_60" | "61_90" | "90_plus";

export const AGEING_BUCKETS: readonly {
  id: AgeingBucket;
  label: string;
  min: number;
  max: number;
}[] = [
  { id: "0_30", label: "0–30 days", min: 0, max: 30 },
  { id: "31_60", label: "31–60 days", min: 31, max: 60 },
  { id: "61_90", label: "61–90 days", min: 61, max: 90 },
  { id: "90_plus", label: "90+ days", min: 91, max: Number.POSITIVE_INFINITY },
];

export const ageingBucket = (daysOverdue: number): AgeingBucket =>
  AGEING_BUCKETS.find((b) => daysOverdue <= b.max)!.id;

export interface ArrearsLine {
  invoiceId: Id<"invoice">;
  number: string;
  payerUserId: Id<"user">;
  athleteId: Id<"athlete">;
  dueOn: IsoDate;
  daysOverdue: number;
  bucket: AgeingBucket;
  amountDueMinor: number;
}

export interface ArrearsAgeing {
  currency: string;
  asOf: IsoDate;
  buckets: readonly { id: AgeingBucket; label: string; amountMinor: number; count: number }[];
  totalMinor: number;
  /** Open but not yet due — not arrears, shown for context. */
  notYetDueMinor: number;
  lines: readonly ArrearsLine[];
}

const OPEN: ReadonlySet<Invoice["status"]> = new Set(["issued", "partially_paid", "overdue"]);

const daysBetween = (a: IsoDate, b: IsoDate) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Open invoices past their due date, by how late they are (day 0 = the due date + 1). */
export function arrearsAgeing(
  invoices: readonly Invoice[],
  asOf: IsoDate,
  currency: string,
): ArrearsAgeing {
  const lines: ArrearsLine[] = [];
  let notYetDueMinor = 0;
  for (const inv of invoices) {
    if (
      !OPEN.has(inv.status) ||
      inv.amountDue.currency !== currency ||
      inv.amountDue.amountMinor <= 0
    )
      continue;
    const late = daysBetween(inv.dueOn, asOf);
    if (late <= 0) {
      notYetDueMinor += inv.amountDue.amountMinor;
      continue;
    }
    lines.push({
      invoiceId: inv.id,
      number: inv.number,
      payerUserId: inv.payerUserId,
      athleteId: inv.athleteId,
      dueOn: inv.dueOn,
      daysOverdue: late,
      bucket: ageingBucket(late),
      amountDueMinor: inv.amountDue.amountMinor,
    });
  }
  lines.sort((a, b) => b.daysOverdue - a.daysOverdue);
  const buckets = AGEING_BUCKETS.map((b) => {
    const xs = lines.filter((l) => l.bucket === b.id);
    return {
      id: b.id,
      label: b.label,
      amountMinor: xs.reduce((n, l) => n + l.amountDueMinor, 0),
      count: xs.length,
    };
  });
  return {
    currency,
    asOf,
    buckets,
    totalMinor: buckets.reduce((n, b) => n + b.amountMinor, 0),
    notYetDueMinor,
    lines,
  };
}
