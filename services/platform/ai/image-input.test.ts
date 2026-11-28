import { BEDROCK_MODEL_INFO, MODEL_TIER_ALLOW, bedrockTakesImages } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  checkImages,
  imageConsentProblem,
  imagesFitModel,
  photoSubjects,
  type AiImageInput,
  type CheckedImage,
} from "./image-input";

/*
 * Images in an engine call (ACA-2616 r2, Idris r2 + addendum), the pure rules: the shape check, the
 * privacy rule (photo consent AND AI consent for everyone a photo may show; documents and receipts
 * need none) and "a text-only model is never sent an image". The flow through ai.generate (vision
 * tier, the text-only fallback with its notice, the consent reads) is in vision.test.ts.
 */

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const b64 = (head: Buffer, size = 64) =>
  Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length))]).toString("base64");

const doc = (over: Partial<AiImageInput> = {}): AiImageInput => ({
  mediaType: "image/png",
  data: b64(PNG),
  kind: "document",
  ...over,
});
const photo = (athleteIds: string[]): AiImageInput => ({
  mediaType: "image/jpeg",
  data: b64(JPEG),
  kind: "photo",
  athleteIds,
});

const checked = (v: AiImageInput[]): CheckedImage[] => {
  const r = checkImages(v);
  if (!r.ok) throw new Error(r.problem);
  return r.images;
};

describe("the shape of the images a call carries", () => {
  it("no images is fine", () => {
    expect(checkImages(undefined)).toEqual({ ok: true, images: [] });
    expect(checkImages([])).toEqual({ ok: true, images: [] });
  });

  it("accepts PNG, JPEG, WebP and GIF whose bytes start like their type", () => {
    const webp = Buffer.concat([
      Buffer.from("RIFF", "latin1"),
      Buffer.alloc(4),
      Buffer.from("WEBP", "latin1"),
    ]);
    const gif = Buffer.from("GIF89a", "latin1");
    const r = checkImages([
      doc(),
      doc({ mediaType: "image/jpeg", data: b64(JPEG), kind: "receipt" }),
      doc({ mediaType: "image/webp", data: b64(webp) }),
      doc({ mediaType: "image/gif", data: b64(gif) }),
    ]);
    expect(r.ok).toBe(true);
  });

  it("refuses an unknown kind, a non-image type, bytes of another type or bad base64", () => {
    expect(checkImages([doc({ kind: "selfie" })])).toEqual({ ok: false, problem: "unknown_kind" });
    for (const bad of [
      doc({ mediaType: "image/svg+xml" }),
      doc({ mediaType: "video/mp4" }),
      doc({ mediaType: "image/png", data: b64(JPEG) }),
      doc({ data: "not base64!" }),
      doc({ data: "abc" }),
    ])
      expect(checkImages([bad]), bad.mediaType).toEqual({ ok: false, problem: "not_an_image" });
  });

  it("at most 4 images, each at most 3 MB decoded", () => {
    expect(checkImages(Array.from({ length: MAX_IMAGES + 1 }, () => doc()))).toEqual({
      ok: false,
      problem: "too_many",
    });
    expect(checkImages([doc({ data: b64(PNG, MAX_IMAGE_BYTES + 3) })])).toEqual({
      ok: false,
      problem: "too_large",
    });
    expect(checkImages([doc({ data: b64(PNG, MAX_IMAGE_BYTES - 2) })]).ok).toBe(true);
  });

  it("a photo keeps the athletes it may show; a document or receipt keeps none", () => {
    const [d, p] = checked([doc({ athleteIds: ["ath_x"] }), photo(["ath_a", "ath_a", "ath_b"])]);
    expect(d?.athleteIds).toEqual([]);
    expect(p?.athleteIds).toEqual(["ath_a", "ath_b"]);
    expect(checkImages([photo(Array.from({ length: 51 }, (_, i) => `ath_${i}`))])).toEqual({
      ok: false,
      problem: "too_many_athletes",
    });
  });
});

describe("the privacy rule: photo consent AND AI consent for everyone a photo may show", () => {
  const both = { photo: new Set(["ath_a", "ath_b"]), ai: new Set(["ath_a", "ath_b"]) };

  it("documents and receipts need no athlete consent", () => {
    const images = checked([doc(), doc({ kind: "receipt" })]);
    expect(photoSubjects(images)).toEqual([]);
    expect(imageConsentProblem(images, { photo: new Set(), ai: new Set() })).toBeNull();
  });

  it("a photo goes when every athlete in it has both consents", () => {
    expect(imageConsentProblem(checked([photo(["ath_a", "ath_b"])]), both)).toBeNull();
  });

  it("refused when any athlete lacks the photo consent, the AI consent, or both", () => {
    const images = checked([photo(["ath_a", "ath_b"])]);
    expect(
      imageConsentProblem(images, { photo: new Set(["ath_a"]), ai: new Set(["ath_a", "ath_b"]) }),
    ).toBe("image_consent_missing");
    expect(
      imageConsentProblem(images, { photo: new Set(["ath_a", "ath_b"]), ai: new Set(["ath_b"]) }),
    ).toBe("image_consent_missing");
    expect(imageConsentProblem(images, { photo: new Set(), ai: new Set() })).toBe(
      "image_consent_missing",
    );
  });

  it("a photo that names nobody is refused (it may show a child)", () => {
    expect(imageConsentProblem(checked([photo([])]), both)).toBe("image_subjects_required");
    expect(imageConsentProblem(checked([doc(), photo([])]), both)).toBe("image_subjects_required");
  });

  it("asks about every athlete of every photo once", () => {
    expect(photoSubjects(checked([photo(["ath_a"]), doc(), photo(["ath_b", "ath_a"])]))).toEqual([
      "ath_a",
      "ath_b",
    ]);
  });
});

describe("a text-only model is never sent an image", () => {
  const images = checked([doc()]);

  it("on Bedrock only a model whose model card takes images may get one", () => {
    for (const m of BEDROCK_MODEL_INFO)
      expect(imagesFitModel("bedrock", m.id, images), m.id).toBe(bedrockTakesImages(m.id));
    for (const id of [
      "zai.glm-5",
      "zai.glm-4.7-flash",
      "minimax.minimax-m2.5",
      "openai.gpt-oss-20b",
    ])
      expect(imagesFitModel("bedrock", id, images), id).toBe(false);
    expect(imagesFitModel("bedrock", "moonshotai.kimi-k2.5", images)).toBe(true);
    // An id the catalogue doesn't know is never assumed to read images.
    expect(imagesFitModel("bedrock", "moonshotai.kimi-k3", images)).toBe(false);
  });

  it("every model on the vision tier takes images", () => {
    for (const id of MODEL_TIER_ALLOW.vision)
      expect(imagesFitModel("bedrock", id, images), id).toBe(true);
  });

  it("a call without images fits any model; the Claude API reads images", () => {
    expect(imagesFitModel("bedrock", "zai.glm-5", [])).toBe(true);
    expect(imagesFitModel("bedrock", "zai.glm-5", undefined)).toBe(true);
    expect(imagesFitModel("anthropic", "claude-sonnet-5-5", images)).toBe(true);
  });
});
