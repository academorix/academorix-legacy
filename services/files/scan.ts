import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import { envConfig } from "../lib/env-config";
import { authAs } from "../lib/synthetic-auth";
import { safeEqual } from "../lib/token-crypto";
import { recordSystemAudit } from "./audit-publish";
import { careFiles } from "./bucket";
import { FileRow } from "./entities";
import { fileQuarantined, fileUploaded, type FileUploadedV1 } from "./events";
import { getOrm } from "./orm";

/*
 * Virus scanning (S.62, docs/adr/0002-malware-scanning-guardduty.md).
 *
 * A completed upload is `scanning` and sits in `scan_queue` until a verdict lands; it is never
 * downloadable before (`downloadUrl` answers failed_precondition). Two providers behind
 * `ScanProvider`:
 *
 *   local     (encore run / encore test) — reads the object and answers at once, deterministically:
 *             the EICAR test string anywhere in the bytes ⇒ infected, else clean.
 *   guardduty (staging / production) — AWS GuardDuty Malware Protection for S3 scans the object
 *             in the bucket Encore provisions (same account and region; nothing leaves AWS). Its
 *             EventBridge "Object Scan Result" event is forwarded by an API destination to
 *             `POST /files/scan-results`, authenticated with the shared secret
 *             `FilesScanWebhookSecret` in the `x-scan-webhook-secret` header. No S3 SDK: the
 *             tag GuardDuty also writes is not read (the no-storage-SDK rule).
 *
 * Verdicts: clean ⇒ downloadable. infected / unscannable ⇒ quarantined: the object is removed,
 * the file is never downloadable, the uploader and the academy's `audit.view` holders are
 * notified (`file-quarantined`) and the audit log records it. The sweeper (every 5 min) re-scans
 * queued files with the local provider (a lost message) and, with GuardDuty, alerts once
 * (log.error) for any file still waiting after OVERDUE_MINUTES.
 */

export type Verdict = "clean" | "infected" | "unscannable";

export interface ScanProvider {
  readonly name: "local" | "guardduty";
  /** A verdict now, or null when it arrives later (GuardDuty → webhook). */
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

export const guardDutyProvider: ScanProvider = { name: "guardduty", scan: async () => null };

export function scanProvider(): ScanProvider {
  const env = envConfig().name;
  return env === "local" || env === "test" ? localProvider : guardDutyProvider;
}

/** Minutes a file may wait for a GuardDuty verdict before the sweeper alerts. */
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

async function dequeue(objectKey: string) {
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
    await dequeue(f.objectKey);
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
  await dequeue(f.objectKey);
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
  const verdict = await provider.scan(f.objectKey);
  if (verdict) await applyVerdict(msg.tenantId, f.id, verdict, provider.name);
}

export const _scan = new Subscription(fileUploaded, "files-virus-scan", {
  handler: (m) => onFileUploaded(m),
});

// --- GuardDuty result webhook --------------------------------------------------------------------

const webhookSecret = secret("FilesScanWebhookSecret");

function configuredSecret(): string | null {
  try {
    return webhookSecret() || null;
  } catch {
    return null;
  }
}

const GUARDDUTY_RESULT = "GuardDuty Malware Protection Object Scan Result";
const KEY_RE = /^([0-9a-f-]{36})\/([0-9a-f-]{36})$/;

export type ResultOutcome =
  | "applied"
  | "ignored"
  | "unknown_file"
  | "scan_failed"
  | "unauthorized"
  | "not_configured";

/**
 * One GuardDuty scan-result event (exported for tests: the configured secret is passed in).
 * NO_THREATS_FOUND ⇒ clean · THREATS_FOUND ⇒ infected · UNSUPPORTED ⇒ unscannable ·
 * ACCESS_DENIED / FAILED ⇒ left `scanning` (a configuration or transient failure — never a
 * silent clean); the sweeper's overdue alert surfaces it.
 */
export async function acceptScanResult(
  presented: string,
  configured: string | null,
  body: string,
): Promise<{ status: number; outcome: ResultOutcome }> {
  if (!configured) return { status: 503, outcome: "not_configured" };
  if (!presented || !safeEqual(presented, configured))
    return { status: 401, outcome: "unauthorized" };
  let e: {
    source?: string;
    "detail-type"?: string;
    detail?: {
      s3ObjectDetails?: { objectKey?: string };
      scanResultDetails?: { scanResultStatus?: string };
    };
  };
  try {
    e = JSON.parse(body);
  } catch {
    return { status: 400, outcome: "ignored" };
  }
  if (e.source !== "aws.guardduty" || e["detail-type"] !== GUARDDUTY_RESULT)
    return { status: 200, outcome: "ignored" };
  const key = e.detail?.s3ObjectDetails?.objectKey ?? "";
  const m = KEY_RE.exec(key);
  if (!m) return { status: 200, outcome: "ignored" };
  const result = e.detail?.scanResultDetails?.scanResultStatus;
  const verdict: Verdict | null =
    result === "NO_THREATS_FOUND"
      ? "clean"
      : result === "THREATS_FOUND"
        ? "infected"
        : result === "UNSUPPORTED"
          ? "unscannable"
          : null;
  if (!verdict) {
    log.error("files: GuardDuty could not scan an upload", { objectKey: key, result });
    return { status: 200, outcome: "scan_failed" };
  }
  const status = await applyVerdict(
    toPublicId("tenant", m[1]!),
    toPublicId("file", m[2]!),
    verdict,
    "guardduty",
  );
  return { status: 200, outcome: status ? "applied" : "unknown_file" };
}

async function readBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : c;
    size += b.length;
    if (size > 64_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * `POST /files/scan-results` — PUBLIC by necessity (EventBridge API destination → us);
 * authenticated by the shared secret header, compared in constant time. 503 until configured.
 */
export const scanResult = api.raw(
  { expose: true, auth: false, method: "POST", path: "/files/scan-results", sensitive: true },
  async (req, resp) => {
    let r: { status: number; outcome: ResultOutcome };
    try {
      const h = req.headers["x-scan-webhook-secret"];
      r = await acceptScanResult(
        Array.isArray(h) ? (h[0] ?? "") : (h ?? ""),
        configuredSecret(),
        await readBody(req),
      );
    } catch (e) {
      log.error("files: scan result intake failed", {
        error: e instanceof Error ? e.message : "unknown",
      });
      r = { status: 500, outcome: "ignored" };
    }
    if (r.outcome === "not_configured")
      log.error("files: scan result received but FilesScanWebhookSecret is not set");
    resp.statusCode = r.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify({ outcome: r.outcome }));
  },
);

// --- sweeper -----------------------------------------------------------------------------------------

/**
 * Re-check queued files older than a minute. Local: scan again (the message was lost). GuardDuty:
 * alert once per file waiting longer than OVERDUE_MINUTES, saying what to check.
 */
export async function sweepScans(
  provider: ScanProvider = scanProvider(),
  now = new Date(),
): Promise<{ rescanned: number; overdue: number }> {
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
      [new Date(now.getTime() - 60_000)],
    ),
  );
  let rescanned = 0;
  let overdue = 0;
  for (const r of rows) {
    const tenantId = toPublicId("tenant", r.tenant_id);
    const fileId = toPublicId("file", r.file_id);
    try {
      const verdict = await provider.scan(r.object_key);
      if (verdict) {
        await applyVerdict(tenantId, fileId, verdict, provider.name);
        rescanned++;
        continue;
      }
    } catch (e) {
      log.warn("files: re-scan failed", { fileId, error: String(e) });
    }
    const age = now.getTime() - new Date(r.queued_at).getTime();
    if (age < OVERDUE_MINUTES * 60_000 || r.alerted_at) continue;
    overdue++;
    log.error("files: virus-scan verdict overdue — the file stays undownloadable", {
      fileId,
      minutes: Math.round(age / 60_000),
      provider: provider.name,
      check:
        "GuardDuty Malware Protection for S3 is enabled on the care-files bucket, the EventBridge rule targets POST /files/scan-results, and FilesScanWebhookSecret matches the connection's header",
      secretConfigured: configuredSecret() !== null,
    });
    await withGlobal(await getOrm(), (em) =>
      em.execute("UPDATE scan_queue SET alerted_at = ? WHERE object_key = ?", [now, r.object_key]),
    );
  }
  return { rescanned, overdue };
}

export const scanSweep = api(
  { expose: false, method: "POST", path: "/internal/files/scan-sweep" },
  async (): Promise<{ rescanned: number; overdue: number }> => sweepScans(),
);

export const _scanSweep = new CronJob("files-scan-sweep", {
  title: "Re-check uploads waiting for a virus-scan verdict; alert when one is overdue",
  every: "5m",
  endpoint: scanSweep,
});
