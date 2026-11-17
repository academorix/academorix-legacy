/**
 * Files, the runtime half of the upload contract (`./files`): the accepted purposes, the limits,
 * the client-side checks and the upload engine. `files.ts` is generated from
 * `tools/scripts/data/contract-parts/files.json` (the wire types and `FilesApi`) and re-exports
 * everything here, so every name stays importable from `./files` and from the package entry point.
 *
 * The upload engine (`uploadFileVia`, `putWithProgress`, `sha256Hex`, `fileStatusVia`) is
 * framework-free so it is unit-tested; `useFileUpload` (react/files.tsx) binds it to the app's
 * client.
 */
import {
  ALLOWED_FILE_TYPES,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  MAX_SVG_BYTES,
  SVG_MIME,
  validateFile,
  type Id,
} from "@academorix/domain";

import { ApiError, isApiError } from "./errors";
import type {
  FileInput,
  FileRef,
  FileStatus,
  FilesApi,
  StoredFileView,
  UploadPurpose,
} from "./files";
import { newIdempotencyKey } from "./idempotency";

/** What a file is for — the service rejects any other value (`services/platform/files/api.ts` PURPOSES). */
export const UPLOAD_PURPOSES = [
  "document",
  "message",
  "signature",
  "pickup_photo",
  "template",
  "card_photo",
  "staff_credential",
  "incident_attachment",
  "safeguarding_evidence",
  "profile_photo",
  "dispute_evidence",
  "commerce_attachment",
  "expense_receipt",
  "finance_document",
  "brand_logo",
  "activity_attachment",
  "staff_document",
  "entity_document",
  "medical_media",
  "studio_prop_image",
  "goal_photo",
  "story_media",
  // community (spec 055): a post's or story's photo.
  "community_media",
  // tenancy (2026-11-14): a staff member's official photo (signed only through tenancy).
  "staff_official_photo",
] as const;

/** Largest file the service accepts (bytes) — `MAX_FILE_BYTES` of `@academorix/domain`. */
export const UPLOAD_MAX_BYTES = MAX_FILE_BYTES;
/** Most files one record takes (message attachments) — `MAX_ATTACHMENTS`. */
export const UPLOAD_MAX_FILES = MAX_ATTACHMENTS;
/** MIME types the service accepts (PDF, JPEG, PNG, HEIC, WebP). */
export const UPLOAD_ACCEPTED_MIME: readonly string[] = Object.keys(ALLOWED_FILE_TYPES);
/** Image subset — for photo-only slots (pickup photo, card photo, logos). */
export const UPLOAD_IMAGE_MIME: readonly string[] = UPLOAD_ACCEPTED_MIME.filter((m) =>
  m.startsWith("image/"),
);
/**
 * SVG (backlog V10): accepted by the academy logo slots only, while the `branding.svgLogo` flag is
 * on. The service stores a sanitised copy and refuses a file it cannot make safe.
 */
export const UPLOAD_SVG_MIME = SVG_MIME;
export const UPLOAD_SVG_MAX_BYTES = MAX_SVG_BYTES;
/** Longest file name the service accepts. */
export const UPLOAD_MAX_NAME_LENGTH = 120;

/** The `FileRef` a form keeps for a stored file. */
export const toFileRef = (f: StoredFileView): FileRef => ({
  id: f.id,
  name: f.name,
  mime: f.mime,
  sizeBytes: f.sizeBytes,
  status: f.status,
});

/** True for a file the files service already holds (uploaded through `useFileUpload`). */
export const isFileRef = (f: FileInput): f is FileRef =>
  "id" in f && typeof f.id === "string" && "status" in f;

// --- validation -------------------------------------------------------------------------------

/** Why a file is refused before any request — the UI maps each code to its own message. */
export type UploadRejection = "name" | "type" | "empty" | "size";

const EXT_MIME: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heic",
  webp: "image/webp",
  svg: SVG_MIME,
};

/** The file's MIME type; browsers leave HEIC (and some others) blank, so fall back to the extension. */
export function mimeOf(file: { name: string; type: string }): string {
  if (file.type) return file.type === "image/heif" ? "image/heic" : file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_MIME[ext] ?? "application/octet-stream";
}

/** Does `mime` match an `accept` list (`image/*`, `application/pdf`, …)? An empty list accepts all. */
export function mimeAccepted(mime: string, accept: readonly string[]): boolean {
  if (accept.length === 0) return true;
  return accept.some((a) =>
    a.endsWith("/*") ? mime.startsWith(a.slice(0, -1)) : a.toLowerCase() === mime.toLowerCase(),
  );
}

/**
 * Client-side check, the same rules as the service plus a caller's narrower `accept` /
 * `maxSizeBytes` (never wider than the service's). Null when the file may be uploaded.
 */
export function checkUploadFile(
  file: { name: string; type: string; size: number },
  limits: { accept?: readonly string[]; maxSizeBytes?: number; allowSvg?: boolean } = {},
): UploadRejection | null {
  const name = file.name.trim();
  if (!name || name.length > UPLOAD_MAX_NAME_LENGTH || /[\\/]/.test(name)) return "name";
  const mime = mimeOf(file);
  const svg = mime === SVG_MIME && limits.allowSvg === true;
  if (!svg && !ALLOWED_FILE_TYPES[mime]) return "type";
  if (limits.accept && !mimeAccepted(mime, limits.accept)) return "type";
  if (!(file.size > 0)) return "empty";
  const max = Math.min(
    limits.maxSizeBytes ?? UPLOAD_MAX_BYTES,
    svg ? UPLOAD_SVG_MAX_BYTES : UPLOAD_MAX_BYTES,
  );
  if (file.size > max) return "size";
  return null;
}

// --- the upload engine -------------------------------------------------------------------------

/** Thrown when the caller aborts an upload (`signal`); not an `ApiError` — nothing failed. */
export class UploadAbortedError extends Error {
  constructor() {
    super("The upload was cancelled");
    this.name = "AbortError";
  }
}
export const isUploadAborted = (e: unknown): boolean =>
  e instanceof UploadAbortedError || (e instanceof Error && e.name === "AbortError");

/** Hex SHA-256 of a blob (Web Crypto). Null where `crypto.subtle` is missing (insecure origin). */
export async function sha256Hex(blob: Blob): Promise<string | null> {
  const subtle = (
    globalThis as {
      crypto?: { subtle?: { digest(alg: string, data: ArrayBuffer): Promise<ArrayBuffer> } };
    }
  ).crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export type PutBytes = (
  url: string,
  body: Blob,
  mime: string,
  opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
) => Promise<void>;

/** The XMLHttpRequest surface used below (this package is also compiled by the DOM-less services). */
interface Xhr {
  status: number;
  responseText: string;
  upload: {
    addEventListener(
      t: "progress",
      f: (e: { lengthComputable: boolean; loaded: number; total: number }) => void,
    ): void;
  };
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  addEventListener(t: "load" | "error" | "abort", f: () => void): void;
  abort(): void;
  send(body: Blob): void;
}

/**
 * PUT the bytes to the signed URL with upload progress (XMLHttpRequest — `fetch` has no upload
 * progress events). No credentials or auth header: the signature is the authorisation.
 */
export const putWithProgress: PutBytes = (url, body, mime, { onProgress, signal }) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadAbortedError());
    const xhr = new (globalThis as unknown as { XMLHttpRequest: new () => Xhr }).XMLHttpRequest();
    const onAbort = () => xhr.abort();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime);
    const fail = (err: Error) => {
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    };
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        signal?.removeEventListener("abort", onAbort);
        onProgress?.(1);
        resolve();
      } else if (xhr.status === 415 || xhr.status === 422) {
        // The service refused the content itself (an SVG it cannot make safe): say why.
        fail(new ApiError("invalid_argument", refusalMessage(xhr.responseText)));
      } else fail(new ApiError("unavailable", "The upload didn't go through — try again"));
    });
    xhr.addEventListener("error", () =>
      fail(new ApiError("unavailable", "The upload didn't go through — try again")),
    );
    xhr.addEventListener("abort", () => fail(new UploadAbortedError()));
    signal?.addEventListener("abort", onAbort, { once: true });
    xhr.send(body);
  });

/** The `message` of a refused upload's JSON body, or a plain fallback. */
function refusalMessage(body: string): string {
  try {
    const m = (JSON.parse(body) as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  } catch {
    // not JSON: fall through
  }
  return "This file can't be used. Try another one";
}

export interface UploadOptions {
  purpose: UploadPurpose;
  /** The academy logo slots, with `branding.svgLogo` on: let an SVG through to the service. */
  allowSvg?: boolean;
  /** 0…1 over the byte transfer (hashing / confirming are quick and not reported). */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** One key per intent; a retry of a failed upload is a new intent. */
  idempotencyKey?: string;
  /** Test seams. */
  put?: PutBytes;
  hash?: (blob: Blob) => Promise<string | null>;
}

/** The one file to upload: a browser `File` (or any named blob). */
export type UploadSource = Blob & { name: string };

/**
 * One file, end to end: validate → SHA-256 → requestUpload → PUT (progress, abortable) →
 * completeUpload. Resolves with the `FileRef` (normally `scanning`).
 */
export async function uploadFileVia(
  api: Pick<FilesApi, "requestUpload" | "completeUpload">,
  file: UploadSource,
  opts: UploadOptions,
): Promise<FileRef> {
  const { signal } = opts;
  const aborted = () => {
    if (signal?.aborted) throw new UploadAbortedError();
  };
  if (!(UPLOAD_PURPOSES as readonly string[]).includes(opts.purpose))
    throw new ApiError("invalid_argument", "unknown purpose");
  const mime = mimeOf(file);
  const name = file.name.trim();
  const sha256 = await (opts.hash ?? sha256Hex)(file);
  const why = validateFile(
    { name, mime, sizeBytes: file.size, sha256 },
    { allowSvg: opts.allowSvg === true && opts.purpose === "brand_logo" },
  );
  if (why) throw new ApiError("invalid_argument", why);
  aborted();
  const key = opts.idempotencyKey ?? newIdempotencyKey();
  const slot = await api.requestUpload({
    idempotencyKey: `${key}.upload`,
    purpose: opts.purpose,
    name,
    mime,
    sizeBytes: file.size,
    sha256,
  });
  aborted();
  // M11: the same file was uploaded and checked moments ago: nothing to send or scan again.
  if (slot.reused || slot.uploadUrl === null) {
    opts.onProgress?.(1);
    return toFileRef(slot.file);
  }
  await (opts.put ?? putWithProgress)(slot.uploadUrl, file, mime, {
    onProgress: opts.onProgress,
    signal,
  });
  aborted();
  const done = await api.completeUpload({
    idempotencyKey: `${key}.complete`,
    fileId: slot.file.id,
  });
  return toFileRef(done);
}

/**
 * Where a completed file stands (`GET /files/:fileId/status`, M10): a plain read, so a file still
 * being checked is an answer, not an error, and nothing is signed or logged while polling.
 */
export async function fileStatusVia(
  api: Pick<FilesApi, "fileStatus">,
  fileId: Id<"file">,
): Promise<FileStatus> {
  return (await api.fileStatus(fileId)).status;
}

/**
 * Back-off for scan polling (ms): ~2 min in all (GuardDuty usually answers within a minute),
 * then the file stays `scanning` in the UI — it can still be attached; it opens once clean.
 */
export const SCAN_POLL_DELAYS_MS: readonly number[] = [
  2000, 3000, 5000, 5000, 8000, 12000, 20000, 30000, 40000,
];

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadAbortedError());
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new UploadAbortedError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** Follow the scan with back-off; answers the first settled status, else `scanning`. */
export async function pollFileStatusVia(
  api: Pick<FilesApi, "fileStatus">,
  fileId: Id<"file">,
  opts: { signal?: AbortSignal; delaysMs?: readonly number[] } = {},
): Promise<FileStatus> {
  for (const delay of opts.delaysMs ?? SCAN_POLL_DELAYS_MS) {
    await sleep(delay, opts.signal);
    let s: FileStatus;
    try {
      s = await fileStatusVia(api, fileId);
    } catch (e) {
      // A network blip (or a 503) keeps "Checking…" and retries on the next beat; real answers throw.
      if (isApiError(e) && e.code !== "unavailable") throw e;
      continue;
    }
    if (s !== "scanning" && s !== "pending") return s;
  }
  return "scanning";
}
