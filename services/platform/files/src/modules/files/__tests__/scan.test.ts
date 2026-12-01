import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { fakeScan } from "../../../__tests__/fake-scan";
import { fileQuarantined } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { signV4 } from "../functions/s3.function";
import {
  applyVerdict,
  enqueueScan,
  GUARDDUTY_TAG,
  guardDutyProvider,
  localVerdict,
  NOT_CONFIGURED,
  onFileUploaded,
  recheckScan,
  scanProvider,
  scanTarget,
  sweepScans,
  type ScanStore,
  type ScanProvider,
} from "../actions/scan.action";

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

/**
 * A file in `scanning` exactly as `completeUpload` leaves it (row + queue + object), without the
 * `file-uploaded` publish — so the local subscription can't race a test's own provider.
 */
async function inFlight(bytes = Buffer.from("%PDF-1.4 test")) {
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
  const key = await withTenant(await getOrm(), w.guardian, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = "scanning";
    f.uploadedAt = new Date();
    return f.objectKey;
  });
  await careFiles.upload(key, bytes, { contentType: "application/pdf" });
  await enqueueScan(w.tenantId, r.file.id, key);
  return { id: r.file.id, sizeBytes: bytes.length };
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

/** An in-memory scan-staging bucket: `tag(key, status)` plays GuardDuty. */
function fakeStaging() {
  const objects = new Map<string, Map<string, string>>();
  const store: ScanStore = {
    tags: async (_t, key) => objects.get(key) ?? null,
    put: async (_t, key) => void objects.set(key, new Map()),
    remove: async (_t, key) => void objects.delete(key),
  };
  const target = () => ({
    bucket: "scan",
    region: "eu-west-1",
    accessKeyId: "a",
    secretAccessKey: "b",
  });
  return {
    objects,
    provider: guardDutyProvider(target, store),
    tag: (key: string, status: string) => objects.get(key)?.set(GUARDDUTY_TAG, status),
  };
}

describe("virus scan", () => {
  it("the local scanner is deterministic: EICAR ⇒ infected, anything else ⇒ clean", () => {
    expect(localVerdict(EICAR)).toBe("infected");
    expect(localVerdict(Buffer.concat([Buffer.from("%PDF-1.4 "), EICAR]))).toBe("infected");
    expect(localVerdict(Buffer.from("%PDF-1.4 hello"))).toBe("clean");
  });

  it("a completed upload is queued and not downloadable until a verdict", async () => {
    const done = await completed();
    expect(done.status).toBe("scanning");
    expect(await queueRow(done.id)).not.toBeNull(); // queued in the same transaction
    const f = await inFlight();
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

  it("a delivery that loses the race to a concurrent verdict settles it instead of failing", async () => {
    const f = await inFlight(EICAR);
    // The other delivery committed `infected` and removed the object before this scan read it.
    const racing: ScanProvider = {
      name: "local",
      scan: async (key) => {
        await withTenant(await getOrm(), w.guardian, async (em) => {
          (await em.findOneOrFail(FileRow, { id: f.id as never })).status = "infected";
        });
        await careFiles.remove(key);
        throw new Error("object not found");
      },
    };
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes), racing);
    expect(await statusOf(f.id)).toBe("infected");
    expect(await queueRow(f.id)).toBeNull();
  });

  it("GuardDuty: the upload is copied to scan-staging and stays scanning until the tag lands", async () => {
    const g = fakeStaging();
    const f = await inFlight();
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes), g.provider, []);
    expect(await statusOf(f.id)).toBe("scanning");
    expect(g.objects.has(keyOf(f.id))).toBe(true);
    expect(await g.provider.scan(keyOf(f.id))).toBeNull(); // submitted, no tag yet
    g.tag(keyOf(f.id), "NO_THREATS_FOUND");
    await sweepScans(g.provider, new Date(Date.now() + 60_000));
    expect(await statusOf(f.id)).toBe("clean");
    expect(g.objects.has(keyOf(f.id))).toBe(false); // the copy is deleted
    expect(await queueRow(f.id)).toBeNull();
    expect((await files.downloadUrl({ fileId: f.id }, { authData: w.guardian })).url).toBeTruthy();
  });

  it("GuardDuty: THREATS_FOUND ⇒ infected, UNSUPPORTED ⇒ unscannable, FAILED ⇒ resubmitted", async () => {
    const g = fakeStaging();
    const [a, b, c] = [await inFlight(), await inFlight(), await inFlight()];
    for (const x of [a, b, c]) await onFileUploaded(uploadedMsg(x.id, x.sizeBytes), g.provider, []);
    g.tag(keyOf(a.id), "THREATS_FOUND");
    g.tag(keyOf(b.id), "UNSUPPORTED");
    g.tag(keyOf(c.id), "FAILED");
    await sweepScans(g.provider, new Date(Date.now() + 60_000));
    expect(await statusOf(a.id)).toBe("infected");
    expect(await careFiles.exists(keyOf(a.id))).toBe(false);
    expect(await statusOf(b.id)).toBe("unscannable");
    expect(await code(files.downloadUrl({ fileId: b.id }, { authData: w.guardian }))).toBe(
      "failed_precondition",
    );
    // FAILED is never a verdict: the copy is dropped, the file stays queued and is sent again.
    expect(await statusOf(c.id)).toBe("scanning");
    expect(await queueRow(c.id)).not.toBeNull();
    expect(g.objects.has(keyOf(c.id))).toBe(false);
    await sweepScans(g.provider, new Date(Date.now() + 60_000));
    expect(g.objects.get(keyOf(c.id))?.size).toBe(0);
    // A late clean verdict can't undo a quarantine.
    expect(await applyVerdict(w.tenantId, a.id, "clean", "guardduty")).toBe("infected");
    expect(await statusOf(a.id)).toBe("infected");
  });

  it("recheck: a verdict that lands after submission settles the file without the sweep", async () => {
    const av = fakeScan();
    try {
      const f = await inFlight();
      av.failNext("pending");
      av.failNext("pending");
      const provider = scanProvider();
      await onFileUploaded(uploadedMsg(f.id, f.sizeBytes), provider, []);
      expect(await statusOf(f.id)).toBe("scanning");
      // Third look answers clean (unscripted); two pending looks first, never clean without a verdict.
      expect(await recheckScan(w.tenantId, f.id, provider, [0, 0, 0])).toBe("clean");
      expect(await statusOf(f.id)).toBe("clean");
      expect(await queueRow(f.id)).toBeNull();
    } finally {
      av.restore();
    }
  });

  it("recheck: still pending after every delay leaves the file scanning and queued", async () => {
    const av = fakeScan();
    try {
      const f = await inFlight();
      for (let i = 0; i < 3; i++) av.failNext("pending");
      const provider = scanProvider();
      expect(await recheckScan(w.tenantId, f.id, provider, [0, 0])).toBeNull();
      expect(await statusOf(f.id)).toBe("scanning");
      expect(await queueRow(f.id)).not.toBeNull();
    } finally {
      av.restore();
    }
  });

  it("recheck: a provider error stops quietly (the sweep retries)", async () => {
    const av = fakeScan();
    try {
      const f = await inFlight();
      av.failNext("error");
      const provider = scanProvider();
      expect(await recheckScan(w.tenantId, f.id, provider, [0, 0])).toBeNull();
      expect(await statusOf(f.id)).toBe("scanning");
    } finally {
      av.restore();
    }
  });

  it("GuardDuty unconfigured: no scan, no clean; the file waits and the overdue alert fires", async () => {
    expect(scanTarget("test")).toBeNull();
    expect(scanTarget("prod")).toBeNull(); // no secrets in tests
    const off = guardDutyProvider(() => null);
    await expect(off.scan("x/y")).rejects.toThrow(NOT_CONFIGURED);
    const f = await inFlight();
    await onFileUploaded(uploadedMsg(f.id, f.sizeBytes), off, []);
    expect(await statusOf(f.id)).toBe("scanning");
    const r = await sweepScans(off, new Date(Date.now() + 20 * 60_000));
    expect(r.overdue).toBeGreaterThanOrEqual(1);
    expect(await statusOf(f.id)).toBe("scanning");
  });

  it("SigV4 matches AWS's published S3 example (GET object)", () => {
    // AWS's documentation example credentials, not a real key.
    const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const auth = signV4({
      method: "GET",
      path: "/test.txt",
      query: "",
      headers: {
        host: "examplebucket.s3.amazonaws.com",
        range: "bytes=0-9",
        "x-amz-content-sha256": empty,
        "x-amz-date": "20130524T000000Z",
      },
      payloadHash: empty,
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    });
    expect(auth).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("a side effect failing after the verdict commits is replayed by the next sweep", async () => {
    const f = await inFlight(EICAR);
    const publish = vi
      .spyOn(fileQuarantined, "publish")
      .mockRejectedValueOnce(new Error("pubsub down"));
    try {
      await expect(onFileUploaded(uploadedMsg(f.id, f.sizeBytes))).rejects.toThrow("pubsub down");
      expect(await statusOf(f.id)).toBe("infected"); // the verdict committed …
      expect(await queueRow(f.id)).not.toBeNull(); // … and the file stays queued
      // The provider is never asked again: the object is already gone.
      const never: ScanProvider = {
        name: "local",
        scan: async () => {
          throw new Error("provider called for a decided file");
        },
      };
      await sweepScans(never, new Date(Date.now() + 60_000));
      expect(await queueRow(f.id)).toBeNull();
      const sent = publish.mock.calls.filter(([m]) => m.fileId === f.id);
      expect(sent).toHaveLength(2);
      expect(sent[1]![0]).toMatchObject({
        dedupeKey: `file-quarantined:${f.id}`,
        verdict: "infected",
      });
    } finally {
      publish.mockRestore();
    }
  });

  it("a queued file whose row is gone is dequeued, not retried forever", async () => {
    const f = await inFlight();
    await withTenant(await getOrm(), w.guardian, (em) =>
      em.nativeDelete(FileRow, { id: f.id as never }),
    );
    const never: ScanProvider = {
      name: "local",
      scan: async () => {
        throw new Error("provider called for a removed file");
      },
    };
    await sweepScans(never, new Date(Date.now() + 60_000));
    expect(await queueRow(f.id)).toBeNull();
  });

  it("the sweeper re-scans a lost message and alerts once on an overdue verdict", async () => {
    const lost = await completed(EICAR);
    const local: ScanProvider = {
      name: "local",
      scan: async (k) => (k === keyOf(lost.id) ? "infected" : null),
    };
    await sweepScans(local, new Date(Date.now() + 2 * 60_000));
    expect(await statusOf(lost.id)).toBe("infected");

    const slow = await inFlight();
    const waiting: ScanProvider = { name: "guardduty", scan: async () => null };
    const later = new Date(Date.now() + 20 * 60_000);
    expect((await sweepScans(waiting, later)).overdue).toBeGreaterThanOrEqual(1);
    expect((await queueRow(slow.id))?.alerted_at).not.toBeNull();
    expect((await sweepScans(waiting, later)).overdue).toBe(0);
    expect(await statusOf(slow.id)).toBe("scanning");
  });
});
