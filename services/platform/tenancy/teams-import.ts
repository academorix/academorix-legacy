import {
  importFailureSummary,
  runsInBackground,
  sport,
  validateTeamImport,
  type SportKey,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { notifications, tenancy } from "~encore/clients";

import { can, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  JobFailure,
  queueJob,
  runInline,
  runQueuedJob,
  type JobOutcome,
  type JobProgress,
} from "../../lib/queued-jobs";
import { idempotencyStore, jobInputs } from "./cache";
import { checkTeamInput, loadAcademy, saveTeamAs } from "./console";
import { tenancyJobRequested } from "./events";
import { getOrm } from "./orm";

/*
 * `POST /tenancy/teams/import` (row 12.28) — the team CSV behind the console's ImportDrawer.
 * Dry run = the per-row report (`validateTeamImport` against the branches the caller may
 * create teams in, the academy's enabled sports and its existing teams); a commit creates every
 * valid row through the same path as "New team". The whole commit is idempotent on its key, and
 * a retry after a partial failure is safe too: rows already created now read as duplicates.
 * A commit is a background job (row 20.14; `lib/queued-jobs.ts`): a small file finishes inside
 * the request; a larger one is queued, runs on the worker below as the same member and reports
 * progress in the notification centre.
 */

const MAX_CSV_BYTES = 500_000;

interface ImportTeamsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface TeamImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
}

export interface TeamImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: TeamImportRowWire[];
  /** Public team ids a commit created inside the request (empty on a dry run or when queued). */
  created: string[];
  /** The commit's background job (row 20.14), to follow in the notification centre; null on a dry run. */
  jobId: string | null;
  /** True when the commit runs in the background: `created` is empty and the job reports the rest. */
  queued: boolean;
}

/** The teams page: where an import's rows end up. */
const IMPORT_LINK = "/teams";
const IMPORT_LABEL = "Team import";

type Caller = ReturnType<typeof tenantCaller>;

/** The per-row report against the branches the caller may create teams in. */
async function teamImportReport(a: Caller, csv: string) {
  const x = await withTenant(await getOrm(), a, (em) => loadAcademy(em, a.tenantID));
  const branches = x.branches.filter(
    (b) => can(a, "teams.create", b.path) || can(a, "structure.edit", b.path),
  );
  if (!branches.length) throw APIError.permissionDenied("missing permission teams.create");
  return validateTeamImport(csv, {
    branches,
    sports: x.tenantSports
      .filter((s) => s.enabled)
      .map((s) => ({ key: s.sportKey, name: sport(s.sportKey as SportKey).name })),
    existing: x.teams.map((t) => ({ branchScopeId: t.branchScopeId, name: t.name })),
  });
}

type TeamReport = Awaited<ReturnType<typeof teamImportReport>>;

/**
 * Create every valid row through the same path as "New team", reporting progress. A row that
 * fails stops the import with a summary (the line, why, how many were created); each row carries
 * its own idempotency key, so importing the file again skips what already exists.
 */
async function commitTeamImport(
  a: Caller,
  report: TeamReport,
  idempotencyKey: string,
  progress: JobProgress,
): Promise<string[]> {
  const created: string[] = [];
  for (const r of report.rows) {
    if (!r.row) continue;
    try {
      const input = { ...r.row, seasonId: null, coaches: [] };
      checkTeamInput(input);
      const team = await saveTeamAs(a, input, `${idempotencyKey}:${r.line}`);
      created.push(team.id);
    } catch (e) {
      throw new JobFailure(
        importFailureSummary({
          line: r.line,
          reason: e instanceof APIError ? e.message : "this row could not be saved",
          done: created.length,
          total: report.valid,
        }),
      );
    }
    await progress.report(created.length);
  }
  return created;
}

/** The background run of a queued team import (`jobs.ts`), as the member who started it. */
export async function runTeamImportJob(
  a: Caller,
  input: { csv: string; idempotencyKey: string },
  progress: JobProgress,
): Promise<JobOutcome> {
  // Validated again: the structure may have changed between the request and the run.
  const report = await teamImportReport(a, input.csv);
  if (report.fileErrors.length) throw new JobFailure(report.fileErrors[0]!);
  if (!report.valid) throw new JobFailure("No valid rows to import");
  await commitTeamImport(a, report, input.idempotencyKey, progress);
  return { link: IMPORT_LINK };
}

export const importTeams = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/teams/import" },
  async (req: ImportTeamsRequest): Promise<TeamImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.csv.length > MAX_CSV_BYTES)
        throw APIError.invalidArgument("the file is too large (500 KB max)");
      const run = async (): Promise<TeamImportResultWire> => {
        const report = await teamImportReport(a, req.csv);
        const wire = {
          total: report.total,
          valid: report.valid,
          invalid: report.invalid,
          fileErrors: [...report.fileErrors],
          ignoredColumns: [...report.ignoredColumns],
          rows: report.rows.map((r) => ({
            line: r.line,
            raw: r.raw as Record<string, string>,
            errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
          })),
        };
        if (req.dryRun) return { ...wire, dryRun: true, created: [], jobId: null, queued: false };
        if (report.fileErrors.length) throw APIError.failedPrecondition(report.fileErrors[0]!);
        if (!report.valid) throw APIError.failedPrecondition("No valid rows to import");
        if (runsInBackground(report.valid)) {
          const jobId = await queueJob({
            jobs: notifications,
            store: jobInputs,
            actor: a,
            kind: "import",
            label: IMPORT_LABEL,
            total: report.valid,
            link: IMPORT_LINK,
            op: "importTeams",
            input: { csv: req.csv, idempotencyKey: req.idempotencyKey },
            publish: (m) => tenancyJobRequested.publish(m),
          });
          return { ...wire, dryRun: false, created: [], jobId, queued: true };
        }
        const { jobId, value: created } = await runInline(
          notifications,
          { kind: "import", label: IMPORT_LABEL, total: report.valid, link: IMPORT_LINK },
          (progress) => commitTeamImport(a, report, req.idempotencyKey, progress),
        );
        return { ...wire, dryRun: false, created, jobId, queued: false };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            { tenant: a.tenantID, op: "importTeams", key: req.idempotencyKey },
            run,
          );
    }),
);

/** Run one queued tenancy job as its starter. Internal: only tenancy's own worker calls it. */
export const runTenancyJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/jobs/run" },
  async (req: { jobId: string }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs: notifications,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        handlers: {
          importTeams: (body, progress) => runTeamImportJob(a, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(tenancyJobRequested, "tenancy-jobs", {
  handler: async (msg) => {
    await tenancy.runTenancyJob({ jobId: msg.jobId }, { authData: msg.actor });
  },
  // Never retried blindly: a redelivery finds the input claimed and returns; a lost worker
  // shows as a failed (stale) job the member retries (rows already created read as duplicates).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
