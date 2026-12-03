import {
  businessTypeOf,
  runsInBackground,
  STAFF_IMPORT_ROLES,
  validateStaffImport,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { iam, tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, rowFailureReason } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireStepUpFor } from "#lib/step-up-policy";
import { readStoredAuthData } from "#lib/stored-auth-data";
import {
  contentKey,
  failOnRunProblems,
  JobFailure,
  queueJob,
  resumeQueuedJob,
  rowRun,
  runInline,
  runQueuedJob,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { backgroundJobResume } from "../../../../../notifications/src/infra/topics";
import { jobs } from "../functions/job-ports.function";
import { idempotencyStore } from "../../../infra/cache";
import { jobInputs } from "./job-inputs.action";
import { iamJobRequested } from "../../grants/events/events.event";
import { stepUpReaders } from "../../grants/services/step-up-readers.service";
import { staffImportAct } from "../../grants/functions/step-up-role-act.function";
import { assertInviteRoom, escalationsOf, inviteStaffAs } from "./invites.action";
import { getOrm } from "../../../database/orm";

/*
 * `POST /iam/invites/import` (row 12.28) — the staff CSV behind the console's ImportDrawer: one
 * invite per row. Dry run = the per-row report (`validateStaffImport` against the roles the
 * academy's business type grants and the addresses that already hold an open invite) plus a
 * file error when the plan has no room for that many staff logins; a commit sends every valid
 * row through the same path as "Invite staff". The whole commit is idempotent on its key, and a
 * retry after a partial failure is safe too: rows already invited now read as open invites.
 * A commit is a background job (row 20.14; `platform/service-kit/queued-jobs.ts`): a small file finishes inside
 * the request; a larger one is queued, runs on the worker below as the same member and reports
 * progress in the notification centre. V2 / V3: a queued import that loses its worker carries on
 * from its last row; the same file is refused while it is already importing, and one staff import
 * runs at a time in an academy (`job_already_running` / `job_scope_locked`).
 */

const MAX_CSV_BYTES = 200_000;

interface ImportStaffInvitesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface StaffImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
}

export interface StaffImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: StaffImportRowWire[];
  /** Public invite ids a commit created inside the request (empty on a dry run or when queued). */
  created: string[];
  /** Rows not created, each with a reason safe to show (empty on a dry run or when queued). */
  failed: { line: number; reason: string }[];
  /** The commit's background job (row 20.14), to follow in the notification centre; null on a dry run. */
  jobId: string | null;
  /** True when the commit runs in the background: `created` is empty and the job reports the rest. */
  queued: boolean;
}

/** The staff page: where an import's invites end up. */
const IMPORT_LINK = "/staff";
const IMPORT_LABEL = "Staff import";

type Caller = ReturnType<typeof tenantCaller>;

/** The per-row report (roles the caller may give, open invites) and the plan-room error. */
async function staffImportReport(a: Caller, csv: string) {
  const root = await tenancy.rootScope();
  requirePermission(a, "iam.grants.manage", root.path);
  const profile = (await tenancy.academyProfile({ tenantId: a.tenantID })).academy;
  const allowed = businessTypeOf(profile?.businessType ?? "academy").defaultRoles;
  // Only roles the caller may give: one with a restricted permission they don't hold
  // (medical staff) is not offered, so no row fails half-way through a commit.
  const roles = STAFF_IMPORT_ROLES.filter(
    (r) =>
      // A branch manager needs a branch: invited one by one, not from a file.
      r !== "branch_manager" && allowed.includes(r) && escalationsOf(a, r, root).length === 0,
  );
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  return withTenant(await getOrm(), a, async (em) => {
    const open = await em.execute<{ email: string }[]>(
      `SELECT email FROM staff_invites
        WHERE tenant_id = ?::uuid AND status = 'pending' AND expires_at > now()`,
      [tenantUuid],
    );
    const r = validateStaffImport(csv, {
      roles,
      openInvites: open.map((x) => x.email),
    });
    // The plan-limit sentence ("Your plan includes 3 staff logins …") as a file error.
    const room = r.valid
      ? await assertInviteRoom(em, tenantUuid, r.valid).then(
          () => null,
          (e: unknown) => (e instanceof Error ? e.message : String(e)),
        )
      : null;
    return { report: r, fileErrors: [...r.fileErrors, ...(room ? [room] : [])] };
  });
}

type StaffReport = Awaited<ReturnType<typeof staffImportReport>>["report"];

/**
 * Send every valid row through the same path as "Invite staff", reporting progress. Each row
 * stands alone: one that fails is reported with its line and the rest still run; an open invite
 * for the address reads as a duplicate on a retry.
 */
async function commitStaffImport(
  a: Caller,
  report: StaffReport,
  idempotencyKey: string,
  progress: JobProgress,
  rows = rowRun(progress, report.valid),
): Promise<{ created: string[]; failed: { line: number; reason: string }[] }> {
  const created: string[] = [];
  const failed: { line: number; reason: string }[] = [];
  for (const r of report.rows) {
    // V2: rows an earlier attempt of this job finished are skipped on a resume.
    if (rows.run.finishedEarlier(r.line, r.row !== null)) continue;
    if (!r.row) continue;
    await rows.step(rows.run.begin(r.line), false);
    let problem: string | null = null;
    try {
      const invite = await inviteStaffAs(
        a,
        { email: r.row.email, name: r.row.name, role: r.row.role },
        `${idempotencyKey}:${r.line}`,
      );
      created.push(invite.id);
    } catch (e) {
      problem = rowFailureReason(e, "importStaffInvites row");
      failed.push({ line: r.line, reason: problem });
    }
    await rows.step(
      problem === null ? rows.run.imported(r.line) : rows.run.problem(r.line, problem),
    );
  }
  return { created, failed };
}

/** V3: the same file is one job at a time; one staff import runs at a time per academy. */
const importKeys = (csv: string) => ({
  dedupeKey: `importStaffInvites:${contentKey(csv)}`,
  lockKey: "importStaffInvites",
});

/** The background run of a queued staff import, as the member who started it. */
export async function runStaffImportJob(
  a: Caller,
  input: { csv: string; idempotencyKey: string },
  progress: JobProgress,
): Promise<JobOutcome> {
  // Validated (and the permission checked) again: invites and the plan may have changed.
  const { report, fileErrors } = await staffImportReport(a, input.csv);
  if (fileErrors.length) throw new JobFailure(fileErrors[0]!);
  const rows = rowRun(progress, report.valid);
  // A resume may find every row it had left already invited (they now read as open invites).
  if (!report.valid && !rows.run.resumed) throw new JobFailure("No valid rows to import");
  await commitStaffImport(a, report, input.idempotencyKey, progress, rows);
  failOnRunProblems(rows.run);
  return { link: IMPORT_LINK };
}

export const importStaffInvites = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/invites/import" },
  async (req: ImportStaffInvitesRequest): Promise<StaffImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "iam_file_is_too_large_200_kb",
          "the file is too large (200 KB max)",
        );
      const run = async (): Promise<StaffImportResultWire> => {
        const { report, fileErrors } = await staffImportReport(a, req.csv);
        const wire = {
          total: report.total,
          valid: report.valid,
          invalid: report.invalid,
          fileErrors,
          ignoredColumns: [...report.ignoredColumns],
          rows: report.rows.map((r) => ({
            line: r.line,
            raw: r.raw as Record<string, string>,
            errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
          })),
        };
        if (req.dryRun)
          return { ...wire, dryRun: true, created: [], failed: [], jobId: null, queued: false };
        if (wire.fileErrors.length)
          throw coded.failedPrecondition("iam_failed_precondition", wire.fileErrors[0]!);
        if (!report.valid)
          throw coded.failedPrecondition("iam_no_valid_rows_to_import", "No valid rows to import");
        if (runsInBackground(report.valid)) {
          const jobId = await queueJob({
            jobs,
            store: jobInputs,
            actor: a,
            kind: "import",
            label: IMPORT_LABEL,
            total: report.valid,
            link: IMPORT_LINK,
            service: "iam",
            ...importKeys(req.csv),
            op: "importStaffInvites",
            input: { csv: req.csv, idempotencyKey: req.idempotencyKey },
            publish: (m) => iamJobRequested.publish(m),
          });
          return { ...wire, dryRun: false, created: [], failed: [], jobId, queued: true };
        }
        const { jobId, value } = await runInline(
          jobs,
          {
            kind: "import",
            label: IMPORT_LABEL,
            total: report.valid,
            link: IMPORT_LINK,
            ...importKeys(req.csv),
          },
          (progress) => commitStaffImport(a, report, req.idempotencyKey, progress),
        );
        return { ...wire, dryRun: false, ...value, jobId, queued: false };
      };
      if (!req.dryRun) {
        // ACA-3565 (f3 review): every row's invite gives a role, so a commit is a role change.
        // Asked once, here in the importer's own session, after the permission check and before
        // the helper (C-37); the queued rows then run as the importer without asking again.
        // A file with an admin row, or a row whose role can do an always-asked act, is always
        // asked (CTO 3 Dec: `privilegedRole`); the file's own role cells decide, before the
        // academy's narrower list (a role it may not give is never invited anyway).
        requirePermission(a, "iam.grants.manage", (await tenancy.rootScope()).path);
        await requireStepUpFor(a, staffImportAct(req.csv), stepUpReaders(a.tenantID));
      }
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importStaffInvites",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);

/** Run one queued iam job as its starter. Internal: only iam's own worker calls it. */
export const runIamJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/jobs/run" },
  async (req: { jobId: string; attempt?: number }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        attempt: req.attempt,
        handlers: {
          importStaffInvites: (body, progress) => runStaffImportJob(a, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(iamJobRequested, "iam-jobs", {
  handler: async (msg) => {
    await iam.runIamJob({ jobId: msg.jobId }, { authData: readStoredAuthData(msg.actor) });
  },
  // Never retried blindly: a redelivery finds the attempt already leased and returns; a lost
  // worker is resumed below from its last row (V2; rows already invited read as open invites).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of iam's jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "iam-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "iam",
      store: jobInputs,
      msg,
      run: (actor, req) => iam.runIamJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
