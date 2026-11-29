/**
 * File slots. A `StoredFile` is what every module stores for an uploaded file (a document
 * scan, a message attachment, a signed waiver's PDF). Until the Documents & Media storage
 * service exists, `storage` is `"local"` and `url` is a device-local object URL that only
 * the uploader's session can open; the server keeps the metadata and the content hash.
 * When storage lands, `storage` becomes `"object"` and `url` is replaced by a short-lived
 * signed URL minted per read — never a public URL.
 */
import type { Id, Iso } from "../core/ids";

export type FileStorage = "local" | "object";

export interface StoredFile {
  id: Id<"file">;
  name: string;
  mime: string;
  sizeBytes: number;
  /** Hex SHA-256 of the content when the client could compute it; null otherwise. */
  sha256: string | null;
  storage: FileStorage;
  /** A local object URL (`blob:` / `file:`) for `local`; null once stored server-side. */
  url: string | null;
  uploadedBy: Id<"user">;
  uploadedAt: Iso;
  /** Voice notes only: the recording's length in whole seconds. */
  durationSeconds?: number | null;
}

/** What a client sends to fill a slot; the server assigns id / uploader / time. */
export interface FileDraft {
  name: string;
  mime: string;
  sizeBytes: number;
  sha256?: string | null;
  url?: string | null;
  /** Voice notes only: the recording's length in whole seconds (1 to 300). */
  durationSeconds?: number | null;
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;

/** Images and PDFs only: scans, photos of a form, signed PDFs. */
export const ALLOWED_FILE_TYPES: Readonly<Record<string, string>> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG image",
  "image/png": "PNG image",
  "image/heic": "HEIC image",
  "image/webp": "WebP image",
};

/**
 * Voice notes (messages only): short audio recordings. A narrower size bound than other files
 * and a length bound, both checked again by the files service before a slot is issued.
 */
export const VOICE_NOTE_TYPES: Readonly<Record<string, string>> = {
  "audio/mp4": "M4A audio",
  "audio/x-m4a": "M4A audio",
  "audio/aac": "AAC audio",
  "audio/mpeg": "MP3 audio",
  "audio/webm": "WebM audio",
  "audio/ogg": "Ogg audio",
};
export const MAX_VOICE_NOTE_BYTES = 5 * 1024 * 1024;
export const MAX_VOICE_NOTE_SECONDS = 300;

/** True for an attachment that is a voice note (an allowed audio type). */
export const isVoiceNote = (f: { mime: string }): boolean => !!VOICE_NOTE_TYPES[f.mime];

/** True for an attachment a client renders as a picture (through a derived variant). */
export const isImageFile = (f: { mime: string }): boolean => f.mime.startsWith("image/");

/** "0:07", "4:59". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * SVG (backlog V10): never a general upload type. The files service accepts it for an academy
 * logo only, behind the `branding.svgLogo` flag, and stores a sanitised copy, never the bytes sent.
 */
export const SVG_MIME = "image/svg+xml";
export const MAX_SVG_BYTES = 512 * 1024;

/**
 * Why a file can't be attached, or null. `voice` admits voice notes (message attachments).
 * `allowSvg` is set only by the academy logo slot (client) and by the files service once it has
 * checked purpose and flag (server).
 */
export function validateFile(
  f: FileDraft,
  opts: { voice?: boolean; allowSvg?: boolean } = {},
): string | null {
  const name = f.name.trim();
  if (!name) return "The file needs a name";
  if (name.length > 120) return "Keep file names under 120 characters";
  if (/[\\/]/.test(name)) return "File names can't contain slashes";
  if (opts.voice && VOICE_NOTE_TYPES[f.mime]) {
    if (!Number.isSafeInteger(f.sizeBytes) || f.sizeBytes <= 0)
      return "The recording is empty, or its size isn't a whole number of bytes";
    if (f.sizeBytes > MAX_VOICE_NOTE_BYTES) return "Voice messages can be up to 5 MB";
    const d = f.durationSeconds;
    if (d == null || !Number.isSafeInteger(d) || d < 1) return "The recording is too short";
    if (d > MAX_VOICE_NOTE_SECONDS) return "Voice messages can be up to 5 minutes";
    if (f.sha256 != null && !/^[0-9a-f]{64}$/.test(f.sha256)) return "The file hash is malformed";
    if (f.url != null && !/^(blob:|file:|content:|ph:)/.test(f.url))
      return "Only a local file can be attached until storage is connected";
    return null;
  }
  const svg = f.mime === SVG_MIME && opts.allowSvg === true;
  if (!svg && !ALLOWED_FILE_TYPES[f.mime])
    return "Attach a PDF or an image (JPEG, PNG, HEIC, WebP)";
  if (f.durationSeconds != null) return "Only a voice message has a length";
  if (!Number.isSafeInteger(f.sizeBytes) || f.sizeBytes <= 0)
    return "The file is empty, or its size isn't a whole number of bytes";
  if (svg && f.sizeBytes > MAX_SVG_BYTES) return "SVG logos can be up to 512 KB";
  if (f.sizeBytes > MAX_FILE_BYTES) return "Files can be up to 10 MB";
  if (f.sha256 != null && !/^[0-9a-f]{64}$/.test(f.sha256)) return "The file hash is malformed";
  if (f.url != null && !/^(blob:|file:|content:|ph:)/.test(f.url))
    return "Only a local file can be attached until storage is connected";
  return null;
}

export function validateAttachments(
  files: readonly FileDraft[],
  opts: { voice?: boolean } = {},
): string | null {
  if (files.length > MAX_ATTACHMENTS) return `Attach up to ${MAX_ATTACHMENTS} files`;
  for (const f of files) {
    const why = validateFile(f, opts);
    if (why) return `${f.name || "A file"}: ${why}`;
  }
  return null;
}

/** "2.4 MB", "830 KB". */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
