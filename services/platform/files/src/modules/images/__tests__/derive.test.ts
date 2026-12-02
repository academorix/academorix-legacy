import { withTenant } from "@academorix/db";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { variantKey } from "../../files/services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import {
  deriveFile,
  isDerivable,
  isHeic,
  overrideHeicDecoder,
  renderPixelsVariant,
  renderVariant,
  renderWidthVariant,
  type Pixels,
} from "../listeners/derive.listener";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Image derivatives (row 2.64): bounded WebP variants, EXIF / GPS stripped, original scan-gated.
 * HEIC is decoded to raw pixels first (`heic-decode`), so a HEIC variant carries no metadata by
 * construction and every client gets WebP.
 */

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

/** The pixel content of a 9 MB iPhone HEIC (full camera size, noisy): what the decoder hands back. */
function phonePixels(): Pixels {
  const width = 4032;
  const height = 3024;
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i++) {
    const px = Math.floor(i / 4);
    data[i] = ((px % width) / 8 + Math.floor(px / width) / 6 + (i % 4) * 50 + (px % 29)) & 255;
  }
  return { width, height, data };
}

/* A real HEIC (4032×3024, made synthetically for this test — no person, no metadata of one). */
const heicFixture = () => readFileSync(join(import.meta.dirname, "../assets/derive.fixture.heic"));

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

/** A gradient JPEG of the given size carrying GPS EXIF (a website picture straight off a camera). */
const gpsJpeg = (width: number, height: number): Promise<Buffer> => {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i++) {
    const px = Math.floor(i / 3);
    raw[i] = ((px % width) / 10 + Math.floor(px / width) / 8 + (i % 3) * 60) & 255;
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .withExif({
      IFD0: { Make: "TestCam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "25/1 12/1 0/1" },
    })
    .jpeg({ quality: 90 })
    .toBuffer();
};

describe("renderWidthVariant", () => {
  // A04: it called a bare `sharp` that was never imported (sharp is loaded lazily), so every
  // website picture failed to derive and kept variants = [].
  it("renders a website width with loadSharp: 750 wide, at most twice as tall, WebP, no EXIF", async () => {
    const jpeg = await gpsJpeg(2400, 1600);
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    const out = await renderWidthVariant(jpeg, 750);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([750, 500]);
    expect(meta.exif).toBeUndefined();
    expect(out.includes("TestCam")).toBe(false);
  });

  it("keeps a tall picture within twice its width", async () => {
    const tall = await gpsJpeg(400, 2000);
    const meta = await sharp(await renderWidthVariant(tall, 192)).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBeLessThanOrEqual(192);
    expect(meta.height).toBeLessThanOrEqual(384);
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
    // Declared HEIC but not one: the decoder throws and the original keeps serving.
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

describe("HEIC (row 2.64 acceptance)", () => {
  afterEach(() => overrideHeicDecoder(null));

  it("sniffs HEIC by declared mime or by the ftyp brand, whatever the label says", () => {
    const heic = heicFixture();
    expect(isHeic(heic, "image/heic")).toBe(true);
    expect(isHeic(heic, "image/heif")).toBe(true);
    // An iPhone that mislabels its photo as JPEG is still caught by the bytes.
    expect(isHeic(heic, "image/jpeg")).toBe(true);
    expect(isHeic(photo, "image/jpeg")).toBe(false);
    expect(isHeic(Buffer.from("short"), "application/octet-stream")).toBe(false);
  });

  it("decodes a real HEIC end-to-end (no seam): bounded WebP variants on the row", async () => {
    // The real `heic-decode` WASM decoder on a real HEIC: full camera resolution in, variants out.
    const f = await photoFile("clean", heicFixture(), "image/heic");
    expect(await deriveFile(w.tenantId, f.id)).toEqual(["256", "1024"]);
    const thumb = await careFiles.download(variantKey(f.key, "256"));
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("webp");
    expect(Math.max(meta.width!, meta.height!)).toBe(256);
    // A raw-pixel decode carries no metadata boxes: EXIF / GPS are absent by construction.
    expect(meta.exif).toBeUndefined();
    expect(thumb.includes("TestCam")).toBe(false);
    expect(thumb.length).toBeLessThan(100 * 1024);
    const signed = await files.downloadUrl(
      { fileId: f.id, variant: "256" },
      { authData: w.guardian },
    );
    expect(signed.url).toContain("/v/256");
  });

  it("renders decoded pixels without enlarging and without metadata", async () => {
    const small: Pixels = { width: 120, height: 80, data: Buffer.alloc(120 * 80 * 4, 128) };
    const meta = await sharp(await renderPixelsVariant(small, 1024)).metadata();
    expect([meta.width, meta.height]).toEqual([120, 80]);
    expect(meta.exif).toBeUndefined();
  });

  it("a 9 MB-class HEIC profile photo yields a < 100 KB roster thumbnail; the original stays scan-gated", async () => {
    // The decoder seam answers what a 9 MB iPhone HEIC decodes to (a 9 MB binary isn't committed);
    // the real decoder is proven by the fixture test above.
    overrideHeicDecoder(async () => phonePixels());
    const f = await photoFile("clean", heicFixture(), "image/heic");
    expect(await deriveFile(w.tenantId, f.id)).toEqual(["256", "1024"]);
    expect(await variantsOf(f.id)).toEqual(["256", "1024"]);

    const thumb = await careFiles.download(variantKey(f.key, "256"));
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("webp");
    expect(Math.max(meta.width!, meta.height!)).toBe(256);
    expect(meta.exif).toBeUndefined();
    expect(thumb.length).toBeLessThan(100 * 1024);

    // The roster asks for the variant and gets it; the original stays behind the scan gate.
    const signed = await files.downloadUrl(
      { fileId: f.id, variant: "256" },
      { authData: w.guardian },
    );
    expect(signed.url).toContain("/v/256");
    const original = await files.downloadUrl({ fileId: f.id }, { authData: w.guardian });
    expect(original.url).not.toContain("/v/");

    // Not before `clean`: a HEIC still scanning has no variants and answers failed_precondition.
    const pending = await photoFile("scanning", heicFixture(), "image/heic");
    expect(await deriveFile(w.tenantId, pending.id)).toEqual([]);
    expect(await careFiles.exists(variantKey(pending.key, "256"))).toBe(false);
    expect(
      await code(
        files.downloadUrl({ fileId: pending.id, variant: "256" }, { authData: w.guardian }),
      ),
    ).toBe("failed_precondition");
  });
});
