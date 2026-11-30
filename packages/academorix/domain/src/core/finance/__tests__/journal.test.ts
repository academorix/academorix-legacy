import { describe, expect, it } from "vitest";

import { trialBalance } from "../../commerce/ledger";
import { ledgerJournalCsv, type JournalTransaction } from "../journal";

const txns: JournalTransaction[] = [
  {
    id: "ltx_1",
    kind: "invoice_issued",
    at: "2026-10-01T09:00:00.000Z",
    costCentre: "Marina",
    reference: "inv_1",
    entries: [
      { account: "receivable:usr_1", amountMinor: 105_00, currency: "AED" },
      { account: "revenue", amountMinor: -100_00, currency: "AED" },
      { account: "vat", amountMinor: -5_00, currency: "AED" },
    ],
  },
  {
    id: "ltx_2",
    kind: "expense_accrued",
    at: "2026-10-02T10:00:00.000Z",
    costCentre: null,
    reference: "=cmd()",
    entries: [
      { account: "expense:rent", amountMinor: 2_000_00, currency: "AED" },
      { account: "payable:ven_1", amountMinor: -2_000_00, currency: "AED" },
    ],
  },
];

const HEADER = "Date,Transaction,Kind,Account,Debit,Credit,Currency,Cost centre,Reference";
const minor = (s: string | undefined) => (s ? Math.round(Number(s) * 100) : 0);

describe("ledgerJournalCsv", () => {
  it("writes one row per entry with debit / credit split by sign", () => {
    const { content, rows } = ledgerJournalCsv(txns);
    const lines = content.trimEnd().split("\r\n");
    expect(rows).toBe(5);
    expect(lines[0]).toBe(HEADER);
    expect(lines[1]).toBe(
      "2026-10-01,ltx_1,invoice_issued,receivable:usr_1,105.00,,AED,Marina,inv_1",
    );
    expect(lines[2]).toBe("2026-10-01,ltx_1,invoice_issued,revenue,,100.00,AED,Marina,inv_1");
  });

  it("debits equal credits (reconciles to a zero-sum trial balance)", () => {
    const cols = ledgerJournalCsv(txns)
      .content.trimEnd()
      .split("\r\n")
      .slice(1)
      .map((l) => l.split(","));
    const debit = cols.reduce((s, c) => s + minor(c[4]), 0);
    const credit = cols.reduce((s, c) => s + minor(c[5]), 0);
    expect(debit).toBe(credit);
    expect(debit).toBe(2_105_00);
  });

  it("account totals reconcile to the trial balance", () => {
    const net = new Map<string, number>();
    for (const c of ledgerJournalCsv(txns)
      .content.trimEnd()
      .split("\r\n")
      .slice(1)
      .map((l) => l.split(",")))
      net.set(c[3]!, (net.get(c[3]!) ?? 0) + minor(c[4]) - minor(c[5]));
    // trialBalance reads entries only.
    const tb = trialBalance(txns as unknown as Parameters<typeof trialBalance>[0]);
    expect(Object.fromEntries(net)).toEqual(Object.fromEntries(tb));
  });

  it("neutralises spreadsheet formulas and handles an empty period", () => {
    expect(ledgerJournalCsv(txns).content).toContain(",'=cmd()");
    expect(ledgerJournalCsv([])).toEqual({ content: `${HEADER}\r\n`, rows: 0 });
  });
});
