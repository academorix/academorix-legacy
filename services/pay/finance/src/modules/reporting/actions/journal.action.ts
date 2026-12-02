import { isWithin, ledgerJournalCsv, type QueuedJob } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";
import { commerce, identity, tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import {
  contentKey,
  JobFailure,
  queueJob,
  storeExportFile,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { exportFiles, jobs } from "../functions/job-ports.function";
import { requireEnrolledSecondFactor } from "#lib/step-up";
import { recordAudit } from "../../finance/functions/audit-publish.function";
import { jobInputs } from "./job-inputs.action";
import { financeJobRequested } from "../../../infra/topics";
import type { Caller } from "../../finance/actions/op.action";
import { gate } from "../../finance/functions/gate.function";

/*
 * `GET /finance/ledger/export?from&to&format=csv` (row 2.60) — the ledger journal for a period:
 * one row per ledger entry (date, transaction, kind, account, debit, credit, currency, cost
 * centre, reference) from commerce's ledger, read through its internal API. `reports.finance`
 * or `finance.manage`. Row 20.14: a background job — the request answers the job at once;
 * finance's worker (`jobs.ts`) reads the period, builds the file as the same member and stores
 * it in platform/files (theirs alone, removed after one day). The audit records the period and
 * row count only.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** One internal read; the period is paged through in (at, id) order. */
const PAGE = 2_000;
/** A period this large is refused, never truncated (the file is built in the worker's memory). */
const MAX_TXNS = 100_000;

const nextDay = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function checkLedgerExport(a: Caller, from: string, to: string) {
  if (!can(a, "reports.finance", null) && !can(a, "finance.manage", null))
    throw coded.permissionDenied(
      "finance_missing_permission_reports_finance",
      "missing permission reports.finance",
    );
  if (!DAY.test(from) || !DAY.test(to) || from > to)
    throw coded.invalidArgument("finance_pick_valid_period", "Pick a valid period");
}

export const exportLedgerJournal = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/ledger/export" },
  async (req: {
    from: Query<"from">;
    to: Query<"to">;
    format?: Query<"format">;
  }): Promise<QueuedJob> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      if ((req.format ?? "csv") !== "csv")
        throw coded.invalidArgument("finance_format_is_csv", "format is csv");
      checkLedgerExport(a, req.from, req.to);
      // Row 20.7: an export needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      return {
        jobId: await queueJob({
          jobs,
          store: jobInputs,
          actor: a,
          kind: "export",
          label: `Ledger journal ${req.from} to ${req.to}`,
          total: null,
          link: null,
          service: "finance",
          // V3: the same period for the same member is one job at a time.
          dedupeKey: `exportLedgerJournal:${contentKey(a.userID, req.from, req.to)}`,
          op: "exportLedgerJournal",
          input: { from: req.from, to: req.to },
          publish: (m) => financeJobRequested.publish(m),
        }),
      };
    }),
);

/** The background run of a queued ledger export (`jobs.ts`), as the member who started it. */
export async function runLedgerExport(
  a: Caller,
  jobId: string,
  input: { from: string; to: string },
  progress: JobProgress,
): Promise<JobOutcome> {
  // Checked again: the member's role may have changed since the request.
  checkLedgerExport(a, input.from, input.to);
  const ctx = await tenancy.context();
  const range = { from: `${input.from}T00:00:00Z`, to: `${nextDay(input.to)}T00:00:00Z` };
  let page = (await commerce.ledgerTransactions({ ...range, limit: PAGE })).transactions;
  const txns = [...page];
  while (page.length === PAGE) {
    // Built in memory on the worker: a period this large is refused, never truncated.
    if (txns.length > MAX_TXNS)
      throw new JobFailure("Too many transactions. Pick a shorter period.");
    // Transactions read so far (the total isn't known until the last page).
    await progress.report(txns.length, "reading");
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
  if (txns.length > MAX_TXNS) throw new JobFailure("Too many transactions. Pick a shorter period.");
  const branches = ctx.scopes
    .filter((s) => s.type === "branch")
    .sort((x, y) => y.path.length - x.path.length);
  const costCentre = (path: string | null) =>
    path ? (branches.find((b) => isWithin(path, b.path))?.name ?? path) : null;
  const { content, rows } = ledgerJournalCsv(
    txns.map((t) => ({
      id: t.id,
      kind: t.kind,
      at: t.at,
      costCentre: costCentre(t.costCentre),
      reference: t.invoiceId ?? t.expenseId ?? t.payRunId ?? t.orderId ?? t.refundId ?? t.grantId,
      entries: t.entries,
    })),
  );
  const filename = `ledger-${input.from}-to-${input.to}.csv`;
  // V2: a resumed export finishes with the file an earlier attempt already stored.
  const fileId = await storeExportFile(
    exportFiles,
    jobId,
    { filename, contentType: "text/csv", content },
    progress,
  );
  // Who exported which period and how many rows — never the figures.
  await recordAudit(a, a.tenantID, {
    action: "ledger.exported",
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "unknown",
    target: { type: "ledger", id: a.tenantID, label: filename },
    changes: [
      { field: "from", after: input.from, class: "public" },
      { field: "to", after: input.to, class: "public" },
      { field: "rows", after: rows, class: "public" },
    ],
  });
  return { fileId };
}
