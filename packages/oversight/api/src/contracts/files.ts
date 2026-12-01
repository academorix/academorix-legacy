import type { Idempotent, IsoDateTime } from "./common";

/*
 * FILES domain: uploads and downloads of bytes (apps/academorix/docs/src/internal/specs/oversight-api.md, "Files and exports").
 *
 * No call of this contract carries bytes. A file reaches the server in three steps, and every
 * other write names it by its `fileId`:
 *
 *   1. `createUpload` (a write, idempotent per intent) states what is about to be sent (purpose,
 *      name, type, size, SHA-256). The server checks those against the purpose's limits and answers
 *      a signed `UploadTicket`: where to PUT the bytes, which headers to send, until when.
 *   2. The client PUTs the bytes to `ticket.url` (`uploadBytes` in the package does it: progress,
 *      cancel through an `AbortSignal`, resume of a large file). The object store is not the API:
 *      it answers HTTP statuses of its own, which the helper turns into the same `ApiError`s.
 *   3. `completeUpload` makes the stored object a `FileRef`. The server has the checksum and size
 *      checked, and starts the scan (malware, active content, and for a facility photo the check
 *      that no person is in it). `scanState` is `pending` until it is done; `getFile` shows it.
 *
 * A write that takes a file (`saveBrandDraft`, `fileAppeal`, `saveQuickNote`, ...) accepts a
 * `fileId` only when the file is the caller's own, of the right purpose, and `clean`. A file never
 * has a public URL: `createDownload` answers a signed URL that works for five minutes, and `createPreview`
 * one that works for a minute to draw a brand image (not recorded as a download).
 */

export const UPLOAD_PURPOSES = [
  "brand_logo_light",
  "brand_logo_dark",
  "brand_tab_icon",
  "evidence_document",
  "appeal_document",
  "visit_photo",
  "quick_note_photo",
  "boundary_import",
  "portal_import",
  "directory_metadata",
  "official_photo",
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export interface UploadLimit {
  /** The most bytes one file of this purpose may have. */
  maxBytes: number;
  /** The media types accepted, as the client declares and sends them. */
  contentTypes: readonly string[];
  /** The file name's endings that go with those types (lower case, with the dot). */
  extensions: readonly string[];
  /**
   * A photo of a place only: the server's check refuses a file that shows (or is tagged as
   * showing) a person (`photo_refused`). Never a person, never a child.
   */
  facilityOnly: boolean;
}

const MIB = 1024 * 1024;

/** What each purpose accepts. The server holds the same table; the app may read it to say so first. */
export const UPLOAD_LIMITS: Readonly<Record<UploadPurpose, UploadLimit>> = {
  brand_logo_light: {
    maxBytes: 2_000_000,
    contentTypes: ["image/svg+xml", "image/png"],
    extensions: [".svg", ".png"],
    facilityOnly: false,
  },
  brand_logo_dark: {
    maxBytes: 2_000_000,
    contentTypes: ["image/svg+xml", "image/png"],
    extensions: [".svg", ".png"],
    facilityOnly: false,
  },
  brand_tab_icon: {
    maxBytes: 2_000_000,
    contentTypes: ["image/svg+xml", "image/png"],
    extensions: [".svg", ".png"],
    facilityOnly: false,
  },
  evidence_document: {
    maxBytes: 20 * MIB,
    contentTypes: ["application/pdf", "image/jpeg", "image/png"],
    extensions: [".pdf", ".jpg", ".jpeg", ".png"],
    facilityOnly: false,
  },
  appeal_document: {
    maxBytes: 20 * MIB,
    contentTypes: ["application/pdf", "image/jpeg", "image/png"],
    extensions: [".pdf", ".jpg", ".jpeg", ".png"],
    facilityOnly: false,
  },
  visit_photo: {
    maxBytes: 12 * MIB,
    contentTypes: ["image/jpeg", "image/png", "image/heic"],
    extensions: [".jpg", ".jpeg", ".png", ".heic"],
    facilityOnly: true,
  },
  quick_note_photo: {
    maxBytes: 12 * MIB,
    contentTypes: ["image/jpeg", "image/png", "image/heic"],
    extensions: [".jpg", ".jpeg", ".png", ".heic"],
    facilityOnly: true,
  },
  boundary_import: {
    maxBytes: 50 * MIB,
    contentTypes: ["application/zip", "application/geo+json", "application/json"],
    extensions: [".zip", ".geojson", ".json"],
    facilityOnly: false,
  },
  portal_import: {
    maxBytes: 5 * MIB,
    contentTypes: ["text/csv"],
    extensions: [".csv"],
    facilityOnly: false,
  },
  /** The identity provider's SAML metadata document (`saveDirectoryConnection` with `metadataFileId`). */
  directory_metadata: {
    maxBytes: 2 * MIB,
    contentTypes: ["application/xml", "text/xml"],
    extensions: [".xml"],
    facilityOnly: false,
  },
  /**
   * An authority member's official photo (`submitOfficialPhoto`): a person on purpose, so not facility-only.
   * Private; shown to a visited academy only by a link signed per read (`getVisitInspectorPhoto`).
   */
  official_photo: {
    maxBytes: 5 * MIB,
    contentTypes: ["image/jpeg", "image/png"],
    extensions: [".jpg", ".jpeg", ".png"],
    facilityOnly: false,
  },
};

/** How long a signed upload URL works. */
export const UPLOAD_URL_SECONDS = 900;
/** How long a signed download URL works. */
export const DOWNLOAD_URL_SECONDS = 300;
/**
 * How long a signed preview URL works. A preview is drawn the moment it is read (the page turns the
 * bytes into a blob and drops the link), so it is shorter than a download's.
 */
export const PREVIEW_URL_SECONDS = 60;
/**
 * The purposes a preview can be made for: the brand's own images (a logo for light and dark
 * backgrounds, the tab icon). Nothing else has a preview: a document, a photo of a facility or an
 * appeal is opened only through `createDownload`, which is recorded.
 */
export const PREVIEW_PURPOSES = [
  "brand_logo_light",
  "brand_logo_dark",
  "brand_tab_icon",
] as const satisfies readonly UploadPurpose[];
/** A file this large or larger is sent in parts and can be resumed (`uploadBytes`). */
export const RESUMABLE_FROM_BYTES = 5 * MIB;
/** The size of a part of a resumable upload. */
export const UPLOAD_CHUNK_BYTES = 4 * MIB;
/** How many uploads one person may have open (created, not completed or expired) at once. */
export const MAX_OPEN_UPLOADS = 20;

/** `application/octet-stream` is never accepted: the declared type is the purpose's. */
export type UploadRefusal =
  /** The file is larger than the purpose's `maxBytes`. */
  | "too_large"
  /** The type or the name's ending is not one the purpose accepts. */
  | "unsupported_type"
  /** A facility photo that shows, or is tagged as showing, a person. */
  | "photo_refused"
  /** An image that carries script or other active content. */
  | "unsafe_content"
  /** The malware scan found something. */
  | "malware_found";

/** What can be wrong with an upload that is not about the file's own content. */
export type UploadFailure =
  | "checksum_mismatch"
  | "size_mismatch"
  /** The signed URL's time is over (15 minutes). */
  | "expired"
  /** `completeUpload` before any byte arrived. */
  | "no_bytes"
  | "unknown_purpose"
  | "not_allowed";

export type ScanState = "pending" | "clean" | "rejected";

export interface FileRef {
  fileId: string;
  name: string;
  size: number;
  contentType: string;
  /** Lower-case hex SHA-256 of the bytes, as the client declared and the server verified. */
  sha256: string;
  scanState: ScanState;
  /** Why a file is `rejected` (`photo_refused`, `unsafe_content`, `malware_found`). */
  reason?: UploadRefusal;
  purpose: UploadPurpose;
}

export interface CreateUploadInput extends Idempotent {
  purpose: UploadPurpose;
  /** 1 to 120 characters, no path separator. */
  fileName: string;
  contentType: string;
  /** Bytes, a positive integer. */
  size: number;
  /** Lower-case hex SHA-256 of the file. */
  sha256: string;
  /**
   * What the device's own check says the picture shows (`"person"`, ...). A facility photo tagged
   * with a person is refused. Optional; the server's check does not depend on it.
   */
  tags?: readonly string[];
}

/** Where and how to send the bytes. The headers are part of the signature: send them as given. */
export interface UploadTicket {
  uploadId: string;
  /** Signed. Works until `expiresAt`. */
  url: string;
  method: "PUT";
  headers: Readonly<Record<string, string>>;
  expiresAt: IsoDateTime;
  maxSize: number;
  /**
   * Bytes of this exact file (same purpose, name, type, size and checksum) the server already has
   * from an earlier attempt of the same person: send from here. Absent for a first attempt.
   */
  resumeFrom?: number;
}

/** A signed, short-lived link to the bytes. Never a public URL. */
export interface FileDownload {
  url: string;
  method: "GET";
  expiresAt: IsoDateTime;
  lastsSeconds: number;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  fileId?: string;
  exportId?: string;
}

/**
 * A signed, short-lived link to draw an image of the brand (`createPreview`). The same shape as a
 * download's link without the checksum or a file name: the page draws it and keeps nothing of it.
 */
export interface FilePreview {
  fileId: string;
  url: string;
  method: "GET";
  expiresAt: IsoDateTime;
  lastsSeconds: number;
  contentType: string;
  size: number;
}

export interface FilesApi {
  /**
   * Starts an upload. `invalid_argument` with reason `too_large`, `unsupported_type` (fields
   * `size`, `contentType`, `fileName`) or `unknown_purpose`; `permission_denied` for a purpose the
   * caller may not upload; `resource_exhausted` (`too_many_uploads`) past `MAX_OPEN_UPLOADS`.
   * Replays on its key; a second intent for the very same file answers the same `uploadId`
   * with `resumeFrom`.
   */
  createUpload(input: CreateUploadInput): Promise<UploadTicket>;
  /**
   * Makes the stored bytes a file. `failed_precondition` with reason `no_bytes`,
   * `checksum_mismatch`, `size_mismatch` or `expired`; `not_found` for an upload that is not the
   * caller's. A file the scan refuses is a success: `scanState: "rejected"` with its `reason`.
   */
  completeUpload(input: { uploadId: string } & Idempotent): Promise<FileRef>;
  /** A file of the caller's (or one they may read), with the state of its scan. */
  getFile(query: { fileId: string }): Promise<FileRef>;
  /**
   * A signed URL for the bytes. Recorded. `not_found` for a file the caller may not read,
   * `failed_precondition` with reason `not_clean` for a file that is pending or rejected.
   */
  createDownload(input: { fileId: string } & Idempotent): Promise<FileDownload>;
  /**
   * A signed URL (`PREVIEW_URL_SECONDS`) to draw a brand image the caller may read (`PREVIEW_PURPOSES`),
   * for the editor's preview, the email and the letterhead. **Not recorded as a download**: a preview
   * is the authority's own mark, shown on its public sign-in page once published, and never leaves the
   * page as a file. A call of its own (not `createDownload`) so the audit log keeps only real
   * openings. The link is served inline for an image only, `nosniff`, and an SVG with a sandboxing
   * policy so no script in it runs. `failed_precondition` with reason `not_previewable` for a file of
   * another purpose (open it with `createDownload`) and `not_clean` while it is pending or rejected;
   * `not_found` for a file the caller may not read. A write (POST) and withheld from the mutation
   * cache, like every signed link: it must not sit in the query cache.
   */
  createPreview(input: { fileId: string } & Idempotent): Promise<FilePreview>;
  /**
   * Deletes a file the caller uploaded. `failed_precondition` with reason `file_in_use` while a
   * record still refers to it.
   */
  deleteFile(input: { fileId: string } & Idempotent): Promise<{ fileId: string }>;
}
