/**
 * Files — the upload contract of `services/platform/files` (private bucket, signed URLs, virus scan).
 *
 *   requestUpload (POST /files/uploads, Idempotency-Key)  → a pending file + a signed PUT URL (15 min)
 *   PUT the bytes to that URL                              → straight to the private bucket
 *   completeUpload (PUT /files/:fileId/complete)           → `scanning` (+ `file-uploaded`)
 *   the virus scan (local EICAR check / GuardDuty result)  → `clean` | `infected` | `unscannable`
 *   downloadUrl (GET /files/:fileId/download)              → a signed GET URL (5 min), clean files only
 *   fileStatus (GET /files/:fileId/status)                 → where it stands, nothing signed (M10)
 *
 * An identical re-upload of the caller's own recent clean file is reused (M11): requestUpload
 * answers `reused: true` with the file already `clean` and no URL, so nothing is sent or confirmed.
 *
 * Screens never hold a URL of their own: they keep a `FileRef` (id + metadata) and the owning
 * service attaches it to its record (`attachFiles`, internal). A download URL is minted per read.
 *
 * The upload engine below (`uploadFileVia`, `putWithProgress`, `sha256Hex`, `fileStatusVia`) is
 * framework-free so it is unit-tested here; `useFileUpload` (react/files.tsx) binds it to the
 * app's client.
 */
import {
  ALLOWED_FILE_TYPES,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  MATCH_NOTE_PURPOSE,
  MAX_SVG_BYTES,
  SVG_MIME,
  validateFile,
  type FileDraft,
  type Id,
  type Iso,
} from "@academorix/domain";

import { ApiError, isApiError, stableErrorCode } from "../errors";
import { newIdempotencyKey, type Idempotent } from "../idempotency";

/** What a file is for — the service rejects any other value (`services/platform/files/src/modules/files/actions/api.action.ts` PURPOSES). */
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
  // verification (ACA-2444) and tenancy (ACA-2165): a document an academy sends for a requirement
  // (trade licence, proof of address, owner / coach identity, authority letter, background check,
  // sender name letter). Verification signs it only for Ops; tenancy through its signed links.
  "requirement_document",
  // marketing (ACA-712): the website's share image (link previews); public once attached.
  "site_share_image",
  // marketing (sites revamp): a picture on the academy's public website (registered through
  // `registerSiteImage`; the public site serves it only by the picture rule).
  "site_image",
  // marketing (sites revamp wave 3f): a PDF the academy offers as a download section on its site
  // (`site_download`: PDF only, at most 10 MB; the site serves it at `/sites/download/<key>`).
  "site_download",
  // support (ACA-949): a file support asked for inside a case; read by support through the request.
  "support_file",
  // Media day (services/showcase/mediaday): a child's reference photo and a kit photo.
  "portrait_reference",
  "portrait_kit",
  // assistant (ACA-1513): an image or PDF attached to one chat question (JPEG, PNG, WebP, PDF;
  // 10 MB; removed a day after upload). Only the AI engine reads it, through a two-minute link.
  "assistant_attachment",
  // safety + people (ACA-2584): the scan of a guardian's signed paper consent form (photo, medical,
  // emergency treatment, transport; trial video). Private; signed only through the owner service.
  "consent_paper_form",
  // video-analysis (ACA-1430, `video.matchNote`): a coach's spoken note on a match: a voice
  // recording (the voice-note types, 5 MB, 5 minutes, with its length); kept with a match through
  // `setVideoMatchNote` and signed only through `playVideoMatchNote`.
  "match_note",
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/**
 * The media library (ACA-893): the consented purposes it lists, and nothing else
 * (`services/platform/files/src/modules/files/actions/media-library.action.ts` MEDIA_LIBRARY_PURPOSES).
 */
export const MEDIA_LIBRARY_PURPOSES = [
  "community_media",
  "goal_photo",
  "staff_official_photo",
] as const satisfies readonly UploadPurpose[];
export type MediaLibraryPurpose = (typeof MEDIA_LIBRARY_PURPOSES)[number];

/**
 * Upload slots that may take a photo from the media library (a copy of its EXIF-free WebP):
 * the service's MEDIA_USE_TARGETS. Any other slot is refused, so the picker shows only here.
 */
export const MEDIA_USE_TARGETS: readonly UploadPurpose[] = [
  "community_media",
  "activity_attachment",
];

/** One library item (no file name, uploader or owner record); its URLs last 5 minutes. */
export interface MediaItemView {
  id: Id<"file">;
  purpose: MediaLibraryPurpose;
  mime: string;
  uploadedAt: Iso;
  /** The EXIF-free 256 px copy. */
  thumbnailUrl: string;
  /** The EXIF-free 1024 px copy (the 256 px one until it is made). */
  previewUrl: string;
  expiresAt: Iso;
}

export interface MediaLibraryPage {
  items: MediaItemView[];
  /** Null on the last page; a page may hold fewer items than asked for. */
  nextCursor: string | null;
}

export interface MediaTakedownView {
  id: Id<"file">;
  hiddenAt: Iso;
  /** When the objects are deleted (the files retention window). */
  deleteAfter: Iso;
  /** Copies made from the item that went with it. */
  copies: number;
}

/**
 * Server-side lifecycle: pending (slot issued) → scanning (bytes landed) → clean | infected |
 * unscannable (e.g. a password-protected PDF). Only `clean` is ever downloadable.
 */
export type FileStatus = "pending" | "scanning" | "clean" | "infected" | "unscannable";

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

/** Derived image sizes (long edge, px) the files service writes after a clean scan. */
export type FileVariant = "256" | "1024";

/** `StoredFileWire` of the files service. `url` is always null — see `downloadUrl`. */
export interface StoredFileView {
  id: Id<"file">;
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string | null;
  storage: "object";
  url: null;
  uploadedBy: Id<"user">;
  uploadedAt: Iso;
  status: FileStatus;
  purpose: UploadPurpose;
}

/** What a form keeps for an uploaded file and hands to the owning service. */
export interface FileRef {
  id: Id<"file">;
  name: string;
  mime: string;
  sizeBytes: number;
  status: FileStatus;
}

export const toFileRef = (f: StoredFileView): FileRef => ({
  id: f.id,
  name: f.name,
  mime: f.mime,
  sizeBytes: f.sizeBytes,
  status: f.status,
});

/**
 * What a write takes for a file slot: a `FileRef` the screen already uploaded (the dropzone —
 * the route only attaches its id), or a legacy `FileDraft` (a local `blob:` / `file:` URL the
 * route uploads first; the mobile composer still sends these).
 */
export type FileInput = FileDraft | FileRef;

/** True for a file the files service already holds (uploaded through `useFileUpload`). */
export const isFileRef = (f: FileInput): f is FileRef =>
  "id" in f && typeof f.id === "string" && "status" in f;

export interface FilesApi {
  /** Ask for an upload slot: type + size are checked first; answers a signed PUT URL (15 min). */
  requestUpload(
    input: Idempotent & {
      purpose: UploadPurpose;
      name: string;
      mime: string;
      sizeBytes: number;
      /** Hex SHA-256 of the bytes, when the client could compute it. */
      sha256?: string | null;
      /** A voice note's length in whole seconds (message attachments only, 1 to 300). */
      durationSeconds?: number | null;
    },
  ): Promise<{
    file: StoredFileView;
    /** Null when `reused`. */
    uploadUrl: string | null;
    expiresAt: Iso;
    /** The caller's identical recent upload was reused: the file is already `clean`. */
    reused?: boolean;
  }>;
  /** Confirm the bytes landed (uploader only): the file moves to `scanning`. */
  completeUpload(input: Idempotent & { fileId: Id<"file"> }): Promise<StoredFileView>;
  /**
   * A signed GET URL (5 min) for a clean file — its uploader, granted readers, or
   * `documents.manage` for document files. `failed_precondition` while scanning / if infected.
   * `variant` signs a derived WebP of a photo / logo / activity image; the server signs the
   * original until one exists.
   */
  downloadUrl(
    fileId: Id<"file">,
    variant?: FileVariant,
  ): Promise<{ url: string; expiresAt: Iso; file: StoredFileView }>;
  /** Where a file stands, for whoever may read it; signs nothing (polled while scanning). */
  fileStatus(fileId: Id<"file">): Promise<StoredFileView>;
  /**
   * The media library (ACA-893), newest first: `media.manage` only (owners and admins). A
   * purpose outside MEDIA_LIBRARY_PURPOSES is refused.
   */
  mediaLibrary(input: {
    purpose?: MediaLibraryPurpose;
    cursor?: string | null;
    limit?: number;
  }): Promise<MediaLibraryPage>;
  /**
   * Take a library item down: hidden at once everywhere, audited with the reason, deleted after
   * the retention window. Copies made from it go with it.
   */
  takeDownMedia(
    input: Idempotent & { fileId: Id<"file">; reason: string },
  ): Promise<MediaTakedownView>;
  /**
   * Copy a library item into a new file of `purpose` (MEDIA_USE_TARGETS only) for the caller: a
   * clean FileRef the slot's form keeps like an upload.
   */
  copyLibraryMedia(
    input: Idempotent & { fileId: Id<"file">; purpose: UploadPurpose },
  ): Promise<StoredFileView>;
}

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

/**
 * ACA-2192: the environment has no virus scanner, so the files service refuses an upload before
 * any link is issued and stores nothing. Screens show `error.code.files_scanning_unavailable`
 * ("Uploads aren't available yet. You can carry on without one.") and keep the field optional
 * where it was; retrying doesn't help until a scanner exists.
 */
export const UPLOADS_UNAVAILABLE_CODE = "files_scanning_unavailable";

/** The refusal from the upload link itself (a link issued before the scanner went away). */
export class UploadsUnavailableError extends ApiError {
  readonly errorCode = UPLOADS_UNAVAILABLE_CODE;
  constructor(message = "Uploads aren't available yet. You can carry on without one.") {
    super("failed_precondition", message);
    this.name = "UploadsUnavailableError";
  }
}

/** True when an upload was refused because this environment can't scan files (ACA-2192). */
export const isUploadsUnavailable = (e: unknown): boolean =>
  e instanceof UploadsUnavailableError || stableErrorCode(e) === UPLOADS_UNAVAILABLE_CODE;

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

/**
 * A PUT the storage answered with a non-2xx status. Same `code` as before (so callers that only
 * read the `ApiError` see no change); `status` lets the part uploader (`video-upload.ts`) tell an
 * expired link (403 / 404 / 410) from a final refusal (other 4xx) and from a blip (5xx).
 */
export class PutStatusError extends ApiError {
  constructor(
    readonly status: number,
    code: ApiError["code"],
    message: string,
  ) {
    super(code, message);
    this.name = "PutStatusError";
  }
}

/** The XMLHttpRequest surface used here and by the video chunk upload (this package is also compiled by the DOM-less services). */
export interface Xhr {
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
  getResponseHeader(name: string): string | null;
  addEventListener(t: "load" | "error" | "abort", f: () => void): void;
  abort(): void;
  send(body: Blob | null): void;
}

/** A new XMLHttpRequest from the runtime (browser or React Native). */
export const newXhr = (): Xhr =>
  new (globalThis as unknown as { XMLHttpRequest: new () => Xhr }).XMLHttpRequest();

/**
 * PUT the bytes to the signed URL with upload progress (XMLHttpRequest — `fetch` has no upload
 * progress events). No credentials or auth header: the signature is the authorisation.
 */
export const putWithProgress: PutBytes = (url, body, mime, { onProgress, signal }) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadAbortedError());
    const xhr = newXhr();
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
      } else if (refusalCode(xhr.responseText) === UPLOADS_UNAVAILABLE_CODE) {
        fail(new UploadsUnavailableError(refusalMessage(xhr.responseText)));
      } else if (xhr.status === 415 || xhr.status === 422) {
        // The service refused the content itself (an SVG it cannot make safe): say why.
        fail(new PutStatusError(xhr.status, "invalid_argument", refusalMessage(xhr.responseText)));
      } else
        fail(
          new PutStatusError(xhr.status, "unavailable", "The upload didn't go through — try again"),
        );
    });
    xhr.addEventListener("error", () =>
      fail(new ApiError("unavailable", "The upload didn't go through — try again")),
    );
    xhr.addEventListener("abort", () => fail(new UploadAbortedError()));
    signal?.addEventListener("abort", onAbort, { once: true });
    xhr.send(body);
  });

/** The stable `code` of a refused upload's JSON body, if any. */
function refusalCode(body: string): string | null {
  try {
    const c = (JSON.parse(body) as { code?: unknown }).code;
    return typeof c === "string" ? c : null;
  } catch {
    return null;
  }
}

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
  /**
   * A voice note's length in whole seconds (MSG-6: recorded in the console). Only a message
   * upload or a match's spoken note (`match_note`) may carry audio; the files service checks type, size (5 MB) and length (5 min) again.
   */
  durationSeconds?: number;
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
    { name, mime, sizeBytes: file.size, sha256, durationSeconds: opts.durationSeconds ?? null },
    {
      voice: opts.purpose === "message" || opts.purpose === MATCH_NOTE_PURPOSE,
      allowSvg: opts.allowSvg === true && opts.purpose === "brand_logo",
    },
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
    ...(opts.durationSeconds != null ? { durationSeconds: opts.durationSeconds } : {}),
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
