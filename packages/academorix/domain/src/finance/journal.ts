import { csvCell, formatMinorPlain } from "./bank-file";

/*
 * Ledger journal export (row 2.60): one CSV line per ledger ENTRY, so an accountant can import
 * the period into any general ledger. Debit = a positive entry, credit = a negative one (the
 * ledger's sign convention); every transaction balances, so the Debit and Credit columns sum to
 * the same figure per currency and the account totals reconcile to the trial balance.
 */

export interface JournalTransaction {
  id: string;
  kind: string;
  at: string;
  /** Cost centre label (branch name or scope path); empty when none. */
  costCentre: string | null;
  /** The business record (invoice / expense / pay run / order / refund / grant id), if any. */
  reference: string | null;
  entries: readonly { account: string; amountMinor: number; currency: string }[];
}

export const JOURNAL_CSV_HEADER = [
  "Date",
  "Transaction",
  "Kind",
  "Account",
  "Debit",
  "Credit",
  "Currency",
  "Cost centre",
  "Reference",
] as const;

export function ledgerJournalCsv(txns: readonly JournalTransaction[]): {
  content: string;
  rows: number;
} {
  const lines: string[] = [JOURNAL_CSV_HEADER.join(",")];
  for (const t of txns)
    for (const e of t.entries) {
      const amount = (v: number) => (v === 0 ? "" : formatMinorPlain(v, e.currency));
      lines.push(
        [
          t.at.slice(0, 10),
          t.id,
          t.kind,
          e.account,
          amount(e.amountMinor > 0 ? e.amountMinor : 0),
          amount(e.amountMinor < 0 ? -e.amountMinor : 0),
          e.currency,
          t.costCentre ?? "",
          t.reference ?? "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
  return { content: lines.join("\r\n") + "\r\n", rows: lines.length - 1 };
}
