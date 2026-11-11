import { isWithin, ledgerJournalCsv } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";
import { commerce, tenancy } from "~encore/clients";

import { can, tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { recordAudit } from "./audit-publish";
import type { PayrollExportFileWire } from "./wire";

/*
 * `GET /finance/ledger/export?from&to&format=csv` (row 2.60) — the ledger journal for a period:
 * one row per ledger entry (date, transaction, kind, account, debit, credit, currency, cost
 * centre, reference) from commerce's ledger, read through its internal API. `reports.finance`
 * or `finance.manage`. Built in memory and returned, never stored; the audit records the period
 * and row count only.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** One internal read; the period is paged through in (at, id) order. */
const PAGE = 2_000;
/** A period this large is refused, never truncated. */
const MAX_TXNS = 50_000;

const nextDay = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export const exportLedgerJournal = api(
  { expose: true, auth: true, method: "GET", path: "/finance/ledger/export" },
  async (req: {
    from: Query<"from">;
    to: Query<"to">;
    format?: Query<"format">;
  }): Promise<PayrollExportFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "reports.finance", null) && !can(a, "finance.manage", null))
        throw coded.permissionDenied(
          "finance_missing_permission_reports_finance",
          "missing permission reports.finance",
        );
      if ((req.format ?? "csv") !== "csv")
        throw coded.invalidArgument("finance_format_is_csv", "format is csv");
      if (!DAY.test(req.from) || !DAY.test(req.to) || req.from > req.to)
        throw coded.invalidArgument("finance_pick_valid_period", "Pick a valid period");
      const ctx = await tenancy.context();
      const range = { from: `${req.from}T00:00:00Z`, to: `${nextDay(req.to)}T00:00:00Z` };
      let page = (await commerce.ledgerTransactions({ ...range, limit: PAGE })).transactions;
      const txns = [...page];
      while (page.length === PAGE) {
        // shortcut: refuse past 50k transactions (built in memory); a queued export (row 20.14) would lift it.
        if (txns.length > MAX_TXNS)
          throw coded.failedPrecondition(
            "finance_too_many_transactions_pick_shorter_period",
            "Too many transactions — pick a shorter period",
          );
        const last = page[page.length - 1]!;
        page = (
          await commerce.ledgerTransactions({
            ...range,
            limit: PAGE,
            afterAt: last.at,
            afterId: last.id,
          })
        ).transactions;
        txns.push(...page);
      }
      if (txns.length > MAX_TXNS)
        throw coded.failedPrecondition(
          "finance_too_many_transactions_pick_shorter_period",
          "Too many transactions — pick a shorter period",
        );
      const ledger = { transactions: txns };
      const branches = ctx.scopes
        .filter((s) => s.type === "branch")
        .sort((x, y) => y.path.length - x.path.length);
      const costCentre = (path: string | null) =>
        path ? (branches.find((b) => isWithin(path, b.path))?.name ?? path) : null;
      const { content, rows } = ledgerJournalCsv(
        ledger.transactions.map((t) => ({
          id: t.id,
          kind: t.kind,
          at: t.at,
          costCentre: costCentre(t.costCentre),
          reference:
            t.invoiceId ?? t.expenseId ?? t.payRunId ?? t.orderId ?? t.refundId ?? t.grantId,
          entries: t.entries,
        })),
      );
      const filename = `ledger-${req.from}-to-${req.to}.csv`;
      // Who exported which period and how many rows — never the figures.
      await recordAudit(a, a.tenantID, {
        action: "ledger.exported",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "unknown",
        target: { type: "ledger", id: a.tenantID, label: filename },
        changes: [
          { field: "from", after: req.from, class: "public" },
          { field: "to", after: req.to, class: "public" },
          { field: "rows", after: rows, class: "public" },
        ],
      });
      return { filename, contentType: "text/csv", content };
    }),
);
