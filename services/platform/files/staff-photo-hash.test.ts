import { readFileSync } from "node:fs";
import { join } from "node:path";

import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";

import {
  byteHash,
  decodedImageHash,
  hashCheckedUpload,
  hashesMatch,
  imageHashes,
  matchVerdict,
  UNCHECKED_UPLOAD_PURPOSES,
  type ImageHashes,
  type StaffPhotoMatch,
} from "./staff-photo-hash";

/*
 * ACA-683 promotion #8d (d1): the exact decoded-image match between a family-visible upload and
 * the academy's staff photos. Pure (sharp and heic-decode only, no Encore), so it runs plain.
 */

const W = 32;
const H = 24;

/** A deterministic RGBA picture (no two neighbouring pixels alike). */
function pixels(seed: number, w = W, h = H): Buffer {
  const b = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    b[i * 4] = (i * 7 + seed) % 256;
    b[i * 4 + 1] = (i * 13 + seed * 3) % 256;
    b[i * 4 + 2] = (i * 29 + seed * 5) % 256;
    b[i * 4 + 3] = 255;
  }
  return b;
}

const raw = (data: Buffer, w = W, h = H, channels: 1 | 3 | 4 = 4) =>
  sharp(data, { raw: { width: w, height: h, channels } });

let staffPng: Buffer;

beforeAll(async () => {
  staffPng = await raw(pixels(1)).png({ compressionLevel: 9 }).toBuffer();
});

/** The academy's stored staff photo hash rows, as the store keeps them. */
async function store(...images: { bytes: Buffer; mime: string; fileId: string }[]) {
  const rows: { fileId: string; pixelSha256: string | null; byteSha256: string }[] = [];
  for (const i of images) {
    const h = await imageHashes(i.bytes, i.mime);
    rows.push({ fileId: i.fileId, pixelSha256: h.pixel, byteSha256: h.bytes });
  }
  return rows;
}

const matched = (rows: Awaited<ReturnType<typeof store>>, upload: ImageHashes) =>
  rows.filter((r) => hashesMatch(upload, r)).map((r) => r.fileId);

/** A pending staff photo (attached, not shown yet): tenancy clears nothing. */
const pending = (fileId: string): StaffPhotoMatch => ({ fileId, live: true, ownerId: "stf_1" });

describe("decodedImageHash: the pixels, not the file", () => {
  it("the same file hashes the same, and is a px1 hash", async () => {
    const a = await decodedImageHash(staffPng, "image/png");
    expect(a).toMatch(/^px1:[0-9a-f]{64}$/);
    expect(await decodedImageHash(Buffer.from(staffPng), "image/png")).toBe(a);
  });

  it("a lossless re-encode with other metadata hashes the same (other bytes)", async () => {
    const reencoded = await sharp(staffPng)
      .withMetadata({ exif: { IFD0: { Copyright: "someone else", Software: "editor" } } })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(byteHash(reencoded)).not.toBe(byteHash(staffPng));
    expect(await decodedImageHash(reencoded, "image/png")).toBe(
      await decodedImageHash(staffPng, "image/png"),
    );
  });

  it("a lossless WebP of the same pixels hashes the same as the PNG", async () => {
    const webp = await sharp(staffPng).webp({ lossless: true }).toBuffer();
    expect(await decodedImageHash(webp, "image/webp")).toBe(
      await decodedImageHash(staffPng, "image/png"),
    );
  });

  it("a stripped or added orientation tag does not change the hash (no rotation applied)", async () => {
    const tagged = await sharp(staffPng).withMetadata({ orientation: 6 }).png().toBuffer();
    expect(await decodedImageHash(tagged, "image/png")).toBe(
      await decodedImageHash(staffPng, "image/png"),
    );
  });

  it("the same pixels without an alpha channel hash the same as with an opaque one", async () => {
    const rgba = pixels(4);
    const rgb = Buffer.alloc(W * H * 3);
    for (let i = 0; i < W * H; i++) rgba.copy(rgb, i * 3, i * 4, i * 4 + 3);
    const a = await raw(rgba).png().toBuffer();
    const b = await raw(rgb, W, H, 3).png().toBuffer();
    expect(await decodedImageHash(b, "image/png")).toBe(await decodedImageHash(a, "image/png"));
  });

  it("greyscale pixels hash the same stored grey or as RGB", async () => {
    const grey = Buffer.alloc(W * H);
    for (let i = 0; i < W * H; i++) grey[i] = (i * 11) % 256;
    const rgb = Buffer.alloc(W * H * 3);
    for (let i = 0; i < W * H; i++) rgb.fill(grey[i]!, i * 3, i * 3 + 3);
    const g = await raw(grey, W, H, 1).png().toBuffer();
    const c = await raw(rgb, W, H, 3).png().toBuffer();
    expect(await decodedImageHash(g, "image/png")).toBe(await decodedImageHash(c, "image/png"));
  });

  it("a different picture, a 1 px crop or a lossy re-encode hash differently (the perceptual gap)", async () => {
    const staff = await decodedImageHash(staffPng, "image/png");
    const other = await raw(pixels(2)).png().toBuffer();
    const cropped = await sharp(staffPng)
      .extract({ left: 0, top: 0, width: W - 1, height: H })
      .png()
      .toBuffer();
    const jpeg = await sharp(staffPng).jpeg({ quality: 60 }).toBuffer();
    for (const [b, m] of [
      [other, "image/png"],
      [cropped, "image/png"],
      [jpeg, "image/jpeg"],
    ] as const)
      expect(await decodedImageHash(b, m)).not.toBe(staff);
  });

  it("decodes HEIC through heic-decode", async () => {
    const heic = readFileSync(join(__dirname, "derive.fixture.heic"));
    const a = await decodedImageHash(heic, "image/heic");
    expect(a).toMatch(/^px1:[0-9a-f]{64}$/);
    // iOS sometimes labels a HEIC as JPEG: the brand decides, the hash is the same.
    expect(await decodedImageHash(heic, "image/jpeg")).toBe(a);
  });

  it("answers null for bytes no decoder reads, and never decodes an SVG", async () => {
    expect(await decodedImageHash(Buffer.from("not an image at all"), "image/png")).toBeNull();
    expect(
      await decodedImageHash(
        Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
        "image/svg+xml",
      ),
    ).toBeNull();
  });
});

describe("which uploads are compared", () => {
  it("every family-visible image slot is checked, and any purpose not listed (fail safe)", () => {
    for (const p of [
      "community_media",
      "site_image",
      "site_share_image",
      "goal_photo",
      "story_media",
      "message",
      "profile_photo",
      "card_photo",
      "brand_logo",
      "document",
      "a_purpose_added_later",
    ])
      expect(hashCheckedUpload(p, "image/jpeg")).toBe(true);
  });

  it("staff-only slots, the staff photo slot itself and safety records are never checked", () => {
    for (const p of [
      "staff_official_photo",
      "activity_attachment",
      "staff_document",
      "support_file",
      "assistant_attachment",
      "pickup_photo",
      "incident_attachment",
      "safeguarding_evidence",
      "medical_media",
    ]) {
      expect(UNCHECKED_UPLOAD_PURPOSES.has(p)).toBe(true);
      expect(hashCheckedUpload(p, "image/jpeg")).toBe(false);
    }
  });

  it("only images, never an SVG, a PDF or audio", () => {
    expect(hashCheckedUpload("community_media", "image/svg+xml")).toBe(false);
    expect(hashCheckedUpload("document", "application/pdf")).toBe(false);
    expect(hashCheckedUpload("message", "audio/mp4")).toBe(false);
    expect(hashCheckedUpload("community_media", "image/heic")).toBe(true);
  });
});

describe("the verdict on an upload (ACA-683 #8d)", () => {
  const base = {
    flagOn: true as boolean | null,
    purpose: "community_media",
    mime: "image/png",
    cleared: new Set<string>() as ReadonlySet<string> | null,
    incomplete: false,
  };

  it("the same file as a pending staff photo is refused, with the staff photo's id", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const ids = matched(rows, await imageHashes(staffPng, "image/png"));
    expect(ids).toEqual(["fil_staff"]);
    expect(matchVerdict({ ...base, matches: ids.map(pending) })).toEqual({
      refused: true,
      fileIds: ["fil_staff"],
    });
  });

  it("a re-encoded file with the same pixels is refused", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const webp = await sharp(staffPng).webp({ lossless: true }).withMetadata().toBuffer();
    const ids = matched(rows, await imageHashes(webp, "image/webp"));
    expect(ids).toEqual(["fil_staff"]);
    expect(matchVerdict({ ...base, mime: "image/webp", matches: ids.map(pending) }).refused).toBe(
      true,
    );
  });

  it("a downloaded derived width (the WebP anyone is handed), saved as PNG, is refused", async () => {
    const width = await sharp(staffPng).resize(16).webp({ quality: 78 }).toBuffer();
    const rows = await store({ bytes: width, mime: "image/webp", fileId: "fil_staff" });
    const saved = await sharp(width).png().toBuffer();
    expect(matched(rows, await imageHashes(saved, "image/png"))).toEqual(["fil_staff"]);
  });

  it("a different image is allowed", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const other = await raw(pixels(9)).png().toBuffer();
    const ids = matched(rows, await imageHashes(other, "image/png"));
    expect(ids).toEqual([]);
    expect(matchVerdict({ ...base, matches: [] })).toEqual({ refused: false, fileIds: [] });
  });

  it("an undecodable upload still matches the exact same bytes", async () => {
    const junk = Buffer.from("junk that no decoder reads");
    const rows = await store({ bytes: junk, mime: "image/png", fileId: "fil_staff" });
    expect(rows[0]!.pixelSha256).toBeNull();
    expect(matched(rows, await imageHashes(junk, "image/png"))).toEqual(["fil_staff"]);
  });

  it("flag off means no check: nothing is refused whatever matches", () => {
    expect(
      matchVerdict({
        ...base,
        flagOn: false,
        matches: [pending("fil_staff"), { fileId: "fil_gone", live: false, ownerId: null }],
        cleared: null,
        incomplete: true,
      }),
    ).toEqual({ refused: false, fileIds: [] });
  });

  it("an unreadable flag counts as on", () => {
    expect(matchVerdict({ ...base, flagOn: null, matches: [pending("fil_staff")] }).refused).toBe(
      true,
    );
  });

  it("a withdrawn (file gone) or not yet attached staff photo is refused", () => {
    expect(
      matchVerdict({
        ...base,
        matches: [
          { fileId: "fil_withdrawn", live: false, ownerId: null },
          { fileId: "fil_unattached", live: true, ownerId: null },
        ],
        cleared: new Set(["fil_withdrawn", "fil_unattached"]),
      }),
    ).toEqual({ refused: true, fileIds: ["fil_unattached", "fil_withdrawn"] });
  });

  it("a shown photo still waiting for the notice is refused; once acknowledged it is allowed", () => {
    const m = [pending("fil_staff")];
    expect(matchVerdict({ ...base, matches: m, cleared: new Set() }).refused).toBe(true);
    expect(matchVerdict({ ...base, matches: m, cleared: new Set(["fil_staff"]) })).toEqual({
      refused: false,
      fileIds: [],
    });
  });

  it("no answer from tenancy, or a staff photo not hashed yet, refuses (fail safe)", () => {
    expect(matchVerdict({ ...base, matches: [pending("fil_staff")], cleared: null }).refused).toBe(
      true,
    );
    expect(matchVerdict({ ...base, matches: [], incomplete: true })).toEqual({
      refused: true,
      fileIds: [],
    });
  });

  it("an unchecked slot is never refused, even matching", () => {
    expect(
      matchVerdict({ ...base, purpose: "activity_attachment", matches: [pending("fil_staff")] })
        .refused,
    ).toBe(false);
    expect(
      matchVerdict({ ...base, purpose: "incident_attachment", matches: [pending("fil_staff")] })
        .refused,
    ).toBe(false);
  });
});
