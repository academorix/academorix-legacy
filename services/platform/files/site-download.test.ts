import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { FileRow } from "./entities";
import { getOrm } from "./orm";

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
