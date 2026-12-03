import {
  fullName,
  guardianImportDisplayIds,
  runsInBackground,
  validateGuardianImport,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { activity, config } from "~encore/clients";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard, rowFailureReason } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  contentKey,
  failOnRunProblems,
  JobFailure,
  queueJob,
  rowRun,
  runInline,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { jobs } from "../../athletes/functions/job-ports.function";
import { athleteReach, visibleAthletes } from "../../athletes/services/access.service";
import { idempotencyStore } from "../../../infra/cache";
import { jobInputs } from "../../athletes/actions/job-inputs.action";
import { GuardianLinkRow, GuardianRow } from "../../../database/entities/entities";
import { peopleJobRequested } from "../../../infra/topics";
import { checkLinkInput, saveGuardianLinkAs } from "./guardians.action";
import { getOrm } from "../../../database/orm";
import { gate } from "../../people/functions/gate.function";

/*
 * `POST /people/guardians/import` (row 12.28) — the guardian CSV behind the console's
 * ImportDrawer. Dry run = the per-row report (`validateGuardianImport` against the athletes the
 * caller may manage guardians of and their current links); a commit links every valid row
 * through the same path as "Link guardian" (invite, audit, consent defaults). The whole commit
 * is idempotent on its key, and a retry after a partial failure is safe too: rows already linked
 * now read as duplicates. A commit is a background job (row 20.14): a small file finishes inside
 * the request; a larger one is queued, runs on people's worker as the same member and reports
 * progress in the notification centre. V2 / V3: a queued import that loses its worker carries on
 * from its last row; the same file is refused while it is already importing, and one guardian
 * import runs at a time in an academy (`job_already_running` / `job_scope_locked`).
 */

const MAX_CSV_BYTES = 500_000;

interface ImportGuardiansRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
  /**
   * Hold the families' invite emails (J6): links are created pending and no email goes out
   * until staff run "send invites" (`POST /people/invites/send-held`).
   */
  holdInvites?: boolean;
}

export interface GuardianImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  warnings: string[];
}

export interface GuardianImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: GuardianImportRowWire[];
  /** `athleteId:userId` of each link a commit made inside the request (empty on a dry run or when queued). */
  created: string[];
  /** Rows not created, each with a reason safe to show (empty on a dry run or when queued). */
  failed: { line: number; reason: string }[];
  /** The commit's background job (row 20.14), to follow in the notification centre; null on a dry run. */
  jobId: string | null;
  /** True when the commit runs in the background: `created` is empty and the job reports the rest. */
  queued: boolean;
}

/** The families page: where an import's links end up. */
const IMPORT_LINK = "/families";
const IMPORT_LABEL = "Guardian import";

type Caller = ReturnType<typeof tenantCaller>;

/** The per-row report against the athletes the caller may manage guardians of. */
async function guardianImportReport(a: Caller, csv: string) {
  const orm = await getOrm();
  const ids = guardianImportDisplayIds(csv);
  const displayIds = new Map(
    ids.length
      ? (await activity.lookupRecordRefs({ displayIds: ids })).refs.map((r) => [
          r.displayId,
          r.publicId,
        ])
      : [],
  );
  const { athletes, linked } = await withTenant(orm, a, async (em) => {
    const athletesInner = (await visibleAthletes(em, a, athleteReach(a), {})).filter(
      (x) => x.status !== "archived" && can(a, "guardians.manage", x.scopePath),
    );
    if (!athletesInner.length)
      throw coded.permissionDenied(
        "people_missing_permission_guardians_manage",
        "missing permission guardians.manage",
      );
    const links = await em.find(GuardianLinkRow, {
      athleteId: { $in: athletesInner.map((x) => x.id) as never[] },
    });
    const userIds = [...new Set(links.map((l) => l.userId as string))];
    const guardians = userIds.length
      ? await em.find(GuardianRow, { userId: { $in: userIds as never[] } })
      : [];
    const email = new Map(guardians.map((g) => [g.userId as string, g.email]));
    return {
      athletes: athletesInner.map((x) => ({ id: x.id as string, name: fullName(x) })),
      linked: links.map((l) => ({
        athleteId: l.athleteId as string,
        email: email.get(l.userId as string) ?? "",
      })),
    };
  });
  return validateGuardianImport(csv, { athletes, displayIds, linked });
}

type GuardianReport = Awaited<ReturnType<typeof guardianImportReport>>;

/**
 * Link every valid row through the same path as "Link guardian", reporting progress. Each row
 * stands alone: one that fails is reported with its line and the rest still run; each row carries
 * its own idempotency key, so importing the file again skips what is already linked.
 */
async function commitGuardianImport(
  a: Caller,
  report: GuardianReport,
  opts: { idempotencyKey: string; holdInvites: boolean },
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
      const input = {
        idempotencyKey: `${opts.idempotencyKey}:${r.line}`,
        athleteId: r.row.athleteId,
        guardian: {
          firstName: r.row.firstName,
          lastName: r.row.lastName,
          email: r.row.email,
          phone: r.row.phone,
        },
        relationship: r.row.relationship,
        isPrimary: r.row.isPrimary || undefined,
        canPickUp: r.row.canPickUp,
      };
      checkLinkInput(input);
      const g = await saveGuardianLinkAs(a, input, { holdInvites: opts.holdInvites });
      created.push(`${r.row.athleteId}:${g.userId}`);
    } catch (e) {
      problem = rowFailureReason(e, "importGuardians row");
      failed.push({ line: r.line, reason: problem });
    }
    await rows.step(
      problem === null ? rows.run.imported(r.line) : rows.run.problem(r.line, problem),
    );
  }
  return { created, failed };
}

/** V3: the same file is one job at a time; one guardian import runs at a time per academy. */
const importKeys = (csv: string) => ({
  dedupeKey: `importGuardians:${contentKey(csv)}`,
  lockKey: "importGuardians",
});

/** The background run of a queued guardian import (`jobs.ts`), as the member who started it. */
export async function runGuardianImportJob(
  a: Caller,
  input: { csv: string; idempotencyKey: string; holdInvites?: boolean },
  progress: JobProgress,
): Promise<JobOutcome> {
  // Validated again: links may have changed between the request and the run.
  const report = await guardianImportReport(a, input.csv);
  if (report.fileErrors.length) throw new JobFailure(report.fileErrors[0]!);
  const rows = rowRun(progress, report.valid);
  // A resume may find every row it had left already linked (they now read as duplicates).
  if (!report.valid && !rows.run.resumed) throw new JobFailure("No valid rows to import");
  await commitGuardianImport(
    a,
    report,
    { idempotencyKey: input.idempotencyKey, holdInvites: input.holdInvites === true },
    progress,
    rows,
  );
  failOnRunProblems(rows.run);
  return { link: IMPORT_LINK };
}

export const importGuardians = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/guardians/import" },
  async (req: ImportGuardiansRequest): Promise<GuardianImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("families", a.tenantID);
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "people_file_is_too_large_500",
          "the file is too large (500 KB max)",
        );
      const run = async (): Promise<GuardianImportResultWire> => {
        const report = await guardianImportReport(a, req.csv);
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
            warnings: r.warnings.map((w) => w.message),
          })),
        };
        if (req.dryRun)
          return { ...wire, dryRun: true, created: [], failed: [], jobId: null, queued: false };
        if (report.fileErrors.length)
          throw coded.failedPrecondition("people_failed_precondition", report.fileErrors[0]!);
        if (!report.valid)
          throw coded.failedPrecondition(
            "people_no_valid_rows_to_import",
            "No valid rows to import",
          );
        if (runsInBackground(report.valid)) {
          const jobId = await queueJob({
            jobs,
            store: jobInputs,
            actor: a,
            kind: "import",
            label: IMPORT_LABEL,
            total: report.valid,
            link: IMPORT_LINK,
            service: "people",
            ...importKeys(req.csv),
            op: "importGuardians",
            input: {
              csv: req.csv,
              idempotencyKey: req.idempotencyKey,
              holdInvites: req.holdInvites === true,
            },
            publish: (m) => peopleJobRequested.publish(m),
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
          (progress) =>
            commitGuardianImport(
              a,
              report,
              { idempotencyKey: req.idempotencyKey, holdInvites: req.holdInvites === true },
              progress,
            ),
        );
        return { ...wire, dryRun: false, ...value, jobId, queued: false };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importGuardians",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);
