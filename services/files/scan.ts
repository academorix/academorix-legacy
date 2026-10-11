import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import { envConfig, type EnvName } from "../lib/env-config";
import { authAs } from "../lib/synthetic-auth";
import { recordSystemAudit } from "./audit-publish";
import { careFiles } from "./bucket";
import { FileRow } from "./entities";
import { fileQuarantined, fileUploaded, type FileUploadedV1 } from "./events";
import { getOrm } from "./orm";
import { deleteObject, objectTags, putObject, type S3Target } from "./s3";

/*
 * Virus scanning (S.62, docs/adr/0002-malware-scanning-guardduty.md).
 *
 * A completed upload is `scanning` and sits in `scan_queue` until a verdict lands; it is never
 * downloadable before (`downloadUrl` answers failed_precondition). Two providers behind
 * `ScanProvider`:
 *
 *   local     (encore run / encore test) — reads the object and answers at once, deterministically:
 *             the EICAR test string anywhere in the bytes ⇒ infected, else clean.
 *   guardduty (staging / production) — `care-files` is Encore-managed, so GuardDuty Malware
 *             Protection for S3 can't attach to it. The object is copied to a scan-staging bucket
 *             in our AWS account (eu-west-1, the app's region, 1-day expiry) that GuardDuty
 *             protects; its `GuardDutyMalwareScanStatus` tag is the verdict, read by the sweeper,
 *             then the copy is deleted. Credentials: `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`.
 *
 * Verdicts: clean ⇒ downloadable. infected / unscannable ⇒ quarantined: the object is removed,
 * the file is never downloadable, the uploader and the academy's `audit.view` holders are
 * notified (`file-quarantined`) and the audit log records it. The sweeper (every minute) asks
 * the provider again for every queued file and alerts once (log.error) for any file still
 * waiting after OVERDUE_MINUTES.
 */

export type Verdict = "clean" | "infected" | "unscannable";

export interface ScanProvider {
  readonly name: "local" | "guardduty";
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

/** Scan-staging buckets (non-secret; created by the owner, docs/OWNER-ACTIONS.md §5). */
const SCAN_BUCKET: Record<EnvName, string> = {
  local: "",
  test: "",
  staging: "academorix-scan-staging",
  production: "academorix-scan-prod",
};
const SCAN_REGION = "eu-west-1";

const scanKeyId = secret("ScanAwsAccessKeyId");
const scanKeySecret = secret("ScanAwsSecretAccessKey");

const read = (s: () => string) => {
  try {
    return s() || "";
  } catch {
    return "";
  }
};

/** The scan-staging target, or null until the bucket and both secrets exist here. */
export function scanTarget(env: EnvName = envConfig().name): S3Target | null {
  const bucket = SCAN_BUCKET[env];
  const accessKeyId = read(scanKeyId);
  const secretAccessKey = read(scanKeySecret);
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return { bucket, region: SCAN_REGION, accessKeyId, secretAccessKey };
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
      if (!verdict) log.error("files: GuardDuty could not scan an upload", { status });
      return verdict;
    },
  };
}

export function scanProvider(): ScanProvider {
  const env = envConfig().name;
  return env === "local" || env === "test" ? localProvider : guardDutyProvider();
}

/** Minutes a file may wait for a verdict before the sweeper alerts. */
export const OVERDUE_MINUTES = 15;

// --- queue -------------------------------------------------------------------------------------------

/** Queue an object for a verdict (from `completeUpload`). */
export async function enqueueScan(tenantId: string, fileId: string, objectKey: string) {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO scan_queue (object_key, tenant_id, file_id, queued_at) VALUES (?, ?, ?, now())
       ON CONFLICT (object_key) DO NOTHING`,
      [objectKey, fromPublicId("tenant", tenantId), fromPublicId("file", fileId)],
    ),
  );
}

/** Drop a queued object (a verdict landed, or the file was deleted). */
export async function dequeueScan(objectKey: string) {
  await withGlobal(await getOrm(), (em) =>
    em.execute("DELETE FROM scan_queue WHERE object_key = ?", [objectKey]),
  );
}

// --- verdicts ----------------------------------------------------------------------------------------

/**
 * Record a verdict for a `scanning` file (any other status: a no-op, so redeliveries and a late
 * second verdict change nothing). Answers the status the file ends in, or null if unknown.
 */
export async function applyVerdict(
  tenantId: string,
  fileId: string,
  verdict: Verdict,
  source: ScanProvider["name"],
): Promise<string | null> {
  const orm = await getOrm();
  const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const f = await em.findOne(FileRow, { id: fileId as never });
    if (!f) return null;
    if (f.status !== "scanning") return { status: f.status, fresh: false, f };
    f.status = verdict;
    f.scannedAt = new Date();
    return { status: verdict, fresh: true, f };
  });
  if (!done) return null;
  const { f } = done;
  if (!done.fresh) {
    await dequeueScan(f.objectKey);
    return done.status;
  }
  if (verdict !== "clean")
    await careFiles
      .remove(f.objectKey)
      .catch((e) => log.warn("files: quarantine remove failed", { fileId, error: String(e) }));
  await recordSystemAudit(tenantId, "Virus scan", {
    action: verdict === "clean" ? "file.scanned" : "file.quarantined",
    scopePath: "",
    target: { type: "file", id: f.id, label: verdict },
    changes: [{ field: "scanner", after: source, class: "internal" }],
    dedupeKey: `file.scanned:${f.id}`,
  });
  if (verdict !== "clean") {
    log.warn("files: upload quarantined", { fileId, purpose: f.purpose, verdict, source });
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
  await dequeueScan(f.objectKey);
  return verdict;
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
    log.error("files: quarantine recipients unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
}

/** Handler of `files-virus-scan` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onFileUploaded(
  msg: FileUploadedV1,
  provider: ScanProvider = scanProvider(),
): Promise<void> {
  const f = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    em.findOne(FileRow, { id: msg.fileId as never }),
  );
  if (!f || f.status !== "scanning") return;
  await enqueueScan(msg.tenantId, f.id, f.objectKey);
  let verdict: Verdict | null;
  try {
    verdict = await provider.scan(f.objectKey);
  } catch (e) {
    // Stays queued, never a silent clean: the sweeper retries and alerts when overdue.
    log.error("files: virus scan could not start", {
      fileId: f.id,
      error: e instanceof Error ? e.message : "unknown",
    });
    return;
  }
  if (verdict) await applyVerdict(msg.tenantId, f.id, verdict, provider.name);
}

export const _scan = new Subscription(fileUploaded, "files-virus-scan", {
  handler: (m) => onFileUploaded(m),
});

// --- sweeper -----------------------------------------------------------------------------------------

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
      "SELECT object_key, tenant_id::text, file_id::text, queued_at, alerted_at FROM scan_queue WHERE queued_at < ? ORDER BY queued_at LIMIT 500",
      [new Date(now.getTime() - minAgeMs)],
    ),
  );
  let settled = 0;
  let overdue = 0;
  for (const r of rows) {
    const tenantId = toPublicId("tenant", r.tenant_id);
    const fileId = toPublicId("file", r.file_id);
    let error = "";
    try {
      const verdict = await provider.scan(r.object_key);
      if (verdict) {
        await applyVerdict(tenantId, fileId, verdict, provider.name);
        settled++;
        continue;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "unknown";
    }
    const age = now.getTime() - new Date(r.queued_at).getTime();
    if (age < OVERDUE_MINUTES * 60_000 || r.alerted_at) continue;
    overdue++;
    log.error("files: virus-scan verdict overdue — the file stays undownloadable", {
      fileId,
      minutes: Math.round(age / 60_000),
      provider: provider.name,
      error,
      check:
        "ScanAwsAccessKeyId / ScanAwsSecretAccessKey are set, GuardDuty Malware Protection for S3 protects the scan-staging bucket with object tagging on, and the IAM user may s3:PutObject / s3:GetObjectTagging / s3:DeleteObject on it",
    });
    await withGlobal(await getOrm(), (em) =>
      em.execute("UPDATE scan_queue SET alerted_at = ? WHERE object_key = ?", [now, r.object_key]),
    );
  }
  return { settled, overdue };
}

export const scanSweep = api(
  { expose: false, method: "POST", path: "/internal/files/scan-sweep" },
  async (): Promise<{ settled: number; overdue: number }> => sweepScans(),
);

export const _scanSweep = new CronJob("files-scan-sweep", {
  title: "Read virus-scan verdicts for queued uploads; alert when one is overdue",
  every: "1m",
  endpoint: scanSweep,
});
