import { withTenant } from "@academorix/db";
import { SITE_IMAGE_WIDTHS } from "@academorix/domain";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import {
  SITE_IMAGE_VARIANTS,
  deriveFile,
  isDerivable,
} from "../../images/listeners/derive.listener";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Academy website pictures (`site_image`, sites revamp content contract §2): JPEG / PNG / WebP up
 * to 10 MB, scan-gated, five EXIF-free widths (192 / 480 / 750 / 960 / 1600) with the largest one's size on
 * the row, and only ever signed as a width through its owner (marketing), never as the original.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const OWNER = "site";

/** A 2400 × 1600 JPEG carrying GPS EXIF, like a phone photo of a training session. */
async function photo(): Promise<Buffer> {
  const width = 2400;
  const height = 1600;
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i++) {
    const px = Math.floor(i / 3);
    raw[i] = ((px % width) / 12 + Math.floor(px / width) / 9 + (i % 3) * 70) & 255;
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .withExif({
      IFD0: { Make: "TestCam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "25/1 12/1 0/1" },
    })
    .jpeg({ quality: 90 })
    .toBuffer();
}

let w: OpsWorld;
let bytes: Buffer;
beforeAll(async () => {
  w = await opsWorld("fsi");
  bytes = await photo();
});

/** A website picture uploaded by the owner, attached to the site, in the given status. */
async function sitePicture(status: string) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "site_image",
      name: "training.jpg",
      mime: "image/jpeg",
      sizeBytes: bytes.length,
    },
    { authData: w.owner },
  );
  const key = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = status;
    f.uploadedAt = new Date();
    f.ownerId = OWNER;
    return f.objectKey;
  });
  await careFiles.upload(key, bytes, { contentType: "image/jpeg" });
  return { id: r.file.id, key };
}

describe("site_image uploads", () => {
  it("takes JPEG, PNG and WebP only", async () => {
    for (const mime of ["application/pdf", "image/heic", "image/svg+xml"])
      expect(
        await code(
          files.requestUpload(
            { idempotencyKey: idem(), purpose: "site_image", name: "x", mime, sizeBytes: 1000 },
            { authData: w.owner },
          ),
        ),
      ).toBe("invalid_argument");
    for (const mime of ["image/jpeg", "image/png", "image/webp"])
      expect(
        await code(
          files.requestUpload(
            { idempotencyKey: idem(), purpose: "site_image", name: "x", mime, sizeBytes: 1000 },
            { authData: w.owner },
          ),
        ),
      ).toBe("ok");
  });

  it("refuses more than 10 MB", async () => {
    expect(
      await code(
        files.requestUpload(
          {
            idempotencyKey: idem(),
            purpose: "site_image",
            name: "big.jpg",
            mime: "image/jpeg",
            sizeBytes: 10 * 1024 * 1024 + 1,
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("site_image widths", () => {
  it("is derivable as an image only", () => {
    expect(isDerivable({ purpose: "site_image", mime: "image/webp" })).toBe(true);
    expect(isDerivable({ purpose: "site_image", mime: "application/pdf" })).toBe(false);
  });

  it("makes the widths the domain lists, in the same order", () => {
    expect([...SITE_IMAGE_VARIANTS].map(Number)).toEqual([...SITE_IMAGE_WIDTHS]);
  });

  it("writes 192 / 480 / 750 / 960 / 1600 wide WebP copies without EXIF and records the size", async () => {
    const f = await sitePicture("clean");
    expect(await deriveFile(w.tenantId, f.id)).toEqual(["192", "480", "750", "960", "1600"]);
    for (const [v, px] of [
      ["192", 192],
      ["480", 480],
      ["750", 750],
      ["960", 960],
      ["1600", 1600],
    ] as const) {
      const meta = await sharp(await careFiles.download(variantKey(f.key, v))).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(px);
      expect(meta.exif).toBeUndefined();
    }
    const info = await files.siteImageFiles(
      { ownerId: OWNER, fileIds: [f.id] },
      { authData: w.owner },
    );
    expect(info.files).toEqual([
      {
        fileId: f.id,
        status: "clean",
        variants: ["192", "480", "750", "960", "1600"],
        width: 1600,
        height: Math.round((1600 * 1600) / 2400),
      },
    ]);
    // Another owner, or another academy's caller, gets nothing.
    expect(
      (await files.siteImageFiles({ ownerId: "other", fileIds: [f.id] }, { authData: w.owner }))
        .files,
    ).toEqual([]);
  });

  it("a picture made with the three older widths gets just the 750 and the 192, nothing else rewritten", async () => {
    const f = await sitePicture("clean");
    await deriveFile(w.tenantId, f.id);
    // The state of a picture derived before the two widths existed.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const r = await em.findOneOrFail(FileRow, { id: f.id as never });
      r.variants = ["480", "960", "1600"];
    });
    await careFiles.remove(variantKey(f.key, "750"));
    await careFiles.remove(variantKey(f.key, "192"));
    const before = await careFiles.download(variantKey(f.key, "960"));
    const out = await files.rederiveSiteImages({ authData: w.owner });
    expect(out.made).toBeGreaterThanOrEqual(1);
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: f.id as never }),
    );
    expect([...row.variants]).toEqual(["192", "480", "750", "960", "1600"]);
    expect(row.width).toBe(1600);
    expect((await sharp(await careFiles.download(variantKey(f.key, "750"))).metadata()).width).toBe(
      750,
    );
    expect((await sharp(await careFiles.download(variantKey(f.key, "192"))).metadata()).width).toBe(
      192,
    );
    expect((await careFiles.download(variantKey(f.key, "960"))).equals(before)).toBe(true);
    // Done: a second call finds nothing to do for it, and signing a new width now works.
    expect((await files.rederiveSiteImages({ authData: w.owner })).pending).toBe(0);
    const signed = await files.ownedFileUrl(
      { fileId: f.id, ownerId: OWNER, purpose: "site_image", variant: "750" },
      { authData: w.owner },
    );
    expect(signed.url).toContain("750");
  });

  it("never derives before a clean verdict", async () => {
    const f = await sitePicture("scanning");
    expect(await deriveFile(w.tenantId, f.id)).toEqual([]);
    expect(await careFiles.exists(variantKey(f.key, "480"))).toBe(false);
  });
});

describe("site_image signing", () => {
  it("signs a width through its owner, never the original", async () => {
    const f = await sitePicture("clean");
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: f.id, ownerId: OWNER, purpose: "site_image", variant: "960" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition"); // not derived yet
    await deriveFile(w.tenantId, f.id);
    const signed = await files.ownedFileUrl(
      { fileId: f.id, ownerId: OWNER, purpose: "site_image", variant: "960" },
      { authData: w.owner },
    );
    expect(signed.url).toContain("/v/960");
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: f.id, ownerId: OWNER, purpose: "site_image" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: f.id, ownerId: "other", purpose: "site_image", variant: "960" },
          { authData: w.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("site_image removal", () => {
  it("a failed width deletion is reported and the picture stays for a retry (SI2)", async () => {
    const f = await sitePicture("clean");
    await deriveFile(w.tenantId, f.id);
    const remove = vi.spyOn(careFiles, "remove");
    remove.mockImplementation(async (key: string) => {
      if (key.endsWith("/v/960") || key.endsWith(".v.960")) throw new Error("bucket unavailable");
    });
    expect(
      await code(
        files.removeOwnedFiles(
          { ownerId: OWNER, purpose: "site_image", fileIds: [f.id] },
          { authData: w.owner },
        ),
      ),
    ).not.toBe("ok");
    // The row is still there, so the owner keeps its record and the deletion can be retried.
    expect((await files.fileInfo({ fileIds: [f.id] }, { authData: w.owner })).files).toHaveLength(
      1,
    );
    remove.mockRestore();
    expect(
      await files.removeOwnedFiles(
        { ownerId: OWNER, purpose: "site_image", fileIds: [f.id] },
        { authData: w.owner },
      ),
    ).toEqual({ removed: 1 });
    expect(await careFiles.exists(variantKey(f.key, "960"))).toBe(false);
    expect((await files.fileInfo({ fileIds: [f.id] }, { authData: w.owner })).files).toHaveLength(
      0,
    );
  });
});
