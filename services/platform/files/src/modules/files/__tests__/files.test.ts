import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { brandAssets, careFiles } from "../../../infra/buckets";
import { forgetIdempotency, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { FileRow } from "../../../database/entities/entities";
import { onFileUploaded } from "../actions/scan.action";
import { getOrm } from "../../../database/orm";
import { issueUploadUrl, storeUpload } from "../actions/upload.action";
import { UPLOAD_TOKEN_PARAM } from "../actions/upload-url";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/**
 * The upload token of a minted upload URL. Since 32c0764d58 (ACA-2952 f2) it rides the query,
 * `<api>/file-uploads?t=<token>`, never the last path segment; a URL without one fails loudly here
 * instead of answering a quiet 404 that a refusal assertion would read as a pass.
 */
const tokenOf = (url: string | null): string => {
  const token = url ? new URL(url).searchParams.get(UPLOAD_TOKEN_PARAM) : null;
  if (!token) throw new Error("expected an upload URL that carries its token");
  return token;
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
  it("a retried request with the same key gets the same pending row, even when the cache lost it", async () => {
    const key = idem();
    const req = {
      idempotencyKey: key,
      purpose: "document",
      name: "retry.pdf",
      mime: "application/pdf",
      sizeBytes: 10,
    };
    const first = await files.requestUpload(req, { authData: w.guardian });
    await forgetIdempotency(idempotencyStore, {
      tenant: w.guardian.tenantID!,
      actor: idempotencyActor(w.guardian),
      op: "requestUpload",
      key,
    });
    const again = await files.requestUpload(req, { authData: w.guardian });
    expect(again.file.id).toBe(first.file.id);
    expect(again.uploadUrl).toBeTruthy();
  });

  it("a second member who reuses the first member's Idempotency-Key gets their own upload, never the first one's answer", async () => {
    const key = idem();
    const req = {
      idempotencyKey: key,
      purpose: "document",
      name: "shared-key.pdf",
      mime: "application/pdf",
      sizeBytes: 10,
    };
    const a = await files.requestUpload(req, { authData: w.guardian });
    const b = await files.requestUpload(req, { authData: w.owner });
    expect(b.file.id).not.toBe(a.file.id);
    expect(b.file.uploadedBy).toBe(w.owner.userID);
    // The first member's own retry still replays their upload, while it is pending.
    const again = await files.requestUpload(req, { authData: w.guardian });
    expect(again.file.id).toBe(a.file.id);
    expect(again.uploadUrl).toBeTruthy();
  });

  it("a replay while pending signs a fresh link; after complete it signs none, and no link can overwrite the stored object", async () => {
    const bytes = Buffer.from("%PDF-1.4 original bytes");
    const req = {
      idempotencyKey: idem(),
      purpose: "document",
      name: "replay.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
    };
    const first = await files.requestUpload(req, { authData: w.guardian });
    const second = await files.requestUpload(req, { authData: w.guardian });
    expect(second.file.id).toBe(first.file.id);
    expect(second.uploadUrl).toBeTruthy();
    expect(second.uploadUrl).not.toBe(first.uploadUrl);
    expect((await storeUpload(tokenOf(first.uploadUrl), "application/pdf", bytes)).status).toBe(
      200,
    );
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: first.file.id },
      { authData: w.guardian },
    );
    const row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: first.file.id as never }),
    );
    // Replay after complete: the current file, no link.
    const late = await files.requestUpload(req, { authData: w.guardian });
    expect(late.file.id).toBe(first.file.id);
    expect(late.file.status).not.toBe("pending");
    expect(late.uploadUrl).toBeNull();
    // The link signed before completion, and a link minted for the finished file, both refuse.
    const evil = Buffer.from("%PDF-1.4 EVIL  bytes!!!");
    expect(evil.length).toBe(bytes.length);
    expect((await storeUpload(tokenOf(second.uploadUrl), "application/pdf", evil)).status).toBe(
      404,
    );
    const forged = await issueUploadUrl({
      objectKey: row.objectKey,
      mime: "application/pdf",
      sizeBytes: bytes.length,
      fileId: first.file.id,
      tenantId: w.guardian.tenantID!,
    });
    const refused = await storeUpload(tokenOf(forged), "application/pdf", evil);
    expect(refused.status).toBe(404);
    expect(refused.message).toBe(
      (await storeUpload("a".repeat(43), "application/pdf", evil)).message,
    );
    expect((await careFiles.download(row.objectKey)).toString()).toBe(bytes.toString());
  });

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
    // Another family: not found. Document staff: a child's document opens only from its record,
    // reason first (ACA-3225), so the generic route refuses them while the flag is not a stored
    // OFF, attached or not; nobody but its granted readers and its uploader reads it here.
    expect(
      await code(files.downloadUrl({ fileId: r.file.id }, { authData: w.otherGuardian })),
    ).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: w.frontDesk }))).toBe(
      "failed_precondition",
    );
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

  it("an attached, clean academy logo is copied to the public brand-assets bucket (15.31)", async () => {
    const bytes = Buffer.from("\x89PNG public logo");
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
    expect(r.file.url).toBeNull();
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    await careFiles.upload(row.objectKey, bytes, { contentType: "image/png" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.owner },
    );
    // Attached while still scanning: no address yet (ACA-1081), and the object isn't public.
    const [att] = (
      await files.attachFiles(
        { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
        { authData: w.owner },
      )
    ).files;
    expect(att!.status).toBe("scanning");
    expect(att!.url).toBeNull();
    expect(await brandAssets.exists(row.objectKey)).toBe(false);
    await onFileUploaded({
      version: 1,
      dedupeKey: "public-logo",
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "brand_logo",
      ownerId: w.tenantId,
      mime: "image/png",
      sizeBytes: bytes.length,
      occurredAt: new Date().toISOString(),
    });
    expect(Buffer.from(await brandAssets.download(row.objectKey)).equals(bytes)).toBe(true);
    // Clean: now the address is handed out.
    const [after] = (await files.fileInfo({ fileIds: [r.file.id] }, { authData: w.owner })).files;
    expect(after!.url).toBe(brandAssets.publicUrl(row.objectKey));
  });

  it("no other purpose ever reaches the public bucket", async () => {
    const { file } = await uploaded();
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: file.id },
      { authData: w.guardian },
    );
    const row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: file.id as never }),
    );
    const [att] = (
      await files.attachFiles(
        { fileIds: [file.id], ownerId: newPublicId("document"), readers: [] },
        { authData: w.guardian },
      )
    ).files;
    expect(att!.url).toBeNull();
    expect(await brandAssets.exists(row.objectKey)).toBe(false);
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
