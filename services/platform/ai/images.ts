import { coded } from "../../lib/errors";

/*
 * Image input for a one-shot `ai.generate` call (ACA-1275, E6 "draw a venue from a picture"). A product sends the
 * picture it was given (base64 in the request body; nothing is stored, logged, audited or metered by content), and the
 * engine passes it to the model as an image part of the user turn. A call with an image needs the provider's vision
 * feature: on a provider without it (Bedrock GLM-5) the call is refused before anything is spent or sent.
 *
 * Checked here, before the gate's credit: at most MAX_IMAGES, one of the three picture types, a declared type that
 * matches the file's own first bytes (a renamed file is refused, as in platform/files ACA-2218), and at most
 * MAX_IMAGE_BYTES decoded (under the Claude API's 5 MB per image). `ai.stream` and `ai.step` take no image.
 */

export interface AiImageInput {
  /** image/png | image/jpeg | image/webp */
  mediaType: string;
  /** The picture's bytes, base64 (standard alphabet, padded). */
  data: string;
}

/** What the engine sends (already checked). */
export interface EngineImage {
  mediaType: ImageType;
  /** base64 */
  data: string;
}

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
export const MAX_IMAGES = 1;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** `ai.generate`'s body limit: one picture at the cap as base64 (4/3) plus the prompt, system and tools. */
export const GENERATE_BODY_LIMIT = 8 * 1024 * 1024;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Whether a declared type is one of the three picture types. */
export const isImageType = (t: unknown): t is ImageType => IMAGE_TYPES.some((k) => k === t);

/** The picture type the first bytes say, or null. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  const at = (i: number, ...want: number[]) => want.every((b, k) => bytes[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

const refuse = (message: string) => coded.invalidArgument("ai_image_invalid", message);

/** Validates a call's images as they came off the wire (exported for the test); undefined when there are none. */
export function parseImages(images: unknown): EngineImage[] | undefined {
  if (images === undefined || images === null) return undefined;
  if (!Array.isArray(images)) throw refuse("images must be a list");
  if (images.length === 0) return undefined;
  if (images.length > MAX_IMAGES) throw refuse(`at most ${MAX_IMAGES} image per call`);
  return images.map((img: unknown) => {
    if (typeof img !== "object" || img === null)
      throw refuse("an image is a PNG, JPEG or WebP picture");
    const type = "mediaType" in img ? img.mediaType : undefined;
    if (!isImageType(type)) throw refuse("an image is a PNG, JPEG or WebP picture");
    const data = "data" in img && typeof img.data === "string" ? img.data : "";
    // decoded size = 3/4 of the text, less the padding; checked before decoding anything large
    if (!data || data.length % 4 !== 0 || (data.length / 4) * 3 > MAX_IMAGE_BYTES + 2)
      throw refuse(`an image is at most ${MAX_IMAGE_BYTES / (1024 * 1024)} MB`);
    if (!BASE64.test(data)) throw refuse("an image must be base64");
    const bytes = Buffer.from(data, "base64");
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES)
      throw refuse(`an image is at most ${MAX_IMAGE_BYTES / (1024 * 1024)} MB`);
    if (sniffImage(bytes) !== type) throw refuse("the image is not the type it says it is");
    return { mediaType: type, data };
  });
}
