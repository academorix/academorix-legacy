import { reportCsv } from "@academorix/domain";

import type { ConnectPayoutWire } from "../actions/api-connect.action";

/*
 * Spec 058 E.41, the payout part: the connected account's recent payouts as RFC 4180 CSV for the
 * bank reconciliation. Pure: it only turns the list the caller may already read into text
 * (`reportCsv` neutralises text that looks like a formula). One row per payout; money is integer
 * MINOR units beside the payout's own currency. Provider ids, dates, status words, the failure
 * code, the bank's own reference (the trace id a bank statement shows, for matching) and amounts
 * only: no name, no bank account detail (not even the last 4).
 */

const text = (key: string, label: string) => ({ key, label, kind: "text" as const });
const num = (key: string, label: string) => ({ key, label, kind: "number" as const });

export const payoutsCsvFilename = (day: string) => `payouts-${day}.csv`;

/** The payouts as CSV, with its file name (the day it was taken) and row count. */
export function payoutsCsv(
  payouts: readonly ConnectPayoutWire[],
  day: string,
): { filename: string; csv: string; rows: number } {
  const rows = payouts.map((p) => [
    p.id,
    p.status,
    p.arrivalDate,
    p.createdAt,
    p.amount.currency,
    p.amount.amountMinor,
    p.failureCode ?? "",
    p.bankReference ?? "",
  ]);
  return {
    filename: payoutsCsvFilename(day),
    csv: reportCsv({
      currency: null,
      columns: [
        text("id", "Payout"),
        text("status", "Status"),
        text("arrivalDate", "Arrival date"),
        text("createdAt", "Created at"),
        text("currency", "Currency"),
        num("amountMinor", "Amount (minor units)"),
        text("failureCode", "Failure code"),
        text("bankReference", "Bank reference"),
      ],
      rows,
    }),
    rows: rows.length,
  };
}
