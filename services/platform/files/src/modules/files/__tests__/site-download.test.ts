import { createHash } from "node:crypto";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onFileUploaded } from "../actions/scan.action";
import { hasPdfMagic, NOT_A_PDF_CODE } from "../functions/pdf-magic.function";
import { storeUpload } from "../actions/upload.action";

/*
 * Academy website downloads (`site_download`, sites revamp wave 3f): a PDF only, at most 10 MB,
 * scan-gated, attached to the site for good, and signed for the public only through its owner
 * (marketing `GET /sites/download/:key`). A website picture can also be stored by marketing itself
 * (`storeGenerated`, the picture of a video or post link), owned by the site.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const upload = (mime: string, sizeBytes = 1000) =>
  files.requestUpload(
    { idempotencyKey: idem(), purpose: "site_download", name: "timetable.pdf", mime, sizeBytes },
    { authData: w.owner },
  );

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fsd");
});

describe("site_download uploads", () => {
  it("takes a PDF only, up to 10 MB", async () => {
    for (const mime of ["image/jpeg", "text/html", "application/zip"])
      expect(await code(upload(mime)), mime).toBe("invalid_argument");
    expect(await code(upload("application/pdf"))).toBe("ok");
    expect(await code(upload("application/pdf", 10 * 1024 * 1024 + 1))).toBe("invalid_argument");
  });

  it("belongs to one site for good; signed through its owner once clean", async () => {
    const r = await upload("application/pdf");
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      f.status = "clean";
      f.uploadedAt = new Date();
    });
    await files.attachFiles(
      { fileIds: [r.file.id], ownerId: "site", readers: [], purposes: ["site_download"] },
      { authData: w.owner },
    );
    // A second owner is refused like a missing file.
    expect(
      await code(
        files.attachFiles(
          { fileIds: [r.file.id], ownerId: "other", readers: [], purposes: ["site_download"] },
          { authData: w.owner },
        ),
      ),
    ).toBe("not_found");
    const signed = await files.ownedFileUrl(
      { fileId: r.file.id, ownerId: "site", purpose: "site_download" },
      { authData: w.owner },
    );
    expect(signed.url).toMatch(/^https?:\/\//);
  });

  it("marketing may store a website picture it copied itself, owned by the site", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
    const { file } = await files.storeGenerated(
      {
        purpose: "site_image",
        ownerId: "site",
        name: "youtube-picture.jpeg",
        mime: "image/jpeg",
        base64: jpeg.toString("base64"),
      },
      { authData: w.owner },
    );
    expect(file).toMatchObject({ purpose: "site_image", status: "scanning" });
    expect(
      await code(
        files.storeGenerated(
          {
            purpose: "site_image",
            ownerId: "site",
            name: "x.svg",
            mime: "image/svg+xml",
            base64: Buffer.from("<svg/>").toString("base64"),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

/*
 * Finding 47: a declared `application/pdf` is only a claim; the bytes must start with `%PDF-`.
 */
describe("site_download content check (%PDF- magic)", () => {
  const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 0x20)]);
  const HTML = Buffer.from("<html><script>alert(1)</script></html>" + " ".repeat(100));
  const tokenOf = (url: string | null) => {
    if (!url) throw new Error("expected an upload URL for a fresh upload");
    return url.split("/").pop()!;
  };
  /**
   * ACA-2218: the upload link now refuses bytes that are not a PDF (content-sniff.ts). The checks
   * below are the later defences, so such bytes go straight into the bucket, as for a file stored
   * before the link checked them.
   */
  const storedBefore = async (fileId: string, bytes: Buffer) => {
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: fileId as never }),
    );
    await careFiles.upload(row.objectKey, bytes, { contentType: "application/pdf" });
  };
  const send = async (bytes: Buffer) => {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "site_download",
        name: "timetable.pdf",
        mime: "application/pdf",
        sizeBytes: bytes.length,
      },
      { authData: w.owner },
    );
    const put = await storeUpload(tokenOf(r.uploadUrl), "application/pdf", bytes);
    if (hasPdfMagic(bytes)) expect(put.status).toBe(200);
    else {
      expect(put.status).toBe(415);
      await storedBefore(r.file.id, bytes);
    }
    return r;
  };

  it("recognises the marker, allowing a little junk before it", () => {
    expect(hasPdfMagic(PDF)).toBe(true);
    expect(hasPdfMagic(Buffer.concat([Buffer.from("\n\n"), PDF]))).toBe(true);
    expect(hasPdfMagic(HTML)).toBe(false);
    expect(hasPdfMagic(Buffer.from("PK\u0003\u0004zip"))).toBe(false);
    expect(hasPdfMagic(Buffer.alloc(0))).toBe(false);
    // The marker deep inside a file does not count.
    expect(hasPdfMagic(Buffer.concat([Buffer.alloc(2000, 0x20), PDF]))).toBe(false);
  });

  it("completes a real PDF and refuses an HTML file labelled as a PDF, with the catalogue code", async () => {
    const good = await send(PDF);
    const done = await files.completeUpload(
      { idempotencyKey: idem(), fileId: good.file.id },
      { authData: w.owner },
    );
    expect(done.status).toBe("scanning");

    const bad = await send(HTML);
    let refused: { code?: string; message?: string } = {};
    try {
      await files.completeUpload(
        { idempotencyKey: idem(), fileId: bad.file.id },
        { authData: w.owner },
      );
    } catch (e) {
      refused = e as { code?: string; message?: string };
    }
    expect(refused.code).toBe("invalid_argument");
    expect(refused.message).toMatch(/isn't a PDF/);
    expect(NOT_A_PDF_CODE).toBe("files_website_download_is_not_a_pdf");
  });

  it("the scan layer quarantines a download whose bytes are not a PDF, whatever the provider says", async () => {
    const r = await send(HTML);
    // Skip the completeUpload refusal: put the row straight into the scan, as a redelivered message would.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      f.status = "scanning";
      f.uploadedAt = new Date();
    });
    await onFileUploaded({
      version: 1,
      dedupeKey: `pdf:${r.file.id}`,
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "site_download",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: HTML.length,
      occurredAt: new Date().toISOString(),
    });
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    expect(row.status).toBe("unscannable");
  });

  it("an identical file reused from another purpose still gets the PDF check", async () => {
    // First stored for a purpose with no content rule (a document), clean and inside the reuse window.
    const bytes = Buffer.from(`<html><script>alert(1)</script></html> ${idem()}`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const ask = (purpose: string) =>
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose,
          name: "timetable.pdf",
          mime: "application/pdf",
          sizeBytes: bytes.length,
          sha256,
        },
        { authData: w.owner },
      );
    const first = await ask("document");
    expect((await storeUpload(tokenOf(first.uploadUrl), "application/pdf", bytes)).status).toBe(
      415,
    );
    await storedBefore(first.file.id, bytes);
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: first.file.id },
      { authData: w.owner },
    );
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: first.file.id as never });
      f.status = "clean";
      f.scannedAt = new Date();
    });

    // The same bytes as a website download are refused, not copied as a clean file.
    let refused: { code?: string; message?: string } = {};
    try {
      await ask("site_download");
    } catch (e) {
      refused = e as { code?: string; message?: string };
    }
    expect(refused.code).toBe("invalid_argument");
    expect(refused.message).toMatch(/isn't a PDF/);

    // A real PDF reused the same way is still reused (the check passes).
    const pdfSha = createHash("sha256").update(PDF).digest("hex");
    const askPdf = (purpose: string) =>
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose,
          name: "timetable.pdf",
          mime: "application/pdf",
          sizeBytes: PDF.length,
          sha256: pdfSha,
        },
        { authData: w.owner },
      );
    const doc = await askPdf("document");
    expect((await storeUpload(tokenOf(doc.uploadUrl), "application/pdf", PDF)).status).toBe(200);
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: doc.file.id },
      { authData: w.owner },
    );
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: doc.file.id as never });
      f.status = "clean";
      f.scannedAt = new Date();
    });
    expect((await askPdf("site_download")).reused).toBe(true);
  });
});
