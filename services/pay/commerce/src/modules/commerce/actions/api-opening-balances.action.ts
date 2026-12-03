import { amountToMinor, parseOpeningBalances, runsInBackground } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { activity, commerce, config } from "~encore/clients";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";

import { coded, guard } from "#lib/errors";
import { readStoredAuthData } from "#lib/stored-auth-data";
import {
  contentKey,
  JobFailure,
  queueJob,
  runInline,
  resumeQueuedJob,
  runQueuedJob,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { backgroundJobResume } from "../../../../../../platform/notifications/src/infra/topics";
import { jobs } from "../functions/job-ports.function";
import { jobInputs } from "./job-inputs.action";
import { issueInvoice, money } from "../../billing/functions/billing.function";
import { MembershipRow } from "../../../database/entities/entities";
import { commerceJobRequested } from "../../../infra/topics";
import { resolveIssuer } from "../services/issuer.service";
import { loadNames } from "../services/names.service";
import { userActor, writeOp } from "../services/op.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { holds, me, read, staff, today } from "../services/shared.service";
import { grantCredit } from "../functions/wallet.function";
import type { Money } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * Opening balances (row 2.29): Finance › Invoices › Import balances. An academy moving from
 * another system uploads what each family owes (or is owed) per athlete. The dry run returns
 * the per-row report; the commit posts every valid row in ONE transaction — a positive amount
 * is an unpaid "Opening balance" invoice (no VAT, no e-invoice), a negative one is wallet
 * credit for the athlete's payer. The other side of both is the `opening_balances` equity
 * account. Athletes and families are imported by people's athlete import; this is the money.
 */

const MAX_CSV_BYTES = 1_000_000;
/** The shape `writeOp` accepts: checked at the request so a queued import can't fail on it later. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,160}$/;

interface ImportOpeningBalancesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface OpeningBalanceRowWire {
  line: number;
  raw: Record<string, string>;
  athleteId: string | null;
  athleteName: string | null;
  /** Who the balance is charged to or credited to (name only), so finance reads it before posting; null with no payer. */
  payerName: string | null;
  /** Positive = owed to the academy (invoice); negative = owed to the family (wallet credit). */
  amount: Money | null;
  kind: "invoice" | "credit" | null;
  dueOn: string | null;
  errors: { code: string; message: string }[];
}

export interface OpeningBalancesResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: OpeningBalanceRowWire[];
  /** Posted by a commit inside the request (0 on a dry run or when queued). */
  invoices: number;
  credits: number;
  /** The commit's background job (row 20.14), to follow in the notification centre; null on a dry run. */
  jobId: string | null;
  /** True when the commit runs in the background: the counts are 0 and the job reports the rest. */
  queued: boolean;
}

/** Finance › Invoices: where the posted balances show. */
const IMPORT_LINK = "/finance/invoices";
const IMPORT_LABEL = "Opening balances import";

type Caller = ReturnType<typeof me>;
type Issuer = Awaited<ReturnType<typeof resolveIssuer>>;
type PreparedRow = OpeningBalanceRowWire & {
  post?: { payerUserId: string; scopeId: string; minor: number; note: string | null };
};

interface Prepared {
  /** Set when the file itself can't be read (no rows are looked at). */
  fileErrors: string[];
  ignoredColumns: string[];
  rows: PreparedRow[];
  valid: number;
  issuers: Map<string, Issuer>;
}

/** Parse the file and resolve every row against the academy's athletes, payers and issuers. */
async function prepare(a: Caller, csv: string): Promise<Prepared> {
  const file = parseOpeningBalances(csv, today());
  const issuers = new Map<string, Issuer>();
  if (file.fileErrors.length)
    return {
      fileErrors: file.fileErrors,
      ignoredColumns: file.ignoredColumns,
      rows: [],
      valid: 0,
      issuers,
    };

  // Display ids (ATH-000123) → public ids; public ids (ath_…) pass through.
  const refs = file.rows.flatMap((r) => (r.athleteRef ? [r.athleteRef] : []));
  const displayIds = refs.filter((r) => r.startsWith("ATH-"));
  const byDisplay = new Map(
    displayIds.length
      ? (await activity.lookupRecordRefs({ displayIds })).refs.map((r) => [r.displayId, r.publicId])
      : [],
  );
  const idOf = (ref: string | null) =>
    !ref ? null : ref.startsWith("ATH-") ? (byDisplay.get(ref) ?? null) : ref;
  const athleteIds = [...new Set(file.rows.map((r) => idOf(r.athleteRef)).filter(Boolean))];
  const names = await loadNames(athleteIds, []);
  const memberships = athleteIds.length
    ? await read(a, (em) =>
        em.find(
          MembershipRow,
          { athleteId: { $in: athleteIds as never[] }, status: { $ne: "cancelled" } },
          { filters: { scope: false }, orderBy: { createdAt: "desc" } },
        ),
      )
    : [];
  const settings = await read(a, (em) => loadSettings(em));

  const rows: PreparedRow[] = [];
  for (const r of file.rows) {
    const errors = [...r.errors];
    const athleteId = idOf(r.athleteRef);
    const athlete = athleteId ? names.athlete(athleteId) : undefined;
    if (r.athleteRef && !athlete)
      errors.push({ code: "import.notFound", message: "No athlete with this id" });
    const membership = athlete ? memberships.find((m) => m.athleteId === athlete.id) : null;
    const scopeId = membership?.scopeId ?? athlete?.scopeId ?? null;
    let issuer = scopeId ? issuers.get(scopeId) : undefined;
    if (scopeId && !issuer) {
      issuer = await resolveIssuer(userActor(a), scopeId, settings.currency);
      issuers.set(scopeId, issuer);
    }
    // Outside the caller's finance scope reads as not found (no existence leak).
    const outOfScope = !!athlete && !!issuer && !holds(a, "finance.manage", issuer.scopePath);
    if (outOfScope) errors.push({ code: "import.notFound", message: "No athlete with this id" });
    // A payer chosen on the membership or the athlete wins. Otherwise only a guardian whose family has accepted its
    // invite (an active link) can pay: an address typed into an import file and not yet claimed never receives money.
    const payerUserId =
      membership?.payerUserId ?? athlete?.payerUserId ?? athlete?.claimedGuardianUserId ?? null;
    if (athlete && !payerUserId)
      errors.push({ code: "import.payer", message: "This athlete has no payer yet" });
    const minor = r.amount && issuer ? amountToMinor(r.amount, issuer.currency) : null;
    if (r.amount && issuer && minor === null)
      errors.push({
        code: "import.amount",
        message: `Too many decimals for ${issuer.currency}`,
      });
    const ok = !errors.length && minor !== null && payerUserId && scopeId;
    rows.push({
      line: r.line,
      raw: r.raw,
      // Never the athlete's id or name for a row outside the caller's finance scope (it reads as
      // not found); the payer's name is only filled for rows that can post, below.
      athleteId: outOfScope ? null : (athlete?.id ?? null),
      athleteName: outOfScope ? null : (athlete?.name ?? null),
      payerName: null,
      amount: minor !== null && issuer ? money(minor, issuer.currency) : null,
      kind: minor === null ? null : minor > 0 ? "invoice" : "credit",
      dueOn: minor !== null && minor > 0 ? (r.dueOn ?? today()) : null,
      errors,
      ...(ok ? { post: { payerUserId, scopeId, minor, note: r.note } } : {}),
    });
  }
  // The payer's name for each row that has one, read once for the whole file (commerce stores ids only).
  const payerIds = [...new Set(rows.flatMap((r) => (r.post ? [r.post.payerUserId] : [])))];
  if (payerIds.length) {
    const payers = await loadNames([], payerIds);
    for (const r of rows) if (r.post) r.payerName = payers.payer(r.post.payerUserId).name;
  }
  return {
    fileErrors: [],
    ignoredColumns: file.ignoredColumns,
    rows,
    valid: rows.filter((r) => r.post).length,
    issuers,
  };
}

/**
 * Post every valid row in ONE transaction (all or nothing), idempotent on the import's key: a
 * re-run with the same key and file replays the stored result and posts nothing twice.
 */
async function post(
  a: Caller,
  p: Prepared,
  idempotencyKey: string,
  csv: string,
  progress: JobProgress,
): Promise<{ invoices: number; credits: number }> {
  const posted = await writeOp(
    userActor(a),
    {
      op: "importOpeningBalances",
      key: idempotencyKey,
      request: { csv, dryRun: false },
    },
    async (tx) => {
      let invoices = 0;
      let credits = 0;
      for (const r of p.rows) {
        if (!r.post) continue;
        const issuer = p.issuers.get(r.post.scopeId)!;
        const description = r.post.note ? `Opening balance — ${r.post.note}` : "Opening balance";
        if (r.post.minor > 0) {
          await issueInvoice(tx, {
            issuer,
            scopeId: issuer.scopeId,
            payerUserId: r.post.payerUserId,
            athleteId: r.athleteId,
            membershipId: null,
            orderId: null,
            settings: await loadSettings(tx.em),
            dueOn: r.dueOn!,
            notes: null,
            lines: [{ description, quantity: 1, unitMinor: r.post.minor, discountMinor: 0 }],
            openingBalance: true,
          });
          invoices++;
        } else {
          await grantCredit(tx, {
            payerUserId: r.post.payerUserId,
            amountMinor: -r.post.minor,
            currency: issuer.currency,
            source: "manual_adjustment",
            reason: description,
            expiresOn: null,
            from: "opening_balances",
          });
          credits++;
        }
        // Rows worked through so far; nothing is kept unless the whole file commits.
        await progress.report(invoices + credits);
      }
      return { invoices, credits };
    },
  );
  return posted;
}

/** The background run of a queued opening-balances import, as the member who started it. */
export async function runOpeningBalancesJob(
  a: Caller,
  input: { csv: string; idempotencyKey: string },
  progress: JobProgress,
): Promise<JobOutcome> {
  staff(a, "finance.manage");
  // Resolved again: athletes, payers and issuers may have changed since the request.
  const p = await prepare(a, input.csv);
  if (p.fileErrors.length) throw new JobFailure(p.fileErrors[0]!);
  if (!p.valid) throw new JobFailure("No valid rows to import");
  await post(a, p, input.idempotencyKey, input.csv, progress);
  return { link: IMPORT_LINK };
}

/**
 * `POST /commerce/admin/opening-balances/import` — dry run = report only (finance.manage). A
 * commit is a background job (row 20.14; `platform/service-kit/queued-jobs.ts`): a small file posts inside the
 * request; a larger one is queued, runs on the worker below as the same member and reports in
 * the notification centre (`queued: true`, counts 0 — the finished job links to the invoices).
 * V2 / V3: the posting is one transaction behind its idempotency key, so a resumed job either
 * finds the file posted or posts it (that transaction is its checkpoint); the same file is refused
 * while it is already importing, and one opening-balance import runs at a time in an academy.
 */
export const importOpeningBalances = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/opening-balances/import",
  },
  async (req: ImportOpeningBalancesRequest): Promise<OpeningBalancesResultWire> =>
    guard(async () => {
      const a = me();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const csv = req.csv ?? "";
      if (csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "commerce_file_is_too_large_1_mb",
          "the file is too large (1 MB max)",
        );
      const p = await prepare(a, csv);
      const empty = { dryRun: req.dryRun, invoices: 0, credits: 0, jobId: null, queued: false };
      if (p.fileErrors.length)
        return {
          ...empty,
          total: 0,
          valid: 0,
          invalid: 0,
          fileErrors: p.fileErrors,
          ignoredColumns: p.ignoredColumns,
          rows: [],
        };
      const report = {
        total: p.rows.length,
        valid: p.valid,
        invalid: p.rows.length - p.valid,
        fileErrors: [] as string[],
        ignoredColumns: p.ignoredColumns,
        rows: p.rows.map(({ post: _post, ...w }) => w),
      };
      if (req.dryRun) return { ...empty, ...report };
      if (!p.valid)
        throw coded.failedPrecondition(
          "commerce_no_valid_rows_to_import",
          "No valid rows to import",
        );
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "idempotency_key_required",
          "Idempotency-Key header is required",
        );
      if (!IDEMPOTENCY_KEY.test(req.idempotencyKey))
        throw coded.invalidArgument(
          "commerce_idempotency_key_must_be_8_160_characters",
          "Idempotency-Key must be 8–160 characters [A-Za-z0-9_.:-]",
        );

      if (runsInBackground(p.valid)) {
        const jobId = await queueJob({
          jobs,
          store: jobInputs,
          actor: a,
          kind: "import",
          label: IMPORT_LABEL,
          total: p.valid,
          link: IMPORT_LINK,
          service: "commerce",
          ...importKeys(csv),
          op: "importOpeningBalances",
          input: { csv, idempotencyKey: req.idempotencyKey },
          publish: (m) => commerceJobRequested.publish(m),
        });
        return { ...empty, dryRun: false, ...report, jobId, queued: true };
      }
      const { jobId, value: posted } = await runInline(
        jobs,
        {
          kind: "import",
          label: IMPORT_LABEL,
          total: p.valid,
          link: IMPORT_LINK,
          ...importKeys(csv),
        },
        (progress) => post(a, p, req.idempotencyKey, csv, progress),
      );
      return { dryRun: false, ...report, ...posted, jobId, queued: false };
    }),
);

/** Run one queued commerce job as its starter. Internal: only commerce's own worker calls it. */
export const runCommerceJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/jobs/run" },
  async (req: { jobId: string; attempt?: number }): Promise<void> =>
    guard(async () => {
      const a = me();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        attempt: req.attempt,
        handlers: {
          importOpeningBalances: (body, progress) =>
            runOpeningBalancesJob(a, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(commerceJobRequested, "commerce-jobs", {
  handler: async (msg) => {
    await commerce.runCommerceJob(
      { jobId: msg.jobId },
      { authData: readStoredAuthData(msg.actor) },
    );
  },
  // Never retried blindly: a redelivery finds the attempt already leased and returns. The posting
  // itself is one transaction behind `writeOp`'s durable idempotency key, so it can never post
  // twice: a resumed attempt (V2, below) either finds it posted or posts it.
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of commerce's jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "commerce-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "commerce",
      store: jobInputs,
      msg,
      run: (actor, req) => commerce.runCommerceJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V3: the same file is one job at a time; one opening-balance import runs at a time per academy. */
function importKeys(csv: string) {
  return {
    dedupeKey: `importOpeningBalances:${contentKey(csv)}`,
    lockKey: "importOpeningBalances",
  };
}
