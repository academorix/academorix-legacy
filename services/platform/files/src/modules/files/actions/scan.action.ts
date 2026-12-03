import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { SELFHOST_MARKER_NAME } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { readAppSecret } from "#lib/secrets";
import { error, info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { config, iam } from "~encore/clients";

import { activeRegionFor, envConfig } from "#lib/env-config";
import { coded } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { publishBrandAsset } from "../../images/functions/brand-assets.function";
import { isDerivable } from "../../images/listeners/derive.listener";
import { hasPdfMagic, needsPdfMagic } from "../functions/pdf-magic.function";
import {
  CARE_FILES_REQUIRE_SCANNER_FLAG,
  CARE_UPLOADS_WITHOUT_SCANNER_ENV,
  careFilesBootFindings,
  careSelfHostGuard,
  careUploadDecision,
  type CareBootFinding,
  type CareFlagRead,
  type CareGateEnvironment,
  type CareUploadDecision,
} from "../functions/care-upload-gate.function";
import { careFiles } from "../../../infra/buckets";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import {
  brandLogoReady,
  fileDerive,
  fileQuarantined,
  fileUploaded,
  type FileUploadedV1,
} from "../../../infra/topics";
import { cleanupRows, recordCleanup, tryRemoveObjects } from "./object-cleanup.action";
import { getOrm } from "../../../database/orm";
import { deleteObject, objectTags, putObject, type S3Target } from "../functions/s3.function";
import { assertFakesAllowed, fakeProviders } from "#lib/provider-mode";
import {
  GCP_OVERDUE_CHECK,
  GCP_SCANNER_BY_ENV_NAME,
  gcpScannerFor,
  gcpScanProvider,
  metadataIdToken,
} from "../services/scan-gcp.service";
import {
  scanAwsAccessKeyId as scanKeyId,
  scanAwsSecretAccessKey as scanKeySecret,
} from "../../../infra/secrets";

/*
 * Virus scanning (S.62, apps/academorix/docs/src/internal/adr/0004-malware-scanning-guardduty.md).
 *
 * A completed upload is `scanning` and sits in `scan_queue` until a verdict lands; it is never
 * downloadable before (`downloadUrl` answers failed_precondition). Two providers behind
 * `ScanProvider`:
 *
 *   local     (encore run / encore test) — reads the object and answers at once, deterministically:
 *             the EICAR test string anywhere in the bytes ⇒ infected, else clean.
 *   guardduty (staging / production) — `care-files` is Encore-managed, so GuardDuty Malware
 *             Protection for S3 can't attach to it. The object is copied to a scan-staging bucket
 *             in our AWS account (the environment's own region: eu-west-1, or me-central-1 for the AWS
 *             environments; 1-day expiry) that GuardDuty
 *             protects; its `GuardDutyMalwareScanStatus` tag is the verdict, read by the sweeper,
 *             then the copy is deleted. Credentials: `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`.
 *   clamav    (production-gcp / staging-gcp, ACA-2103, `scan-gcp.ts`) — clamd on Cloud Run in the
 *             environment's own project and region reads the object itself; the backend sends only
 *             which object. Never an AWS path on Google Cloud.
 *
 * Verdicts: clean ⇒ downloadable. infected / unscannable ⇒ quarantined: the object is removed,
 * the file is never downloadable, the uploader and the academy's `audit.view` holders are
 * notified (`file-quarantined`) and the audit log records it. The sweeper (every minute) asks
 * the provider again for every queued file and alerts once (log.error) for any file still
 * waiting after OVERDUE_MINUTES.
 */

export type Verdict = "clean" | "infected" | "unscannable";

export interface ScanProvider {
  readonly name: "local" | "guardduty" | "clamav" | "fake";
  /** A verdict now, or null while it is pending (GuardDuty: submitted, tag not written yet). */
  scan(objectKey: string): Promise<Verdict | null>;
}

// Built from parts so this source file itself never trips a scanner.
const EICAR = [
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$",
  "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!",
  "$H+H*",
].join("");

/** The deterministic scanner: EICAR anywhere in the bytes ⇒ infected. */
export function localVerdict(bytes: Buffer): Verdict {
  return bytes.includes(EICAR, 0, "latin1") ? "infected" : "clean";
}

export const localProvider: ScanProvider = {
  name: "local",
  scan: async (key) => localVerdict(await careFiles.download(key)),
};

/** A scan-staging bucket and the AWS region it lives in (non-secret). */
export interface ScanBucket {
  readonly bucket: string;
  readonly region: string;
}

/**
 * Encore Cloud's original pair (`staging` demo, `prod` legacy): their scan-staging buckets were made
 * in eu-west-1 beside those environments (cbc6fc6270:docs/history/REMAINING-TASKS.md 18.5), so their
 * region is fixed here. They are not cells with an active region of their own.
 */
export const LEGACY_SCAN_BUCKET_BY_ENV_NAME: Readonly<Record<string, ScanBucket>> = {
  staging: { bucket: "academorix-scan-staging", region: "eu-west-1" },
  prod: { bucket: "academorix-scan-prod", region: "eu-west-1" },
};

/**
 * The AWS account's scan-staging bucket NAMES by Encore environment NAME (non-secret; infra/platform
 * `bucketNames.scanStaging`). GuardDuty Malware Protection for S3 only protects a bucket in its own
 * region and uploads stay in the cell's region, so the bucket's REGION is the cell's active region
 * (ACA-3982, `activeRegionFor`), never a fixed one: a name with no active region has no bucket.
 */
export const SCAN_BUCKET_BY_ENV_NAME: Readonly<Record<string, string>> = {
  "staging-aws": "academorix-scan-staging-aws",
  "production-aws": "academorix-scan-prod-aws",
};

/**
 * The bucket and region for an Encore environment name; null = not configured (files stay
 * `scanning`, fail-closed). Exact names only: an unknown name never falls back to another region,
 * and an AWS account bucket with no active region (`activeRegion` null) is not configured either.
 * `activeRegion` defaults to the region model's answer for the name here; tests pass their own.
 */
export function scanBucketFor(
  encoreEnvName: string,
  activeRegion: string | null = activeRegionFor(encoreEnvName),
): ScanBucket | null {
  if (Object.hasOwn(LEGACY_SCAN_BUCKET_BY_ENV_NAME, encoreEnvName))
    return LEGACY_SCAN_BUCKET_BY_ENV_NAME[encoreEnvName]!;
  if (!Object.hasOwn(SCAN_BUCKET_BY_ENV_NAME, encoreEnvName) || !activeRegion) return null;
  return { bucket: SCAN_BUCKET_BY_ENV_NAME[encoreEnvName]!, region: activeRegion };
}

/** The scan-staging target, or null until the bucket and both secrets exist here. */
export function scanTarget(encoreEnvName: string = appMeta().environment.name): S3Target | null {
  const b = scanBucketFor(encoreEnvName);
  const accessKeyId = readAppSecret(scanKeyId) ?? "";
  const secretAccessKey = readAppSecret(scanKeySecret) ?? "";
  if (!b || !accessKeyId || !secretAccessKey) return null;
  return { bucket: b.bucket, region: b.region, accessKeyId, secretAccessKey };
}

export const NOT_CONFIGURED =
  "virus scan not configured: set ScanAwsAccessKeyId and ScanAwsSecretAccessKey (encore secret set) and enable GuardDuty Malware Protection for S3 on the scan-staging bucket";

export const GUARDDUTY_TAG = "GuardDutyMalwareScanStatus";

/** GuardDuty's tag value → a verdict; null = no verdict (ACCESS_DENIED / FAILED / not yet). */
export function tagVerdict(status: string | undefined): Verdict | null {
  return status === "NO_THREATS_FOUND"
    ? "clean"
    : status === "THREATS_FOUND"
      ? "infected"
      : status === "UNSUPPORTED"
        ? "unscannable"
        : null;
}

/** The S3 calls GuardDuty scanning needs (injectable for tests). */
export interface ScanStore {
  tags(t: S3Target, key: string): Promise<Map<string, string> | null>;
  put(t: S3Target, key: string, body: Buffer): Promise<void>;
  remove(t: S3Target, key: string): Promise<void>;
}

const s3Store: ScanStore = {
  tags: objectTags,
  put: (t, key, body) => putObject(t, key, body, "application/octet-stream"),
  remove: deleteObject,
};

/** GuardDuty through a scan-staging copy. */
export function guardDutyProvider(
  target: () => S3Target | null = () => scanTarget(),
  store: ScanStore = s3Store,
): ScanProvider {
  return {
    name: "guardduty",
    async scan(key) {
      const t = target();
      if (!t) throw new Error(NOT_CONFIGURED);
      const tags = await store.tags(t, key);
      if (!tags) {
        // Not submitted yet (or the 1-day expiry removed it): copy it for GuardDuty.
        await store.put(t, key, await careFiles.download(key));
        return null;
      }
      const status = tags.get(GUARDDUTY_TAG);
      if (!status) return null;
      // A verdict, or ACCESS_DENIED / FAILED: drop the copy (the next sweep submits it again).
      await store.remove(t, key);
      const verdict = tagVerdict(status);
      if (!verdict) error("files: GuardDuty could not scan an upload", { status });
      return verdict;
    },
  };
}

/**
 * The content rules that sit in front of any provider (finding 47): a website download must start
 * with `%PDF-`. A file that does not is `unscannable`: quarantined, removed, never downloadable,
 * and the uploader hears it like any other refused file. Null = the provider decides.
 */
export async function contentVerdict(
  f: Pick<FileEntity, "purpose" | "objectKey">,
): Promise<Verdict | null> {
  if (!needsPdfMagic(f.purpose)) return null;
  return hasPdfMagic(await careFiles.download(f.objectKey)) ? null : "unscannable";
}

let scanOverride: ScanProvider | null = null;

/**
 * The test seam (provider-fakes brief): `fakeScan()` swaps the provider. Refuses outside `encore
 * test` and previews.
 */
export function overrideScanProvider(impl: ScanProvider | null) {
  if (impl) assertFakesAllowed("overrideScanProvider");
  scanOverride = impl;
}

/** Local, test and previews (row 14.25, services/platform/service-kit/provider-mode.ts) scan in process. */
export function scanProvider(): ScanProvider {
  if (scanOverride) return scanOverride;
  const env = envConfig().name;
  if (env === "local" || env === "test" || fakeProviders()) return localProvider;
  const { name, cloud } = appMeta().environment;
  return scanProviderFor(name, cloud);
}

/**
 * A deployed environment's provider. Google Cloud (any GCP environment, and the GCP environment
 * names on any cloud) scans with clamd in its own region and never takes the AWS path: the
 * GuardDuty provider and the ScanAws* secrets are not used there. Other environments keep
 * GuardDuty, whose bucket and region come from the exact environment name.
 */
export function scanProviderFor(envName: string, cloud: string): ScanProvider {
  if (cloud === "gcp" || Object.hasOwn(GCP_SCANNER_BY_ENV_NAME, envName))
    return gcpScanProvider(() => gcpScannerFor(envName), {
      fetch: (input, init) => fetch(input, init),
      idToken: (audience) => metadataIdToken(audience),
      generation: async (key) => (await careFiles.attrs(key)).version ?? null,
    });
  return guardDutyProvider(() => scanTarget(envName));
}

/**
 * Whether a deployed environment has a scanner at all (ACA-2192). Google Cloud: a clamd URL for
 * the exact environment name, in its own region. Elsewhere: the GuardDuty scan-staging bucket and
 * both ScanAws* secrets. Fail-closed: an unknown name has none.
 */
export function scannerConfiguredFor(envName: string, cloud: string): boolean {
  if (cloud === "gcp" || Object.hasOwn(GCP_SCANNER_BY_ENV_NAME, envName))
    return gcpScannerFor(envName) !== null;
  return scanTarget(envName) !== null;
}

let noScannerOverride = false;

/**
 * The test seam for an environment without a scanner (ACA-2192): `simulateNoScanner(true)` makes
 * `scanAvailable()` answer false. Refuses outside `encore test` and previews.
 */
export function simulateNoScanner(on: boolean) {
  if (on) assertFakesAllowed("simulateNoScanner");
  noScannerOverride = on;
}

/**
 * Whether this environment can scan an upload (ACA-2192). False ⇒ uploads are refused before an
 * upload URL is issued (`files_scanning_unavailable`), so nothing is stored that would sit in
 * `scanning` forever. Local, test and previews scan in process. Never marks anything clean.
 */
export function scanAvailable(): boolean {
  if (noScannerOverride) return false;
  if (scanOverride) return true;
  const env = envConfig().name;
  if (env === "local" || env === "test" || fakeProviders()) return true;
  const { name, cloud } = appMeta().environment;
  return scannerConfiguredFor(name, cloud);
}

/** The refusal's English words; the clients show `error.code.files_scanning_unavailable`. */
export const SCANNING_UNAVAILABLE_MESSAGE =
  "Uploads aren't available yet. You can carry on without one.";

// --- the care-files write gate (ACA-3142) ------------------------------------------------------------

/*
 * One gate in front of every `care-files` write that brings new content into the bucket: an upload
 * link (`requestUpload`), the bytes (`PUT /file-uploads`), `completeUpload`, a generated file, a
 * reuse or media copy, a staff photo copy and a video job's output link. It refuses when no scanner
 * is configured here (`scanAvailable`, ACA-2192) or when the platform flag
 * `files.careFiles.requireScanner` is ON. On a self-hosted environment (`ACADEMORIX_SELFHOST=1` OR
 * an Encore environment name containing `selfhost`, see `isSelfHosted`) the self-host guard holds
 * on top (CTO ruling 2 Dec, flag-off fails closed; it does not depend on a runbook step): a
 * production self-host refuses whatever the flag says (OFF or unreadable too), and a staging one
 * does the same unless its `.env` sets `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging`
 * exactly (then it follows the flag; unreadable still refuses). Encore Cloud is unchanged. The
 * refusal is `files_scanning_unavailable` (the code the clients already show), before any row, link
 * or object exists; its typed reason is logged, as an error naming the flag when the guard refused.
 * The decision itself is pure: functions/care-upload-gate.function.ts.
 *
 * Boot: when this module loads on a self-host, `scheduleCareFilesBootCheck` reads the flag once the
 * service is up and logs an ERROR naming `files.careFiles.requireScanner` when it is OFF or
 * unreadable. It refuses writes and logs; it does not stop the process. The files service fails its
 * boot only on static code config (`VIDEO_GCS_BUCKET_BY_ENV_NAME`, the provider selection), never
 * on a runtime read: a self-host runs every service in one process, so a crash here would take
 * pickups, safeguarding and sign-in down over a care-files setting, and a flag read at load time
 * races the config service starting next to it. Refusing the writes is the fail-closed part.
 */

/** This process's environment, for the gate: Encore's environment and the two variables. */
export function careGateEnvironment(): CareGateEnvironment {
  const { name, type, cloud } = appMeta().environment;
  return {
    name,
    type,
    cloud,
    selfHostMarker: process.env[SELFHOST_MARKER_NAME],
    allowWithoutScanner: process.env[CARE_UPLOADS_WITHOUT_SCANNER_ENV],
  };
}

/** How the flag is read: config's platform capability, or a test double. */
type CareFlagReader = () => Promise<CareFlagRead>;

const readCareFlagFromConfig: CareFlagReader = async () => {
  try {
    const f = await config.platformCapabilityFlag({ key: CARE_FILES_REQUIRE_SCANNER_FLAG });
    return { ok: true, on: f.on, source: f.source };
  } catch {
    return { ok: false };
  }
};

let careFlagOverride: CareFlagReader | null = null;

/**
 * The test seam for the flag (ACA-3142): answer its read with `read` (a store ON or OFF, or a
 * failed read) instead of config. Refuses outside `encore test` and previews.
 */
export function overrideCareFlagRead(read: CareFlagReader | null): void {
  if (read) assertFakesAllowed("overrideCareFlagRead");
  careFlagOverride = read;
}

/**
 * The gate's decision now: the scanner state, then the flag (read only when a scanner exists).
 * `scanner: false` skips the scanner half: a copy of a file that already has its verdict (a media
 * library or Showcase copy) never asked for a scanner and answers the flag only.
 */
export async function careUploadGate(
  opts: { scanner?: boolean } = {},
): Promise<CareUploadDecision> {
  const scanner = opts.scanner === false ? true : scanAvailable();
  const flag: CareFlagRead = scanner
    ? await (careFlagOverride ?? readCareFlagFromConfig)()
    : { ok: false };
  const env = careGateEnvironment();
  return careUploadDecision({ scanner, flag, env, activeRegion: activeRegionFor(env.name) });
}

/**
 * Whether a care-files write may happen now. Logs the reason of a flag refusal: a warning for the
 * flag ON, an error naming the flag when the self-host guard refused (flag OFF or unreadable).
 */
export async function careUploadsOpen(opts: { scanner?: boolean } = {}): Promise<boolean> {
  const d = await careUploadGate(opts);
  if (!d.open && d.reason !== "scanner_missing") {
    const fields = {
      code: "files_care_uploads_refused",
      reason: d.reason,
      flag: CARE_FILES_REQUIRE_SCANNER_FLAG,
    };
    if (d.reason === "refused_by_flag") warn("files: care-files write refused", fields);
    else if (d.reason === "region_unknown")
      error(
        "files: care-files write refused: this cell's region is unknown (ACADEMORIX_SELFHOST_REGION unset or not a known region)",
        fields,
      );
    else
      error(
        `files: care-files write refused by the self-host guard (${CARE_FILES_REQUIRE_SCANNER_FLAG} OFF or unreadable)`,
        fields,
      );
  }
  return d.open;
}

/** Writes the boot findings to the log, each at its level, with its code and the flag key. */
export function logCareBootFindings(findings: readonly CareBootFinding[]): void {
  for (const f of findings) {
    const fields = { code: f.code, flag: CARE_FILES_REQUIRE_SCANNER_FLAG };
    if (f.level === "error") error(f.message, fields);
    else if (f.level === "warn") warn(f.message, fields);
    else info(f.message, fields);
  }
}

/** When the boot check reads the flag, after this module loads: retried while it is unreadable. */
const CARE_BOOT_CHECK_DELAYS_MS: readonly number[] = [10_000, 30_000, 60_000];

/**
 * The startup check (ACA-3142): on a self-host only (nothing is scheduled on Encore Cloud or in
 * `encore test`), read the flag once the service is up and log `careFilesBootFindings`: an ERROR
 * naming the flag when it is OFF, or when it is still unreadable after the last attempt. Timers are
 * unref'd, so the check never keeps a process alive; any failure in it is swallowed (the gate itself
 * refuses on every write regardless).
 */
export function scheduleCareFilesBootCheck(
  env: CareGateEnvironment = careGateEnvironment(),
  delays: readonly number[] = CARE_BOOT_CHECK_DELAYS_MS,
): boolean {
  if (careSelfHostGuard(env).posture === "encore_cloud") return false;
  const attempt = (i: number): void => {
    const t = setTimeout(() => {
      void (async () => {
        const flag = await (careFlagOverride ?? readCareFlagFromConfig)();
        const answered = flag.ok && flag.source === "store";
        if (!answered && i + 1 < delays.length) return attempt(i + 1);
        logCareBootFindings(careFilesBootFindings(env, flag));
      })().catch(() => undefined);
    }, delays[i] ?? 0);
    t.unref?.();
  };
  attempt(0);
  return true;
}

try {
  scheduleCareFilesBootCheck();
} catch {
  // No environment to read (a plain import outside the Encore runtime): no boot check, the gate
  // still decides per write.
}

/** The refusal every gated write throws: the clients' `files_scanning_unavailable`. */
export const careUploadsRefused = () =>
  coded.failedPrecondition("files_scanning_unavailable", SCANNING_UNAVAILABLE_MESSAGE);

/** Throws the refusal unless a care-files write may happen now. */
export async function assertCareUploadsOpen(): Promise<void> {
  if (!(await careUploadsOpen())) throw careUploadsRefused();
}

/**
 * Throws the refusal while the flag refuses care-files writes (ACA-3142), for a copy of a file
 * that already has its verdict: the scanner state is not asked, so a copy is unchanged where the
 * flag is OFF.
 */
export async function assertCareCopiesOpen(): Promise<void> {
  if (!(await careUploadsOpen({ scanner: false }))) throw careUploadsRefused();
}

/** Minutes a file may wait for a verdict before the sweeper alerts. */
export const OVERDUE_MINUTES = 15;

/** The overdue-scan alert's "what to check" on AWS (GuardDuty Malware Protection for S3). */
export const GUARDDUTY_OVERDUE_CHECK =
  "ScanAwsAccessKeyId / ScanAwsSecretAccessKey are set, GuardDuty Malware Protection for S3 protects the scan-staging bucket with object tagging on, and the IAM user may s3:PutObject / s3:GetObjectTagging / s3:DeleteObject on it";

/** What the overdue alert tells the on-call to check, in the words of the provider that scans (ACA-2150). */
export function overdueCheck(provider: ScanProvider["name"]): string {
  if (provider === "clamav") return GCP_OVERDUE_CHECK;
  if (provider === "guardduty") return GUARDDUTY_OVERDUE_CHECK;
  return "the in-process scan (local / test / preview) did not settle the file: check the files service logs";
}

// --- queue -------------------------------------------------------------------------------------------

/**
 * Queue an object for a verdict. `completeUpload` passes its own transaction's `em`, so the
 * `scanning` status and the queue row commit together (a file is never scanning and unqueued).
 */
export async function enqueueScan(
  tenantId: string,
  fileId: string,
  objectKey: string,
  em?: EntityManager,
) {
  const insert = (m: EntityManager) =>
    m.execute(
      `INSERT INTO scan_queue (object_key, tenant_id, file_id, queued_at) VALUES (?, ?, ?, now())
       ON CONFLICT (object_key) DO NOTHING`,
      [objectKey, fromPublicId("tenant", tenantId), fromPublicId("file", fileId)],
    );
  await (em ? insert(em) : withGlobal(await getOrm(), insert));
}

/** Drop a queued object (a verdict landed, or the file was deleted). */
export async function dequeueScan(objectKey: string) {
  await withGlobal(await getOrm(), (em) =>
    em.execute("DELETE FROM scan_queue WHERE object_key = ?", [objectKey]),
  );
}

// --- verdicts ----------------------------------------------------------------------------------------

const isVerdict = (s: string): s is Verdict =>
  s === "clean" || s === "infected" || s === "unscannable";

const loadFile = async (tenantId: string, fileId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(FileRow, { id: fileId as never }),
  );

/**
 * Remove a quarantined upload's object (infected or unscannable), each delete retried. A delete
 * that still fails is recorded in `object_cleanup` (C-12, ACA-1779), so the hourly sweep retries
 * it and the queue entry can still go; if even the record cannot be written this throws, the
 * queue entry stays and the next replay tries again.
 */
async function removeQuarantined(tenantId: string, objectKey: string): Promise<void> {
  const left = await tryRemoveObjects([{ bucket: "care-files", objectKey }]);
  if (left.length)
    await withGlobal(await getOrm(), (em) =>
      recordCleanup(em, cleanupRows(tenantId, "quarantine", left)),
    );
}

/**
 * The side effects of a recorded verdict, then the dequeue. Idempotent (the audit entry and the
 * notification carry dedupe keys; removing a removed object is a no-op), so it is replayed for a
 * file whose verdict committed but whose side effects failed: the queue row stays until this
 * finishes, and the next sweep or redelivery runs it again. A missing file only dequeues.
 */
async function settle(
  tenantId: string,
  f: FileEntity | null,
  objectKey: string,
  source: ScanProvider["name"],
): Promise<void> {
  if (f && isVerdict(f.status)) {
    const verdict = f.status;
    // A clean academy logo already attached to its academy goes to the public bucket.
    if (verdict === "clean" && (await publishBrandAsset(f)))
      // ACA-1081: only now may the academy hand out the logo's public address.
      await brandLogoReady.publish({
        version: 1,
        dedupeKey: `brand-logo-ready:${f.id}`,
        tenantId,
        fileId: f.id,
      });
    // Photos and logos get bounded, EXIF-free variants (`derive.ts`); the dedupe key holds on replay.
    if (verdict === "clean" && isDerivable(f))
      await fileDerive.publish({
        version: 1,
        dedupeKey: `file-derive:${f.id}`,
        tenantId,
        fileId: f.id,
      });
    if (verdict !== "clean") await removeQuarantined(tenantId, f.objectKey);
    await recordSystemAudit(tenantId, "Virus scan", {
      action: verdict === "clean" ? "file.scanned" : "file.quarantined",
      scopePath: "",
      target: { type: "file", id: f.id, label: verdict },
      changes: [{ field: "scanner", after: source, class: "internal" }],
      dedupeKey: `file.scanned:${f.id}`,
    });
    if (verdict !== "clean")
      await fileQuarantined.publish({
        version: 1,
        dedupeKey: `file-quarantined:${f.id}`,
        tenantId,
        fileId: f.id,
        purpose: f.purpose,
        verdict,
        uploadedBy: f.uploadedBy,
        recipientUserIds: [...new Set([f.uploadedBy, ...(await auditViewers(tenantId))])],
        occurredAt: new Date().toISOString(),
      });
  }
  await dequeueScan(objectKey);
}

/**
 * Record a verdict for a `scanning` file. Any other status keeps its verdict (a redelivery or a
 * late second verdict changes nothing), but its side effects are replayed, idempotently.
 * Answers the status the file ends in, or null if the file is gone.
 */
export async function applyVerdict(
  tenantId: string,
  fileId: string,
  verdict: Verdict,
  source: ScanProvider["name"],
): Promise<string | null> {
  const f = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(FileRow, { id: fileId as never });
    if (row?.status === "scanning") {
      row.status = verdict;
      row.scannedAt = new Date();
      if (verdict !== "clean")
        warn("files: upload quarantined", { fileId, purpose: row.purpose, verdict, source });
    }
    return row;
  });
  if (!f) return null;
  // Settle what is committed now: an attach that committed between the read above and its flush
  // left `ownerId` stale in memory, and the logo would then never be published (ACA-1081).
  const now = (await loadFile(tenantId, fileId)) ?? f;
  await settle(tenantId, now, now.objectKey, source);
  return now.status;
}

/** The academy's owners / admins (`audit.view`); empty if iam can't answer (the uploader still hears). */
async function auditViewers(tenantId: string): Promise<string[]> {
  try {
    const { holders } = await iam.permissionHolders(
      { permission: "audit.view" },
      { authData: authAs({ tenantID: tenantId, name: "Virus scan" }) },
    );
    return holders.map((h) => h.userId);
  } catch (e) {
    error("files: quarantine recipients unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
}

/**
 * Handler of `files-virus-scan`. Exported for tests, which call it directly; `encore test` also
 * delivers the upload event to this subscription, so a test that needs a file held in `scanning`
 * builds it as completeUpload leaves it, without the publish (public-brand-asset.test.ts, ACA-2180).
 */
export async function onFileUploaded(
  msg: FileUploadedV1,
  provider: ScanProvider = scanProvider(),
  recheckDelaysMs: readonly number[] = provider.name === "guardduty" ? RECHECK_DELAYS_MS : [],
): Promise<void> {
  const f = await loadFile(msg.tenantId, msg.fileId);
  if (!f) return;
  // Already decided (a redelivery, or side effects that failed after the verdict): replay them.
  if (f.status !== "scanning") {
    if (isVerdict(f.status)) await settle(msg.tenantId, f, f.objectKey, provider.name);
    return;
  }
  let verdict: Verdict | null;
  try {
    verdict = (await contentVerdict(f)) ?? (await provider.scan(f.objectKey));
  } catch (e) {
    // A concurrent delivery decided first (and removed an infected object): settle like a redelivery.
    const now = await loadFile(msg.tenantId, msg.fileId);
    if (now && isVerdict(now.status))
      return settle(msg.tenantId, now, now.objectKey, provider.name);
    // Stays queued, never a silent clean: the sweeper retries and alerts when overdue.
    error("files: virus scan could not start", {
      fileId: f.id,
      error: e instanceof Error ? e.message : "unknown",
    });
    return;
  }
  if (verdict) await applyVerdict(msg.tenantId, f.id, verdict, provider.name);
  else if (recheckDelaysMs.length) void recheckScan(msg.tenantId, f.id, provider, recheckDelaysMs);
}

/** After a GuardDuty copy is submitted, look for the verdict soon (the sweep is once a minute). */
export const RECHECK_DELAYS_MS: readonly number[] = [5_000, 10_000, 20_000, 40_000];

/**
 * Re-ask the provider after each delay until a verdict lands; runs detached from the handler (so
 * it never holds the message past its ack deadline). Best effort: a restart or an error just
 * leaves the file queued for the sweeper, which stays the safety net. Never marks clean without
 * a verdict.
 */
export async function recheckScan(
  tenantId: string,
  fileId: string,
  provider: ScanProvider,
  delaysMs: readonly number[] = RECHECK_DELAYS_MS,
): Promise<Verdict | null> {
  for (const delay of delaysMs) {
    await new Promise((r) => setTimeout(r, delay));
    try {
      const f = await loadFile(tenantId, fileId);
      if (f?.status !== "scanning") return null; // decided elsewhere (sweep) or gone
      const verdict = (await contentVerdict(f)) ?? (await provider.scan(f.objectKey));
      if (verdict) {
        await applyVerdict(tenantId, fileId, verdict, provider.name);
        return verdict;
      }
    } catch (e) {
      warn("files: scan recheck failed", { fileId, error: e instanceof Error ? e.message : "?" });
      return null;
    }
  }
  return null;
}

export const _scan = new Subscription(fileUploaded, "files-virus-scan", {
  handler: (m) => onFileUploaded(m),
  ackDeadline: "120s",
});

// --- sweeper -----------------------------------------------------------------------------------------

/** Rows one run claims, the time it may spend on them, and how long an unreleased claim holds. */
const SWEEP_BATCH = 100;
const SWEEP_BUDGET_MS = 45_000;
const CLAIM_MS = 3 * 60_000;

/**
 * Ask the provider again for every queued file older than `minAgeMs` (local: a lost message;
 * GuardDuty: read the tag, or submit the copy again). Alerts once per file waiting longer than
 * OVERDUE_MINUTES, saying what to check.
 */
export async function sweepScans(
  provider: ScanProvider = scanProvider(),
  now = new Date(),
  minAgeMs = 30_000,
): Promise<{ settled: number; overdue: number }> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<
      {
        object_key: string;
        tenant_id: string;
        file_id: string;
        queued_at: Date;
        alerted_at: Date | null;
      }[]
    >(
      // Claimed rows are skipped by an overlapping run (a slow GuardDuty submission can outlast
      // the 1-minute schedule); a claim is released per row below, or lapses after CLAIM_MS.
      `UPDATE scan_queue SET claimed_at = ? WHERE object_key IN (
         SELECT object_key FROM scan_queue
          WHERE queued_at < ? AND (claimed_at IS NULL OR claimed_at < ?)
          ORDER BY queued_at LIMIT ${SWEEP_BATCH} FOR UPDATE SKIP LOCKED)
       RETURNING object_key, tenant_id::text, file_id::text, queued_at, alerted_at`,
      [now, new Date(now.getTime() - minAgeMs), new Date(now.getTime() - CLAIM_MS)],
    ),
  );
  rows.sort((a, b) => new Date(a.queued_at).getTime() - new Date(b.queued_at).getTime());
  const started = Date.now();
  let settled = 0;
  let overdue = 0;
  for (const r of rows) {
    // The rest stay claimed until CLAIM_MS lapses, then the next run takes them.
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    const tenantId = toPublicId("tenant", r.tenant_id);
    const fileId = toPublicId("file", r.file_id);
    let scanError = "";
    try {
      // Check the file first: a decided file (side effects failed after the verdict) or a removed
      // one is settled without asking the provider, whose copy / object may already be gone.
      const f = await loadFile(tenantId, fileId);
      if (f?.status !== "scanning") {
        await settle(tenantId, f, r.object_key, provider.name);
        settled++;
        continue;
      }
      const verdict = (await contentVerdict(f)) ?? (await provider.scan(r.object_key));
      if (verdict) {
        await applyVerdict(tenantId, fileId, verdict, provider.name);
        settled++;
        continue;
      }
    } catch (e) {
      scanError = e instanceof Error ? e.message : "unknown";
    }
    const age = now.getTime() - new Date(r.queued_at).getTime();
    const alert = age >= OVERDUE_MINUTES * 60_000 && !r.alerted_at;
    if (alert) {
      overdue++;
      error("files: virus-scan verdict overdue — the file stays undownloadable", {
        fileId,
        minutes: Math.round(age / 60_000),
        provider: provider.name,
        error: scanError,
        check: overdueCheck(provider.name),
      });
    }
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        "UPDATE scan_queue SET claimed_at = NULL, alerted_at = COALESCE(alerted_at, ?) WHERE object_key = ?",
        [alert ? now : null, r.object_key],
      ),
    );
  }
  return { settled, overdue };
}

export const scanSweep = api(
  { expose: false, method: "POST", path: "/internal/files/scan-sweep" },
  async (): Promise<{ settled: number; overdue: number }> => sweepScans(),
);

// --- stuck files (ACA-2192) -------------------------------------------------------------------------

/** A file queued for a verdict that this environment can never give. Ids only, never a name. */
export interface StuckScan {
  tenantId: string;
  fileId: string;
  purpose: string;
  queuedAt: string;
}

/** What one cleanup call answers. */
export interface StuckScanAnswer {
  files: StuckScan[];
  refused: number;
  /** More queue rows remain: call again with `after: next`. */
  more: boolean;
  /** Where the next call carries on; null when the queue was read to its end. */
  next: string | null;
  scannerConfigured: boolean;
}

/** Most stuck files one call lists or refuses; call again with `after: next` while `more` is true. */
const STUCK_BATCH = 200;

/**
 * Most queue rows one call reads, stuck or not (ACA-2224). Rows whose file is already decided or
 * gone are passed over, and `next` carries on after the last row read, so a long run of them can
 * never hold the cleanup at the same first page.
 */
const STUCK_READ_LIMIT = 5000;

/** Where a cleanup call stopped in the queue: `(queued_at, object_key)` of the last row read. */
type StuckCursor = { queuedAt: string; objectKey: string };

const encodeStuckCursor = (c: StuckCursor): string =>
  Buffer.from(JSON.stringify([c.queuedAt, c.objectKey])).toString("base64url");

function decodeStuckCursor(after: string | undefined): StuckCursor | null {
  if (!after) return null;
  try {
    const v = JSON.parse(Buffer.from(after, "base64url").toString("utf8")) as unknown;
    if (Array.isArray(v) && typeof v[0] === "string" && typeof v[1] === "string")
      return { queuedAt: v[0], objectKey: v[1] };
  } catch {
    // not a cursor: refused below
  }
  throw coded.invalidArgument("files_invalid_argument", "after is not a cursor from this cleanup");
}

interface StuckQueueRow {
  object_key: string;
  tenant_id: string;
  file_id: string;
  queued_at: Date;
  /** `queued_at` as Postgres writes it, full precision, for the cursor. */
  queued_key: string;
}

/** One page of the scan queue after `cursor`, oldest first (one academy, or every academy). */
async function stuckQueuePage(
  cursor: StuckCursor | null,
  tenantId: string | undefined,
  limit: number,
): Promise<StuckQueueRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (tenantId) {
    where.push("tenant_id = ?");
    params.push(fromPublicId("tenant", tenantId));
  }
  if (cursor) {
    where.push("(queued_at, object_key) > (?::timestamptz, ?)");
    params.push(cursor.queuedAt, cursor.objectKey);
  }
  return withGlobal(await getOrm(), (em) =>
    em.execute<StuckQueueRow[]>(
      `SELECT object_key, tenant_id::text, file_id::text, queued_at, queued_at::text AS queued_key
         FROM scan_queue
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY queued_at, object_key LIMIT ${limit}`,
      params,
    ),
  );
}

/** Whether a queue row's file is still waiting for a verdict. */
async function isStillScanning(r: StuckQueueRow): Promise<boolean> {
  const f = await loadFile(toPublicId("tenant", r.tenant_id), toPublicId("file", r.file_id));
  return f?.status === "scanning";
}

/**
 * Files stored before uploads were refused up front (ACA-2192) sit in `scanning` forever where no
 * scanner is configured. They are never served (`downloadUrl` answers only a clean file). This
 * lists them, or with `dryRun: false` refuses them: the stored object is removed, the file ends
 * `unscannable` (never downloadable), its queue row goes and the audit log records it. Never
 * marks anything clean. While a scanner is configured it refuses nothing: the sweeper decides
 * those files.
 */
export async function refuseStuckScans(
  opts: { dryRun?: boolean; tenantId?: string; after?: string } = {},
): Promise<StuckScanAnswer> {
  const dryRun = opts.dryRun !== false;
  const scannerConfigured = scanAvailable();
  let cursor = decodeStuckCursor(opts.after);
  // Read the queue in pages until a batch of stuck files is found, the read limit is reached or
  // the queue ends. Rows already decided or gone are passed over (ACA-2224), never re-read.
  const rows: StuckQueueRow[] = [];
  let stuck = 0;
  let more = false;
  read: while (true) {
    const page = await stuckQueuePage(cursor, opts.tenantId, STUCK_BATCH);
    for (const r of page) {
      if (stuck >= STUCK_BATCH || rows.length >= STUCK_READ_LIMIT) {
        more = true;
        break read;
      }
      rows.push(r);
      cursor = { queuedAt: r.queued_key, objectKey: r.object_key };
      if (await isStillScanning(r)) stuck++;
    }
    if (page.length < STUCK_BATCH) break;
  }
  const files: StuckScan[] = [];
  let refused = 0;
  // ACA-2222: one notice per affected record. A file attached to a record (`ownerId`) shares its
  // record's notice; a file without one is its own record.
  const records = new Map<
    string,
    { tenantId: string; fileId: string; purpose: string; uploaders: Set<string> }
  >();
  for (const r of rows) {
    const tenantId = toPublicId("tenant", r.tenant_id);
    const fileId = toPublicId("file", r.file_id);
    const f = await loadFile(tenantId, fileId);
    if (f?.status !== "scanning") continue; // decided (side effects pending) or gone: the sweeper's
    files.push({
      tenantId,
      fileId,
      purpose: f.purpose,
      queuedAt: new Date(r.queued_at).toISOString(),
    });
    if (dryRun || scannerConfigured) continue;
    const marked = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const row = await em.findOne(FileRow, { id: fileId as never });
      if (row?.status !== "scanning") return false;
      row.status = "unscannable";
      row.scannedAt = new Date();
      return true;
    });
    if (!marked) continue;
    await removeQuarantined(tenantId, r.object_key);
    await recordSystemAudit(tenantId, "Virus scan", {
      action: "file.quarantined",
      scopePath: "",
      target: { type: "file", id: fileId, label: "unscannable" },
      changes: [{ field: "scanner", after: "none", class: "internal" }],
      dedupeKey: `file.scanned:${fileId}`,
    });
    await dequeueScan(r.object_key);
    refused++;
    const recordKey = `${tenantId}:${f.ownerId ? `${f.purpose}:${f.ownerId}` : `file:${fileId}`}`;
    const rec = records.get(recordKey);
    if (rec) rec.uploaders.add(f.uploadedBy);
    else
      records.set(recordKey, {
        tenantId,
        fileId,
        purpose: f.purpose,
        uploaders: new Set([f.uploadedBy]),
      });
  }
  await notifyRefusedRecords([...records.values()]);
  return {
    files,
    refused,
    more,
    next: more && cursor ? encodeStuckCursor(cursor) : null,
    scannerConfigured,
  };
}

/**
 * Tell the uploader and the record's owners (the academy's `audit.view` holders, as for a
 * quarantined upload) once per affected record (ACA-2222). Ids only: the notice carries no file
 * name and no child name. A failed publish is logged; the files stay refused either way.
 */
async function notifyRefusedRecords(
  records: { tenantId: string; fileId: string; purpose: string; uploaders: Set<string> }[],
): Promise<void> {
  const viewers = new Map<string, string[]>();
  for (const rec of records) {
    if (!viewers.has(rec.tenantId)) viewers.set(rec.tenantId, await auditViewers(rec.tenantId));
    const [uploadedBy] = rec.uploaders;
    try {
      await fileQuarantined.publish({
        version: 1,
        dedupeKey: `file-refused-no-scanner:${rec.fileId}`,
        tenantId: rec.tenantId,
        fileId: rec.fileId,
        purpose: rec.purpose,
        verdict: "unscannable",
        reason: "no_scanner",
        uploadedBy: uploadedBy!,
        recipientUserIds: [...new Set([...rec.uploaders, ...viewers.get(rec.tenantId)!])],
        occurredAt: new Date().toISOString(),
      });
    } catch (e) {
      error("files: refused-file notice not sent", {
        fileId: rec.fileId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
}

/**
 * Ops (ACA-2192): list (default) or refuse the files stuck in `scanning` where no scanner is
 * configured. Internal only.
 */
export const refuseStuckScanFiles = api(
  { expose: false, method: "POST", path: "/internal/files/scan-refuse-stuck" },
  async (req: {
    /** false refuses them; anything else only lists. */
    dryRun?: boolean;
    /** One academy only (`ten_…`); every academy when absent. */
    tenantId?: string;
    /** The previous answer's `next`: carry on after the rows it read. */
    after?: string;
  }): Promise<StuckScanAnswer> =>
    refuseStuckScans({ dryRun: req.dryRun, tenantId: req.tenantId, after: req.after }),
);

/**
 * Whether this environment accepts uploads at all (`scanAvailable`, ACA-2222). The demo-world
 * seed asks before its file steps and skips them, with a logged count, where it answers false
 * (staging-gcp until its scanner is deployed), so staging can be reseeded. It answers the
 * care-files write gate (ACA-3142), so the flag `files.careFiles.requireScanner` ON answers false
 * too. Internal only.
 */
export const uploadsAvailable = api(
  { expose: false, method: "GET", path: "/internal/files/uploads-available" },
  async (): Promise<{ available: boolean }> => ({ available: await careUploadsOpen() }),
);
