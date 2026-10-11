import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { authAs, grant, idem } from "../lib/testing";
import { opsWorld, type OpsWorld } from "../scheduling/test-world";
import { careFiles } from "./bucket";
import { FileRow } from "./entities";
import { onFileUploaded } from "./scan";
import { getOrm } from "./orm";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fil");
  B = await opsWorld("filb");
});

async function uploaded(who = () => w.guardian, bytes = Buffer.from("%PDF-1.4 test")) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "document",
      name: "passport.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
    },
    { authData: who() },
  );
  const row = await withTenant(await getOrm(), who(), (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
  return r;
}

describe("files", () => {
  it("rejects a wrong type or an oversize file before any URL is signed", async () => {
    const g = { authData: w.guardian };
    expect(
      await code(
        files.requestUpload(
          {
            idempotencyKey: idem(),
            purpose: "document",
            name: "x.exe",
            mime: "application/x-msdownload",
            sizeBytes: 10,
          },
          g,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        files.requestUpload(
          {
            idempotencyKey: idem(),
            purpose: "document",
            name: "big.pdf",
            mime: "application/pdf",
            sizeBytes: 11 * 1024 * 1024,
          },
          g,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("signed upload → complete → scan → signed download for the uploader only", async () => {
    const r = await uploaded();
    expect(r.uploadUrl).toMatch(/^https?:\/\//);
    expect(r.file.status).toBe("pending");
    const done = await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.guardian },
    );
    expect(done.status).toBe("scanning");
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: w.guardian }))).toBe(
      "failed_precondition",
    );
    await onFileUploaded({
      version: 1,
      dedupeKey: "x",
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: done.sizeBytes,
      occurredAt: new Date().toISOString(),
    });
    const dl = await files.downloadUrl({ fileId: r.file.id }, { authData: w.guardian });
    expect(dl.url).toMatch(/^https?:\/\//);
    expect(dl.file.url).toBeNull();
    // Another family: not found. Document staff: allowed.
    expect(
      await code(files.downloadUrl({ fileId: r.file.id }, { authData: w.otherGuardian })),
    ).toBe("not_found");
    expect(
      (await files.downloadUrl({ fileId: r.file.id }, { authData: w.frontDesk })).url,
    ).toBeTruthy();
  });

  it("a size mismatch is refused and nothing is attachable before completion", async () => {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "message",
        name: "a.png",
        mime: "image/png",
        sizeBytes: 999,
      },
      { authData: w.headCoach },
    );
    expect(
      await code(
        files.completeUpload(
          { idempotencyKey: idem(), fileId: r.file.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        files.attachFiles(
          { fileIds: [r.file.id], ownerId: "msg_x", readers: [] },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    const row = await withTenant(await getOrm(), w.headCoach, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    await careFiles.upload(row.objectKey, Buffer.from("tiny"), { contentType: "image/png" });
    expect(
      await code(
        files.completeUpload(
          { idempotencyKey: idem(), fileId: r.file.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("isolation: tenant B can't complete, read or download A's file; RLS fails closed", async () => {
    const r = await uploaded();
    expect(
      await code(
        files.completeUpload(
          { idempotencyKey: idem(), fileId: r.file.id },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      (await files.fileInfo({ fileIds: [r.file.id] }, { authData: B.owner })).files,
    ).toHaveLength(0);
    const conn = (await getOrm()).em.fork().getConnection();
    expect((await conn.execute("SELECT count(*)::int AS n FROM files"))[0]?.n).toBe(0);
    await expect((await getOrm()).em.fork().find(FileRow, {})).rejects.toThrow(/filter 'tenant'/);
    const stranger = authAs({ tenantID: w.tenantId, grants: [grant("guardian", w.rootPath)] });
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: stranger }))).toBe(
      "not_found",
    );
  });
});
