import type { FileDraft } from "@academorix/domain";
import type * as ImagePicker from "expo-image-picker";

/** What the picked file is: it sets the name, mime type and size the picker may leave out. */
export type AssetKind = "photo" | "clip";

const DEFAULTS = {
  photo: { mime: "image/jpeg", prefix: "photo", sizeBytes: 500_000 },
  clip: { mime: "video/mp4", prefix: "clip", sizeBytes: 5_000_000 },
} as const;

/** The file extension for a mime type (the picker's own name is used when it sends one). */
export function assetExtension(kind: AssetKind, mime: string): string {
  if (kind === "photo") return mime === "image/png" ? "png" : "jpg";
  return mime === "video/quicktime" ? "mov" : "mp4";
}

/**
 * A file draft from a picked asset (pure, so the fallbacks are unit-tested): the picker's name, mime
 * type and size when it sends them, else a name from the clock and a size the server checks again.
 */
export function assetDraft(
  kind: AssetKind,
  a: Pick<ImagePicker.ImagePickerAsset, "uri" | "fileName" | "mimeType" | "fileSize">,
  now: number,
): FileDraft {
  const d = DEFAULTS[kind];
  const mime = a.mimeType ?? d.mime;
  return {
    name: a.fileName ?? `${d.prefix}-${now}.${assetExtension(kind, mime)}`,
    mime,
    sizeBytes: a.fileSize ?? d.sizeBytes,
    url: a.uri,
  };
}

/**
 * The image picker, loaded lazily so a build without the native module still runs: it answers with
 * a readable error instead of failing at start-up.
 */
export async function loadImagePicker(): Promise<typeof ImagePicker> {
  try {
    return await import("expo-image-picker");
  } catch {
    throw new Error("Attaching files needs the latest app build.");
  }
}
