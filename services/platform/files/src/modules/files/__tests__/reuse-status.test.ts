import { createHash } from "node:crypto";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { REUSE_WINDOW_MS } from "../functions/reuse.function";
import { onFileUploaded } from "../actions/scan.action";

/*
 * M10: `GET /files/:fileId/status` answers where a file stands for whoever may read it, without
 * signing a download; a file still scanning is an answer, not an error.
 * M11: an identical re-upload by the same person reuses their recent clean file (a new row and
 * object, the earlier verdict); never across people or academies, never after the window, never
 * when the stored bytes don't match the fingerprint.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

let A: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  A = await opsWorld("fre");
  B = await opsWorld("freb");
});

function request(who: AuthData, bytes: Buffer, withSha = true) {
  return files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "document",
      name: "birth-certificate.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
      sha256: withSha ? sha(bytes) : null,
    },
    { authData: who },
  );
}

/** A full upload that ends clean; answers the file id. */
async function cleanUpload(w: OpsWorld, who: AuthData, bytes: Buffer): Promise<string> {
  const r = await request(who, bytes);
  if (r.reused) return r.file.id;
  const row = await withTenant(await getOrm(), who, (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
  const done = await files.completeUpload(
    { idempotencyKey: idem(), fileId: r.file.id },
    { authData: who },
  );
  await onFileUploaded({
    version: 1,
    dedupeKey: `t:${r.file.id}`,
    tenantId: w.tenantId,
    fileId: r.file.id,
    purpose: "document",
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: done.sizeBytes,
    occurredAt: new Date().toISOString(),
  });
  return r.file.id;
}

const unique = (label: string) => Buffer.from(`%PDF-1.4 ${label} ${idem()}`);

describe("file status (M10)", () => {
  it("answers scanning as a status, then clean; signs nothing", async () => {
    const bytes = unique("status");
    const r = await request(A.guardian, bytes, false);
    const row = await withTenant(await getOrm(), A.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: A.guardian },
    );
    const scanning = await files.fileStatus({ fileId: r.file.id }, { authData: A.guardian });
    expect(scanning.status).toBe("scanning");
    expect(scanning.url).toBeNull();
    await onFileUploaded({
      version: 1,
      dedupeKey: `s:${r.file.id}`,
      tenantId: A.tenantId,
      fileId: r.file.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: bytes.length,
      occurredAt: new Date().toISOString(),
    });
    expect((await files.fileStatus({ fileId: r.file.id }, { authData: A.guardian })).status).toBe(
      "clean",
    );
  });

  it("follows the read rule: another family and another academy get not_found", async () => {
    const id = await cleanUpload(A, A.guardian, unique("rule"));
    expect(await code(files.fileStatus({ fileId: id }, { authData: A.otherGuardian }))).toBe(
      "not_found",
    );
    expect((await files.fileStatus({ fileId: id }, { authData: A.frontDesk })).status).toBe(
      "clean",
    );
    for (const who of [B.owner, B.frontDesk, B.guardian])
      expect(await code(files.fileStatus({ fileId: id }, { authData: who }))).toBe("not_found");
  });
});

describe("identical re-upload (M11)", () => {
  it("reuses the caller's own recent clean file: a new clean row, no upload URL", async () => {
    const bytes = unique("reuse");
    const first = await cleanUpload(A, A.guardian, bytes);
    const again = await request(A.guardian, bytes);
    expect(again.reused).toBe(true);
    expect(again.uploadUrl).toBeNull();
    expect(again.file.status).toBe("clean");
    expect(again.file.id).not.toBe(first);
    const [a, b] = await withTenant(await getOrm(), A.guardian, (em) =>
      Promise.all([
        em.findOneOrFail(FileRow, { id: first as never }),
        em.findOneOrFail(FileRow, { id: again.file.id as never }),
      ]),
    );
    expect(b.objectKey).not.toBe(a.objectKey);
    expect(b.scannedAt?.getTime()).toBe(a.scannedAt?.getTime());
    expect((await careFiles.download(b.objectKey)).equals(bytes)).toBe(true);
    expect(
      (await files.downloadUrl({ fileId: again.file.id }, { authData: A.guardian })).url,
    ).toBeTruthy();
  });

  it("never reuses another person's file, even in the same academy", async () => {
    const bytes = unique("other-person");
    await cleanUpload(A, A.guardian, bytes);
    const r = await request(A.otherGuardian, bytes);
    expect(r.reused ?? false).toBe(false);
    expect(r.uploadUrl).toMatch(/^https?:\/\//);
    expect(r.file.status).toBe("pending");
  });

  it("isolation: academy B never reuses academy A's file", async () => {
    const bytes = unique("cross-tenant");
    await cleanUpload(A, A.guardian, bytes);
    const r = await request(B.guardian, bytes);
    expect(r.reused ?? false).toBe(false);
    expect(r.file.status).toBe("pending");
  });

  it("not after the window, and not when the stored bytes don't match the fingerprint", async () => {
    const old = unique("old");
    const oldId = await cleanUpload(A, A.guardian, old);
    await withTenant(await getOrm(), A.guardian, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: oldId as never });
      row.scannedAt = new Date(Date.now() - REUSE_WINDOW_MS - 60_000);
      await em.flush();
    });
    expect((await request(A.guardian, old)).reused ?? false).toBe(false);

    const real = unique("tampered");
    const id = await cleanUpload(A, A.guardian, real);
    const row = await withTenant(await getOrm(), A.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: id as never }),
    );
    // Same length, other bytes: the fingerprint no longer matches what is stored.
    const swapped = Buffer.from(real);
    swapped[swapped.length - 1] = swapped[swapped.length - 1]! ^ 1;
    await careFiles.upload(row.objectKey, swapped, { contentType: "application/pdf" });
    expect((await request(A.guardian, real)).reused ?? false).toBe(false);
  });
});
