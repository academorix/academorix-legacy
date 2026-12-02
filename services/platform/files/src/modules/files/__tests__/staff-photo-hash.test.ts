import { readFileSync } from "node:fs";
import { join } from "node:path";

import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";

import {
  byteHash,
  decodedImageForms,
  decodedImageHash,
  hashCheckedUpload,
  hashesMatch,
  hashRecordingAllowed,
  imageHashes,
  matchVerdict,
  MAX_FRAMES,
  MAX_FRAMES_TOTAL,
  MAX_SNIFF_BYTES,
  pixelCandidates,
  sniffedMime,
  UNCHECKED_UPLOAD_PURPOSES,
  type ImageHashes,
  type StaffPhotoMatch,
} from "../actions/staff-photo-hash";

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
    // An original with an EXIF orientation also keeps its oriented form (no stored bytes).
    if (h.oriented) rows.push({ fileId: i.fileId, pixelSha256: h.oriented, byteSha256: "" });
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
    const heic = readFileSync(join(__dirname, "../../images/assets/derive.fixture.heic"));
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

  it("a declared video is read for an image too, in a family-visible slot only (ACA-2993 item 2)", () => {
    expect(sniffedMime("video/mp4")).toBe(true);
    expect(sniffedMime("image/png")).toBe(false);
    expect(hashCheckedUpload("community_media", "video/mp4")).toBe(true);
    expect(hashCheckedUpload("staff_document", "video/mp4")).toBe(false);
    expect(MAX_SNIFF_BYTES).toBe(10 * 1024 * 1024);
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

/*
 * ACA-683 #8d d3, the adversarial verify: each way of re-uploading a staff photo that should still
 * be caught, and the ones that are expected to pass (the perceptual gap, filed for phase 2).
 */
describe("adversarial re-uploads (ACA-683 #8d d3)", () => {
  const base = {
    flagOn: true as boolean | null,
    purpose: "community_media",
    cleared: new Set<string>() as ReadonlySet<string> | null,
    incomplete: false,
  };
  const refusedFor = async (
    rows: Awaited<ReturnType<typeof store>>,
    bytes: Buffer,
    mime: string,
  ) => {
    const ids = matched(rows, await imageHashes(bytes, mime));
    return matchVerdict({ ...base, mime, matches: ids.map(pending) }).refused;
  };

  /** A phone portrait: landscape sensor pixels and an orientation tag (6: rotate 90 clockwise). */
  async function phonePortrait() {
    const rgb = Buffer.alloc(40 * 30 * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37 + 11) % 256;
    return sharp(rgb, { raw: { width: 40, height: 30, channels: 3 } })
      .jpeg({ quality: 90 })
      .withMetadata({ orientation: 6 })
      .toBuffer();
  }

  it("metadata stripped with the orientation baked in (auto-orient + strip, lossless) is refused", async () => {
    const original = await phonePortrait();
    const rows = await store({ bytes: original, mime: "image/jpeg", fileId: "fil_staff" });
    // What `-auto-orient -strip` or a canvas export to PNG does: rotated pixels, no tag.
    const stripped = await sharp(original).rotate().png().toBuffer();
    expect((await sharp(stripped).metadata()).orientation).toBeUndefined();
    expect(await decodedImageHash(stripped, "image/png")).not.toBe(
      await decodedImageHash(original, "image/jpeg"),
    );
    expect(await refusedFor(rows, stripped, "image/png")).toBe(true);
  });

  it("metadata stripped without rotating (the tag only dropped) is refused", async () => {
    const original = await phonePortrait();
    const rows = await store({ bytes: original, mime: "image/jpeg", fileId: "fil_staff" });
    const stripped = await sharp(original).png().toBuffer();
    expect(await refusedFor(rows, stripped, "image/png")).toBe(true);
  });

  it("rotated pixels re-tagged to display as the original are refused", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    // Pixels turned 90 degrees anticlockwise, tagged 6 so a viewer turns them back.
    const turned = await sharp(staffPng)
      .rotate(270)
      .png()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect(await refusedFor(rows, turned, "image/png")).toBe(true);
  });

  it("a staff photo hidden behind another first frame of an animation is refused", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const blank = await raw(Buffer.alloc(W * H * 4, 200))
      .png()
      .toBuffer();
    const animated = await sharp([blank, staffPng], { join: { animated: true } })
      .webp({ lossless: true })
      .toBuffer();
    const forms = await decodedImageForms(animated, "image/webp");
    expect(forms.frames).toHaveLength(1);
    expect(forms.pixel).not.toBe(await decodedImageHash(staffPng, "image/png"));
    expect(await refusedFor(rows, animated, "image/webp")).toBe(true);
  });

  it("a still image has no further frames, and frames are bounded", async () => {
    expect((await decodedImageForms(staffPng, "image/png")).frames).toEqual([]);
    expect(MAX_FRAMES).toBeGreaterThan(1);
    expect(MAX_FRAMES_TOTAL).toBeGreaterThan(MAX_FRAMES);
  });

  it("a staff photo past the 100th frame of a long animation is refused (ACA-2993 item 3)", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const frames: Buffer[] = [];
    for (let i = 0; i < MAX_FRAMES + 20; i++)
      frames.push(
        await raw(Buffer.alloc(W * H * 4, i % 200))
          .png()
          .toBuffer(),
      );
    frames[MAX_FRAMES + 10] = staffPng;
    const animated = await sharp(frames, { join: { animated: true } })
      .webp({ lossless: true })
      .toBuffer();
    const forms = await decodedImageForms(animated, "image/webp");
    expect(forms.frames.length).toBeGreaterThan(MAX_FRAMES);
    expect(forms.truncated).toBeUndefined();
    expect(await refusedFor(rows, animated, "image/webp")).toBe(true);
  });

  it("a PNG declared as HEIC is decoded by its bytes, not its label, and refused", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const relabelled = await sharp(staffPng).png({ compressionLevel: 1 }).toBuffer();
    expect(await decodedImageHash(relabelled, "image/heic")).toBe(
      await decodedImageHash(staffPng, "image/png"),
    );
    expect(await refusedFor(rows, relabelled, "image/heic")).toBe(true);
  });

  it("a 1 px crop, a resize or a lossy re-encode passes (the perceptual gap, phase 2)", async () => {
    const rows = await store({ bytes: staffPng, mime: "image/png", fileId: "fil_staff" });
    const crop = await sharp(staffPng)
      .extract({ left: 1, top: 0, width: W - 1, height: H })
      .png()
      .toBuffer();
    const smaller = await sharp(staffPng)
      .resize(W - 2)
      .png()
      .toBuffer();
    const lossy = await sharp(staffPng).jpeg({ quality: 70 }).toBuffer();
    expect(await refusedFor(rows, crop, "image/png")).toBe(false);
    expect(await refusedFor(rows, smaller, "image/png")).toBe(false);
    expect(await refusedFor(rows, lossy, "image/jpeg")).toBe(false);
  });

  it("a form with no stored file ('' bytes) never matches by bytes", () => {
    expect(
      hashesMatch({ pixel: null, bytes: "" }, { pixelSha256: "px1:other", byteSha256: "" }),
    ).toBe(false);
    expect(pixelCandidates({ pixel: null, oriented: null, frames: [], bytes: "x" })).toEqual([]);
  });
});

describe("flag off = no processing (ACA-683 #8d d4, CTO ruling 0)", () => {
  it("staff photo bytes are processed and stored only with the flag on; unreadable counts as off", () => {
    expect(hashRecordingAllowed(true)).toBe(true);
    expect(hashRecordingAllowed(false)).toBe(false);
    expect(hashRecordingAllowed(null)).toBe(false);
  });
});
