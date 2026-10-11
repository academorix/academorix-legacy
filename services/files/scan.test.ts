import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../lib/testing";
import { opsWorld, type OpsWorld } from "../scheduling/test-world";
import { careFiles } from "./bucket";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import {
  acceptScanResult,
  guardDutyProvider,
  localVerdict,
  onFileUploaded,
  sweepScans,
  type ScanProvider,
} from "./scan";

/* Virus scanning (S.62): every state — scanning, clean, infected, unscannable, overdue. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const EICAR = Buffer.from(
  ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!", "$H+H*"].join(""),
  "latin1",
);

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fsc");
});

async function completed(bytes = Buffer.from("%PDF-1.4 test")) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "document",
      name: "form.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
    },
    { authData: w.guardian },
  );
  const row = await withTenant(await getOrm(), w.guardian, (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
  return files.completeUpload(
    { idempotencyKey: idem(), fileId: r.file.id },
    { authData: w.guardian },
  );
}

const uploadedMsg = (fileId: string, sizeBytes: number) => ({
  version: 1 as const,
  dedupeKey: `file-uploaded:${fileId}`,
  tenantId: w.tenantId,
  fileId,
  purpose: "document",
  ownerId: null,
  mime: "application/pdf",
  sizeBytes,
  occurredAt: new Date().toISOString(),
});

const statusOf = async (id: string) =>
  (
    await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: id as never }),
    )
  ).status;

const queueRow = async (id: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ alerted_at: Date | null }[]>(
        "SELECT alerted_at FROM scan_queue WHERE file_id = ?",
        [fromPublicId("file", id)],
      ),
    )
  )[0] ?? null;

const keyOf = (id: string) => `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", id)}`;

const guardDutyEvent = (id: string, scanResultStatus: string) =>
  JSON.stringify({
    version: "0",
    source: "aws.guardduty",
    "detail-type": "GuardDuty Malware Protection Object Scan Result",
    detail: {
      scanStatus: "COMPLETED",
      resourceType: "S3_OBJECT",
      s3ObjectDetails: { bucketName: "care-files", objectKey: keyOf(id) },
      scanResultDetails: { scanResultStatus, threats: null },
    },
  });

describe("virus scan", () => {
  it("the local scanner is deterministic: EICAR ⇒ infected, anything else ⇒ clean", () => {
    expect(localVerdict(EICAR)).toBe("infected");
    expect(localVerdict(Buffer.concat([Buffer.from("%PDF-1.4 "), EICAR]))).toBe("infected");
    expect(localVerdict(Buffer.from("%PDF-1.4 hello"))).toBe("clean");
  });

  it("a completed upload is queued and not downloadable until a verdict", async () => {
    const f = await completed();
    expect(f.status).toBe("scanning");
    expect(await queueRow(f.id)).not.toBeNull();
    expect(await code(files.downloadUrl({ fileId: f.id }, { authData: w.guardian }))).toBe(
      "failed_precondition",
    );
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes));
    expect(await statusOf(f.id)).toBe("clean");
    expect(await queueRow(f.id)).toBeNull();
    expect((await files.downloadUrl({ fileId: f.id }, { authData: w.guardian })).url).toBeTruthy();
  });

  it("EICAR is quarantined: object removed, never downloadable or attachable", async () => {
    const f = await completed(EICAR);
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes));
    expect(await statusOf(f.id)).toBe("infected");
    expect(await queueRow(f.id)).toBeNull();
    expect(await careFiles.exists(keyOf(f.id))).toBe(false);
    expect(await code(files.downloadUrl({ fileId: f.id }, { authData: w.guardian }))).toBe(
      "failed_precondition",
    );
    expect(
      await code(
        files.attachFiles(
          { fileIds: [f.id], ownerId: "msg_x", readers: [] },
          { authData: w.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    // A redelivery changes nothing.
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes));
    expect(await statusOf(f.id)).toBe("infected");
  });

  it("GuardDuty: no verdict on upload; the result webhook needs the shared secret", async () => {
    const f = await completed();
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes), guardDutyProvider);
    expect(await statusOf(f.id)).toBe("scanning");
    const body = guardDutyEvent(f.id, "NO_THREATS_FOUND");
    expect(await acceptScanResult("k1", null, body)).toEqual({
      status: 503,
      outcome: "not_configured",
    });
    expect(await acceptScanResult("wrong", "k1", body)).toEqual({
      status: 401,
      outcome: "unauthorized",
    });
    expect(await acceptScanResult("", "k1", body)).toEqual({
      status: 401,
      outcome: "unauthorized",
    });
    expect(await statusOf(f.id)).toBe("scanning");
    expect(await acceptScanResult("k1", "k1", body)).toEqual({ status: 200, outcome: "applied" });
    expect(await statusOf(f.id)).toBe("clean");
    expect((await files.downloadUrl({ fileId: f.id }, { authData: w.guardian })).url).toBeTruthy();
  });

  it("GuardDuty: THREATS_FOUND ⇒ infected, UNSUPPORTED ⇒ unscannable, FAILED ⇒ still scanning", async () => {
    const a = await completed();
    const b = await completed();
    const c = await completed();
    await acceptScanResult("k", "k", guardDutyEvent(a.id, "THREATS_FOUND"));
    expect(await statusOf(a.id)).toBe("infected");
    expect(await careFiles.exists(keyOf(a.id))).toBe(false);
    await acceptScanResult("k", "k", guardDutyEvent(b.id, "UNSUPPORTED"));
    expect(await statusOf(b.id)).toBe("unscannable");
    expect(await code(files.downloadUrl({ fileId: b.id }, { authData: w.guardian }))).toBe(
      "failed_precondition",
    );
    expect((await acceptScanResult("k", "k", guardDutyEvent(c.id, "FAILED"))).outcome).toBe(
      "scan_failed",
    );
    expect(await statusOf(c.id)).toBe("scanning");
    expect(await queueRow(c.id)).not.toBeNull();
    // Other events are ignored; a clean verdict can't undo a quarantine.
    expect(
      (await acceptScanResult("k", "k", JSON.stringify({ source: "aws.s3", detail: {} }))).outcome,
    ).toBe("ignored");
    expect((await acceptScanResult("k", "k", "not json")).status).toBe(400);
    await acceptScanResult("k", "k", guardDutyEvent(a.id, "NO_THREATS_FOUND"));
    expect(await statusOf(a.id)).toBe("infected");
  });

  it("the sweeper re-scans a lost message and alerts once on an overdue verdict", async () => {
    const lost = await completed(EICAR);
    const local: ScanProvider = {
      name: "local",
      scan: async (k) => (k === keyOf(lost.id) ? "infected" : null),
    };
    await sweepScans(local, new Date(Date.now() + 2 * 60_000));
    expect(await statusOf(lost.id)).toBe("infected");

    const slow = await completed();
    const waiting: ScanProvider = { name: "guardduty", scan: async () => null };
    const later = new Date(Date.now() + 20 * 60_000);
    expect((await sweepScans(waiting, later)).overdue).toBeGreaterThanOrEqual(1);
    expect((await queueRow(slow.id))?.alerted_at).not.toBeNull();
    expect((await sweepScans(waiting, later)).overdue).toBe(0);
    expect(await statusOf(slow.id)).toBe("scanning");
  });
});
