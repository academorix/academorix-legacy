import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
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

  it("a scanning file attaches to its record but its bytes stay sealed until a verdict", async () => {
    const g = { authData: w.guardian };
    const r = await uploaded();
    await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, g);
    const ownerId = newPublicId("activityComment");
    // The record can carry the file while it is checked (clients keep composing)...
    const attached = await files.attachFiles({ fileIds: [r.file.id], ownerId, readers: [] }, g);
    expect(attached.files[0]?.status).toBe("scanning");
    // ...but nobody, the uploader included, gets a URL before a provider says clean.
    expect(await code(files.downloadUrl({ fileId: r.file.id }, g))).toBe("failed_precondition");
    await onFileUploaded({
      version: 1,
      dedupeKey: "attach-scanning",
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "document",
      ownerId,
      mime: "application/pdf",
      sizeBytes: r.file.sizeBytes,
      occurredAt: new Date().toISOString(),
    });
    expect((await files.downloadUrl({ fileId: r.file.id }, g)).url).toMatch(/^https?:\/\//);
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

  it("an academy logo (brand_logo), once attached to the academy, reads for every member", async () => {
    const bytes = Buffer.from("\x89PNG logo");
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "brand_logo",
        name: "logo.png",
        mime: "image/png",
        sizeBytes: bytes.length,
      },
      { authData: w.owner },
    );
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    await careFiles.upload(row.objectKey, bytes, { contentType: "image/png" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.owner },
    );
    await onFileUploaded({
      version: 1,
      dedupeKey: "logo",
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "brand_logo",
      ownerId: null,
      mime: "image/png",
      sizeBytes: bytes.length,
      occurredAt: new Date().toISOString(),
    });
    // Not attached yet: only the uploader.
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: w.guardian }))).toBe(
      "not_found",
    );
    await files.attachFiles(
      { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
      { authData: w.owner },
    );
    expect(
      (await files.downloadUrl({ fileId: r.file.id }, { authData: w.guardian })).url,
    ).toBeTruthy();
    expect(
      (await files.downloadUrl({ fileId: r.file.id }, { authData: w.coach })).url,
    ).toBeTruthy();
    // Another academy never reads it.
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
  });
});

describe("removeOwnedFiles", () => {
  it("removes an owner's files of that purpose only; they stop downloading", async () => {
    const g = { authData: w.guardian };
    const ownerId = newPublicId("activityComment");
    const one = await uploaded();
    const two = await uploaded();
    for (const r of [one, two])
      await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, g);
    await files.attachFiles({ fileIds: [one.file.id, two.file.id], ownerId, readers: [] }, g);
    // Uploaded as "document": an "activity_attachment" removal leaves them alone.
    expect(
      (await files.removeOwnedFiles({ ownerId, purpose: "activity_attachment" }, g)).removed,
    ).toBe(0);
    expect((await files.removeOwnedFiles({ ownerId, purpose: "document" }, g)).removed).toBe(2);
    expect(await code(files.downloadUrl({ fileId: one.file.id }, g))).toBe("not_found");
    const left = await withTenant(await getOrm(), w.guardian, (em) =>
      em.count(FileRow, { ownerId }),
    );
    expect(left).toBe(0);
  });
});

describe("providerHandoff (dispute evidence → Stripe, ADR 0012)", () => {
  async function evidence(bytes = Buffer.from("%PDF-1.4 dispute evidence")) {
    const o = { authData: w.owner };
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "dispute_evidence",
        name: "receipt.pdf",
        mime: "application/pdf",
        sizeBytes: bytes.length,
      },
      o,
    );
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
    const done = await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, o);
    return { id: r.file.id, sizeBytes: done.sizeBytes, bytes };
  }
  const scanned = (id: string, sizeBytes: number) =>
    onFileUploaded({
      version: 1,
      dedupeKey: `x-${id}`,
      tenantId: w.tenantId,
      fileId: id,
      purpose: "dispute_evidence",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes,
      occurredAt: new Date().toISOString(),
    });

  it("hands the bytes of a clean, attached file to a caller with disputes.manage only", async () => {
    const o = { authData: w.owner };
    const ownerId = newPublicId("dispute");
    const f = await evidence();
    await files.attachFiles({ fileIds: [f.id], ownerId, readers: [] }, o);
    const req = { fileId: f.id, ownerId, purpose: "dispute_evidence" };
    // Still being checked: refused with a message a person can act on.
    expect(await code(files.providerHandoff(req, o))).toBe("failed_precondition");
    await scanned(f.id, f.sizeBytes);
    const got = await files.providerHandoff(req, o);
    expect(Buffer.from(got.contentBase64, "base64").equals(f.bytes)).toBe(true);
    expect(got.file).toMatchObject({ name: "receipt.pdf", mime: "application/pdf", url: null });
    // Not the owning record, another purpose, a family, another academy: not found.
    expect(
      await code(files.providerHandoff({ ...req, ownerId: newPublicId("dispute") }, o)),
    ).toBe("not_found");
    expect(await code(files.providerHandoff({ ...req, purpose: "document" }, o))).toBe(
      "not_found",
    );
    expect(await code(files.providerHandoff(req, { authData: w.guardian }))).toBe("not_found");
    expect(await code(files.providerHandoff(req, { authData: B.owner }))).toBe("not_found");
  });

  it("never hands off a file that is not attached to a record", async () => {
    const o = { authData: w.owner };
    const f = await evidence();
    await scanned(f.id, f.sizeBytes);
    expect(
      await code(
        files.providerHandoff(
          { fileId: f.id, ownerId: newPublicId("dispute"), purpose: "dispute_evidence" },
          o,
        ),
      ),
    ).toBe("not_found");
  });
});
