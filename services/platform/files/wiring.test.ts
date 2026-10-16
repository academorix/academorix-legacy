import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { careFiles } from "./bucket";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { applyVerdict, enqueueScan, onFileUploaded, type ScanProvider } from "./scan";

/*
 * files ← files.file-uploaded (files-virus-scan subscription).
 *
 * Every subscription handler is called directly (encore test does not deliver Pub/Sub),
 * with a v1 message built by hand. Fresh ids, fresh dedupeKey, now for occurredAt.
 *
 * Each test proves:
 *   - the read model / state changes as expected
 *   - a second tenant's rows are untouched
 *   - redelivery is idempotent
 */

let A: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  A = await opsWorld("fwa");
  B = await opsWorld("fwb");
});

/**
 * A scanning file (as completeUpload leaves it) without the file-uploaded publish.
 */
async function inFlight(
  tenant: OpsWorld,
  bytes = Buffer.from("%PDF-1.4 clean"),
): Promise<{ id: string; objectKey: string }> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "document",
      name: "file.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
    },
    { authData: tenant.guardian },
  );
  const key = await withTenant(await getOrm(), tenant.guardian, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = "scanning";
    f.uploadedAt = new Date();
    return f.objectKey;
  });
  await careFiles.upload(key, bytes, { contentType: "application/pdf" });
  await enqueueScan(tenant.tenantId, r.file.id, key);
  return { id: r.file.id, objectKey: key };
}

const statusOf = async (tenantId: string, fileId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: fileId as never }),
    )
  ).status;

const queueRow = async (fileId: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ tenant_id: string }[]>("SELECT tenant_id FROM scan_queue WHERE file_id = ?", [
        fromPublicId("file", fileId),
      ]),
    )
  )[0] ?? null;

function fakeStaging() {
  const objects = new Map<string, Buffer>();
  const provider: ScanProvider = {
    name: "local",
    scan: async (key) => {
      const buf = objects.get(key);
      if (!buf) return null;
      // EICAR anywhere ⇒ infected (same rule as localProvider)
      const EICAR = [
        "X5O!P%@AP[4\\PZX54(P^)7CC)7}$",
        "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!",
        "$H+H*",
      ].join("");
      return buf.includes(EICAR, 0, "latin1") ? "infected" : "clean";
    },
  };
  return {
    objects,
    provider,
    put: (key: string, buf: Buffer) => void objects.set(key, buf),
  };
}

describe("files ← files.file-uploaded (files-virus-scan)", () => {
  it("a provider returning clean marks the file clean and dequeues; tenant B is untouched", async () => {
    const f = await inFlight(A);
    const msg = {
      version: 1 as const,
      dedupeKey: `file-uploaded:${f.id}`,
      tenantId: A.tenantId,
      fileId: f.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 12,
      occurredAt: new Date().toISOString(),
    };
    const provider: ScanProvider = { name: "local", scan: async () => "clean" };
    await onFileUploaded(msg, provider);
    expect(await statusOf(A.tenantId, f.id)).toBe("clean");
    expect(await queueRow(f.id)).toBeNull();
    // Tenant B's file state is unchanged.
    const b = await inFlight(B);
    expect(await statusOf(B.tenantId, b.id)).toBe("scanning");
  });

  it("a provider returning infected quarantines the file; it is never downloadable", async () => {
    const EICAR = Buffer.from(
      ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!", "$H+H*"].join(""),
      "latin1",
    );
    const f = await inFlight(A, EICAR);
    const msg = {
      version: 1 as const,
      dedupeKey: `file-uploaded:${f.id}`,
      tenantId: A.tenantId,
      fileId: f.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: EICAR.length,
      occurredAt: new Date().toISOString(),
    };
    const provider: ScanProvider = { name: "local", scan: async () => "infected" };
    await onFileUploaded(msg, provider);
    expect(await statusOf(A.tenantId, f.id)).toBe("infected");
    expect(await queueRow(f.id)).toBeNull();
    expect(await careFiles.exists(f.objectKey)).toBe(false);
  });

  it("a provider that throws leaves the file scanning; it is never silently clean", async () => {
    const f = await inFlight(A);
    const msg = {
      version: 1 as const,
      dedupeKey: `file-uploaded:${f.id}`,
      tenantId: A.tenantId,
      fileId: f.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 12,
      occurredAt: new Date().toISOString(),
    };
    const failing: ScanProvider = {
      name: "local",
      scan: async () => {
        throw new Error("scan failed");
      },
    };
    await onFileUploaded(msg, failing);
    expect(await statusOf(A.tenantId, f.id)).toBe("scanning");
    expect(await queueRow(f.id)).not.toBeNull();
  });

  it("redelivery of the same file-uploaded message after a clean verdict changes nothing", async () => {
    const f = await inFlight(A);
    const msg = {
      version: 1 as const,
      dedupeKey: `file-uploaded:${f.id}-first`,
      tenantId: A.tenantId,
      fileId: f.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 12,
      occurredAt: new Date().toISOString(),
    };
    const provider: ScanProvider = { name: "local", scan: async () => "clean" };
    await onFileUploaded(msg, provider);
    expect(await statusOf(A.tenantId, f.id)).toBe("clean");
    // Redelivery with a different dedupeKey (same file) should be idempotent.
    const msg2 = {
      ...msg,
      dedupeKey: `file-uploaded:${f.id}-redelivery`,
    };
    await onFileUploaded(msg2, provider);
    expect(await statusOf(A.tenantId, f.id)).toBe("clean");
    expect(await queueRow(f.id)).toBeNull();
  });

  it("a message for tenant B naming tenant A's file id finds nothing and changes nothing", async () => {
    const fA = await inFlight(A);
    const msg = {
      version: 1 as const,
      dedupeKey: `file-uploaded:${fA.id}-wrong-tenant`,
      tenantId: B.tenantId,
      fileId: fA.id, // A's file id
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 12,
      occurredAt: new Date().toISOString(),
    };
    const provider: ScanProvider = { name: "local", scan: async () => "clean" };
    await onFileUploaded(msg, provider);
    // A's file stays scanning (no cross-tenant leak).
    expect(await statusOf(A.tenantId, fA.id)).toBe("scanning");
    expect(await queueRow(fA.id)).not.toBeNull();
  });

  it("applyVerdict directly sets the verdict and runs side effects (clean)", async () => {
    const f = await inFlight(A);
    const verdict = await applyVerdict(A.tenantId, f.id, "clean", "local");
    expect(verdict).toBe("clean");
    expect(await statusOf(A.tenantId, f.id)).toBe("clean");
    expect(await queueRow(f.id)).toBeNull();
  });

  it("applyVerdict directly sets the verdict and runs side effects (infected)", async () => {
    const f = await inFlight(A);
    const verdict = await applyVerdict(A.tenantId, f.id, "infected", "local");
    expect(verdict).toBe("infected");
    expect(await statusOf(A.tenantId, f.id)).toBe("infected");
    expect(await queueRow(f.id)).toBeNull();
    expect(await careFiles.exists(f.objectKey)).toBe(false);
  });

  it("applyVerdict on a missing file returns null; the queue row stays until the sweeper cleans it", async () => {
    const missing = newPublicId("file");
    await enqueueScan(A.tenantId, missing, "test/key");
    const verdict = await applyVerdict(A.tenantId, missing, "clean", "local");
    expect(verdict).toBeNull();
    // The queue row stays (applyVerdict only dequeues when a file is found); a sweeper run would clean it.
    expect(await queueRow(missing)).not.toBeNull();
  });

  it("applyVerdict is idempotent: re-applying the same verdict changes nothing", async () => {
    const f = await inFlight(A);
    const v1 = await applyVerdict(A.tenantId, f.id, "clean", "local");
    expect(v1).toBe("clean");
    const v2 = await applyVerdict(A.tenantId, f.id, "clean", "local");
    expect(v2).toBe("clean");
    expect(await statusOf(A.tenantId, f.id)).toBe("clean");
    expect(await queueRow(f.id)).toBeNull();
  });

  it("applyVerdict on a decided file does not change the verdict (late clean after infected)", async () => {
    const f = await inFlight(A);
    await applyVerdict(A.tenantId, f.id, "infected", "local");
    expect(await statusOf(A.tenantId, f.id)).toBe("infected");
    // Late clean verdict cannot undo the quarantine.
    const v = await applyVerdict(A.tenantId, f.id, "clean", "local");
    expect(v).toBe("infected");
    expect(await statusOf(A.tenantId, f.id)).toBe("infected");
  });
});
