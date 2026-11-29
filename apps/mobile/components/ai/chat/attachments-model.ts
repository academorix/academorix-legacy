import type { AttachmentFormat, AttachmentLine } from "@academorix/api";

/*
 * The mobile sheet's attachments (ACA-1513), the parts that are the app's own: sizes and percents
 * in the person's language, and a picked photo's name and type. Chips, refusals and what a
 * question carries are `@academorix/api` assistant-attachments, shared with the console panel.
 */

const KB = 1024;
const MB = 1024 * KB;

type Translate = (
  key: "mobile.domain.fileSize.mb" | "mobile.domain.fileSize.kb",
  values: { n: string },
) => string;
type NumberFormat = (n: number, o?: Intl.NumberFormatOptions) => string;

/** "2.4 MB", "830 KB", "40%" through the app's catalogue and number formatter. */
export function mobileAttachmentFormat(t: Translate, fmt: NumberFormat): AttachmentFormat {
  return {
    size: (bytes) =>
      bytes >= MB
        ? t("mobile.domain.fileSize.mb", { n: fmt(bytes / MB, { maximumFractionDigits: 1 }) })
        : t("mobile.domain.fileSize.kb", {
            n: fmt(Math.max(1, Math.round(bytes / KB)), { maximumFractionDigits: 0 }),
          }),
    percent: (whole) => fmt(whole / 100, { style: "percent", maximumFractionDigits: 0 }),
  };
}

type KeyLine = Extract<AttachmentLine, { key: unknown }>;

/** A line's words: a catalogue key, or the server's own words. */
export function attachmentLineText(
  line: AttachmentLine,
  t: (key: KeyLine["key"], values: KeyLine["vars"]) => string,
): string {
  return "text" in line ? line.text : t(line.key, line.vars);
}

/** What the photo library says about a picked photo. */
export interface PickedPhoto {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}

const EXT_MIME: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  gif: "image/gif",
};

const MIME_EXT: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const extensionOf = (s: string | null | undefined): string =>
  s?.split("?")[0]?.split(".").pop()?.toLowerCase() ?? "";

/**
 * The photo's type: the library's own, else its extension, else JPEG (the picker hands iOS photos
 * over as JPEG). A type the assistant can't read stays as it is, so its chip says why.
 */
export function pickedPhotoMime(p: PickedPhoto): string {
  if (p.mimeType) return p.mimeType.toLowerCase();
  return EXT_MIME[extensionOf(p.fileName)] ?? EXT_MIME[extensionOf(p.uri)] ?? "image/jpeg";
}

/**
 * The name the chip and the sent bubble show: the library's file name, else "photo-<n>.<ext>",
 * never the device path.
 */
export function pickedPhotoName(p: PickedPhoto, mime: string, now: number, index: number): string {
  const name = p.fileName?.trim();
  if (name) return name;
  return `photo-${now}-${index + 1}.${MIME_EXT[mime] ?? (extensionOf(p.uri) || "jpg")}`;
}
