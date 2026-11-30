import { bedrockTakesImages } from "@academorix/api";

import type { AiProviderId } from "../../provider/functions/provider-policy.function";

/*
 * Images in an engine call (Idris r2 + addendum, ACA-2616), the pure part. api.ts runs it where an
 * image ENTERS the engine (`prepare`), before anything is spent or sent:
 *
 *   1. Shape   at most `MAX_IMAGES` images, each a known image type whose bytes start like that type,
 *              base64, at most `MAX_IMAGE_BYTES` decoded (Kimi K2.5's model card: 3 MB per image).
 *   2. Privacy an image of kind "photo" may show a child. It goes to AI only when EVERY athlete it
 *              may show has BOTH a photo consent in force (safety `photoConsents`) AND a current AI
 *              consent (safety `aiConsents`), read on every call. A photo that names no athlete is
 *              refused (who is in it can't be checked, so it is never assumed to show no child).
 *              Kinds "document" and "receipt" (a form, a letter, a till slip: no person) need no
 *              athlete consent, but ONLY from a capability on `NO_PERSON_IMAGE_CAPABILITIES`
 *              (ACA-2616 r3, the r2 verifier's note): the kind is the calling service's word, so a
 *              child's photo labelled "document" must not skip the rule. From any other capability
 *              a "document" or "receipt" is treated as a "photo" (`effectiveImageKind`). Anything
 *              else is refused with a typed error, never sent.
 *   3. Model   a text-only model is NEVER sent an image (`imagesFitModel`): on Bedrock a call with an
 *              image runs on the vision tier (routing.ts), and the engine refuses an image for any
 *              model whose model card does not take images (engine.ts, the last check before the SDK).
 *              The Claude API models take images.
 *   4. Fallback when the vision model is throttled or down, GLM-5 answers WITHOUT the image and the
 *              answer carries the `ai_image_not_read` notice (api.ts `fallbackFor`).
 *
 * Images are never redacted (they can't be), stored, logged or audited: the audit records the
 * call's counts only. No video or audio exists in this build.
 */

export const IMAGE_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/** What an image is: "photo" may show a person (a child); the others never do. */
export const IMAGE_KINDS = ["document", "receipt", "photo"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

/**
 * The capabilities whose images are documents or receipts by construction (a no-person source:
 * the image comes from a document or receipt flow, never a camera roll of people). Only these may
 * send kind "document" or "receipt"; every other capability's image is a "photo". Empty today: no
 * capability sends a document or receipt to the engine yet, so every image is treated as a photo.
 * Adding one is a privacy decision: name its source and why it never shows a person.
 */
export const NO_PERSON_IMAGE_CAPABILITIES: readonly string[] = [];

/**
 * The kind an image is TREATED as: "document" or "receipt" only from a capability on `allowed`
 * (exact name), else "photo", so the photo + AI consent rule applies. "photo" stays "photo".
 */
export function effectiveImageKind(
  kind: ImageKind,
  capability: string | null | undefined,
  allowed: readonly string[] = NO_PERSON_IMAGE_CAPABILITIES,
): ImageKind {
  if (kind === "photo") return "photo";
  return allowed.includes((capability ?? "").trim()) ? kind : "photo";
}

export const MAX_IMAGES = 4;
/** Per image, decoded (Kimi K2.5's model card: max image payload 3 MB). */
export const MAX_IMAGE_BYTES = 3_000_000;
/** The athletes one photo may name (safety's consent reads take 500 ids per call). */
export const MAX_IMAGE_ATHLETES = 50;

/** One image as a product sends it to ai.generate / ai.stream. */
export interface AiImageInput {
  /** image/png | image/jpeg | image/webp | image/gif */
  mediaType: string;
  /** The image bytes, base64 (no data: prefix). */
  data: string;
  /** document | receipt | photo ("photo": it may show a person, so `athleteIds` is required). */
  kind: string;
  /**
   * For a photo: every athlete (public id) it may show. Ignored for a document or receipt from a
   * no-person capability (`NO_PERSON_IMAGE_CAPABILITIES`); from any other capability it is a photo.
   */
  athleteIds?: string[];
}

/** An image the engine sends to a model. */
export interface EngineImage {
  mediaType: ImageMediaType;
  /** base64 */
  data: string;
}

/** A checked image: its shape is valid; its consent is checked separately (`imageConsentProblem`). */
export interface CheckedImage extends EngineImage {
  kind: ImageKind;
  /** The athletes a photo may show (empty for a document or a receipt). */
  athleteIds: string[];
}

export type ImageShapeProblem =
  | "too_many"
  | "not_an_image"
  | "unknown_kind"
  | "too_large"
  | "too_many_athletes";

export type ImageConsentProblem = "image_subjects_required" | "image_consent_missing";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Each type's first bytes (PNG, JPEG, GIF, WebP's RIFF....WEBP). */
function startsLike(type: ImageMediaType, head: Buffer): boolean {
  if (type === "image/png")
    return head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === "image/jpeg") return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (type === "image/gif") return head.subarray(0, 4).toString("latin1") === "GIF8";
  return (
    head.subarray(0, 4).toString("latin1") === "RIFF" &&
    head.subarray(8, 12).toString("latin1") === "WEBP"
  );
}

const isMediaType = (v: unknown): v is ImageMediaType => IMAGE_MEDIA_TYPES.some((t) => t === v);
const isKind = (v: unknown): v is ImageKind => IMAGE_KINDS.some((k) => k === v);

/** The decoded size of a base64 string (no whitespace). */
const decodedBytes = (b64: string): number =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/**
 * The images of a request, checked for shape; the first problem otherwise. Each image's kind is
 * the kind it is treated as for `capability` (`effectiveImageKind`): a "document" or "receipt"
 * from a capability not on `noPersonCapabilities` comes back a "photo", keeping the athletes it
 * names, so the consent rule applies to it.
 */
export function checkImages(
  v: readonly AiImageInput[] | null | undefined,
  capability: string | null | undefined,
  noPersonCapabilities: readonly string[] = NO_PERSON_IMAGE_CAPABILITIES,
): { ok: true; images: CheckedImage[] } | { ok: false; problem: ImageShapeProblem } {
  if (v === undefined || v === null || v.length === 0) return { ok: true, images: [] };
  if (v.length > MAX_IMAGES) return { ok: false, problem: "too_many" };
  const images: CheckedImage[] = [];
  for (const i of v) {
    if (!isKind(i.kind)) return { ok: false, problem: "unknown_kind" };
    const data = typeof i.data === "string" ? i.data : "";
    if (!isMediaType(i.mediaType) || data.length % 4 !== 0 || !BASE64.test(data))
      return { ok: false, problem: "not_an_image" };
    if (decodedBytes(data) > MAX_IMAGE_BYTES) return { ok: false, problem: "too_large" };
    if (!startsLike(i.mediaType, Buffer.from(data.slice(0, 24), "base64")))
      return { ok: false, problem: "not_an_image" };
    const kind = effectiveImageKind(i.kind, capability, noPersonCapabilities);
    const athleteIds =
      kind === "photo"
        ? [...new Set((i.athleteIds ?? []).filter((id) => typeof id === "string" && id !== ""))]
        : [];
    if (athleteIds.length > MAX_IMAGE_ATHLETES) return { ok: false, problem: "too_many_athletes" };
    images.push({ mediaType: i.mediaType, data, kind, athleteIds });
  }
  return { ok: true, images };
}

/** Every athlete the request's photos may show (the ids the consent reads ask about). */
export const photoSubjects = (images: readonly CheckedImage[]): string[] => [
  ...new Set(images.filter((i) => i.kind === "photo").flatMap((i) => i.athleteIds)),
];

/**
 * The privacy rule (see the header, step 2): null when every image may go to AI. A photo that
 * names nobody → "image_subjects_required"; a photo showing an athlete without BOTH a photo consent
 * in force AND a current AI consent → "image_consent_missing". Documents and receipts pass.
 */
export function imageConsentProblem(
  images: readonly CheckedImage[],
  allowed: { photo: ReadonlySet<string>; ai: ReadonlySet<string> },
): ImageConsentProblem | null {
  const photos = images.filter((i) => i.kind === "photo");
  if (photos.some((p) => p.athleteIds.length === 0)) return "image_subjects_required";
  for (const p of photos)
    for (const id of p.athleteIds)
      if (!allowed.photo.has(id) || !allowed.ai.has(id)) return "image_consent_missing";
  return null;
}

/**
 * Whether a call with images may run on this model: the Claude API models take images; on
 * Bedrock only a model whose model card takes images (bedrock-offers.ts `input`). A call without
 * images always fits.
 */
export const imagesFitModel = (
  provider: AiProviderId,
  model: string,
  images: readonly EngineImage[] | undefined,
): boolean => !images?.length || provider === "anthropic" || bedrockTakesImages(model);

/** The system line the text-only fallback gets, so the answer says it could not see the image. */
export const IMAGE_NOT_READ_SYSTEM =
  "An image was attached to this request but could not be read this time. Answer from the text alone, and say in one short sentence that you could not see the image.";

/** What the caller sees for each refusal (stable, never the image or a name). */
export const IMAGE_SHAPE_REFUSED: Record<ImageShapeProblem, string> = {
  too_many: `at most ${MAX_IMAGES} images per call`,
  not_an_image: "each image must be a PNG, JPEG, WebP or GIF, sent as base64",
  unknown_kind: "each image's kind must be document, receipt or photo",
  too_large: `each image is at most ${MAX_IMAGE_BYTES} bytes`,
  too_many_athletes: `a photo names at most ${MAX_IMAGE_ATHLETES} athletes`,
};
export const IMAGE_TEXT_ONLY_REFUSED =
  "This AI model reads text only: an image is never sent to it";
