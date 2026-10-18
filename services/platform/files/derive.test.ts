import { withTenant } from "@academorix/db";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { careFiles, variantKey } from "./bucket";
import { deriveFile, isDerivable, renderVariant } from "./derive";
import { FileRow } from "./entities";
import { getOrm } from "./orm";

/* Image derivatives (row 2.64): bounded WebP variants, EXIF / GPS stripped, original scan-gated. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** A camera-sized, noisy JPEG (hard to compress) carrying GPS EXIF, like a phone photo. */
async function phonePhoto(): Promise<Buffer> {
  const width = 4032;
  const height = 3024;
  const raw = Buffer.alloc(width * height * 3);
  // A smooth gradient: full phone size, yet a JPEG well under the 10 MB upload limit (noise isn't).
  for (let i = 0; i < raw.length; i++) {
    const px = Math.floor(i / 3);
    raw[i] = ((px % width) / 16 + Math.floor(px / width) / 12 + (i % 3) * 60) & 255;
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .withExif({
      IFD0: { Make: "TestCam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "25/1 12/1 0/1" },
    })
    .jpeg({ quality: 95 })
    .toBuffer();
}

let w: OpsWorld;
let photo: Buffer;
beforeAll(async () => {
  w = await opsWorld("fdv");
  photo = await phonePhoto();
});

describe("renderVariant", () => {
  it("bounds the long edge, writes WebP and drops EXIF / GPS", async () => {
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const thumb = await renderVariant(photo, 256);
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("webp");
    expect(Math.max(meta.width!, meta.height!)).toBe(256);
    expect(meta.exif).toBeUndefined();
    expect(thumb.includes("TestCam")).toBe(false);
    expect(thumb.length).toBeLessThan(100 * 1024);
  });

  it("never enlarges a small image", async () => {
    const small = await sharp({
      create: { width: 120, height: 80, channels: 3, background: "#204080" },
    })
      .png()
      .toBuffer();
    const meta = await sharp(await renderVariant(small, 1024)).metadata();
    expect([meta.width, meta.height]).toEqual([120, 80]);
  });

  it("derives photos, logos and activity images only", () => {
    expect(isDerivable({ purpose: "profile_photo", mime: "image/jpeg" })).toBe(true);
    expect(isDerivable({ purpose: "brand_logo", mime: "image/png" })).toBe(true);
    expect(isDerivable({ purpose: "profile_photo", mime: "application/pdf" })).toBe(false);
    expect(isDerivable({ purpose: "safeguarding_evidence", mime: "image/jpeg" })).toBe(false);
  });
});

/** A profile photo uploaded by the guardian, its object in the bucket, in the given status. */
async function photoFile(status: string, bytes: Buffer, mime = "image/jpeg") {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "profile_photo",
      name: "me.jpg",
      mime,
      sizeBytes: bytes.length,
    },
    { authData: w.guardian },
  );
  const key = await withTenant(await getOrm(), w.guardian, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = status;
    f.uploadedAt = new Date();
    return f.objectKey;
  });
  await careFiles.upload(key, bytes, { contentType: mime });
  return { id: r.file.id, key };
}

const variantsOf = async (id: string) =>
  (
    await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: id as never }),
    )
  ).variants;

describe("deriveFile", () => {
  it("writes and records the variants of a clean photo, and the download signs one", async () => {
    const f = await photoFile("clean", photo);
    expect(await deriveFile(w.tenantId, f.id)).toEqual(["256", "1024"]);
    expect(await variantsOf(f.id)).toEqual(["256", "1024"]);
    const thumb = await careFiles.download(variantKey(f.key, "256"));
    expect(thumb.length).toBeLessThan(100 * 1024);
    expect((await sharp(thumb).metadata()).exif).toBeUndefined();

    const signed = await files.downloadUrl(
      { fileId: f.id, variant: "256" },
      { authData: w.guardian },
    );
    expect(signed.url).toContain("/v/256");
    const original = await files.downloadUrl({ fileId: f.id }, { authData: w.guardian });
    expect(original.url).not.toContain("/v/");

    // A second delivery changes nothing.
    expect(await deriveFile(w.tenantId, f.id)).toEqual(["256", "1024"]);
  });

  it("never derives a file that hasn't scanned clean", async () => {
    const f = await photoFile("scanning", photo);
    expect(await deriveFile(w.tenantId, f.id)).toEqual([]);
    expect(await careFiles.exists(variantKey(f.key, "256"))).toBe(false);
    expect(
      await code(files.downloadUrl({ fileId: f.id, variant: "256" }, { authData: w.guardian })),
    ).toBe("failed_precondition");
  });

  it("keeps serving the original when the image can't be decoded", async () => {
    const f = await photoFile("clean", Buffer.from("not really an image"), "image/heic");
    expect(await deriveFile(w.tenantId, f.id)).toEqual([]);
    const signed = await files.downloadUrl(
      { fileId: f.id, variant: "256" },
      { authData: w.guardian },
    );
    expect(signed.url).not.toContain("/v/");
  });

  it("rejects an unknown variant", async () => {
    const f = await photoFile("clean", photo);
    expect(
      await code(files.downloadUrl({ fileId: f.id, variant: "9000" }, { authData: w.guardian })),
    ).toBe("invalid_argument");
  });
});
