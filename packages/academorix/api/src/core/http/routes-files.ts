import type { StoredFileView } from "../platform/files";
import type { HttpRoutes } from "./routes";

/*
 * Uploads (services/platform/files) — spread into `HTTP_ROUTES`. The PUT of the bytes to the signed URL is
 * not an Encore call: `uploadFileVia` (../files.ts) does it with XMLHttpRequest for progress.
 * The wire `StoredFileWire` widens `purpose` / `status` / ids to string; the service only ever
 * writes the closed values, so the cast is honest (the files service owns both lists).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const FILES_ROUTES: HttpRoutes = {
  requestUpload: {
    service: "files",
    endpoint: "POST /files/uploads",
    impl: (c) => (i) =>
      wire(
        c.enc.files.requestUpload({
          idempotencyKey: i.idempotencyKey,
          purpose: i.purpose,
          name: i.name,
          mime: i.mime,
          sizeBytes: i.sizeBytes,
          sha256: i.sha256 ?? null,
          durationSeconds: i.durationSeconds ?? null,
        }),
      ),
  },
  completeUpload: {
    service: "files",
    endpoint: "PUT /files/:fileId/complete",
    impl: (c) => (i) =>
      wire(c.enc.files.completeUpload(i.fileId, { idempotencyKey: i.idempotencyKey })),
  },
  downloadUrl: {
    service: "files",
    endpoint: "GET /files/:fileId/download",
    impl: (c) => (fileId, variant) => wire(c.enc.files.downloadUrl(fileId, { variant })),
  },
  fileStatus: {
    service: "files",
    endpoint: "GET /files/:fileId/status",
    impl: (c) => (fileId) => wire(c.enc.files.fileStatus(fileId)),
  },
  // The media library (ACA-893): media.manage only; the server re-checks every call.
  mediaLibrary: {
    service: "files",
    endpoint: "GET /files/media",
    impl: (c) => (i) =>
      wire(
        c.enc.files.mediaLibrary({
          purpose: i.purpose,
          cursor: i.cursor ?? undefined,
          limit: i.limit,
        }),
      ),
  },
  takeDownMedia: {
    service: "files",
    endpoint: "POST /files/media/:fileId/takedown",
    impl: (c) => (i) =>
      wire(
        c.enc.files.takeDownMedia(i.fileId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  copyLibraryMedia: {
    service: "files",
    endpoint: "POST /files/media/:fileId/copy",
    impl: (c) => async (i) =>
      (
        await wire<{ file: StoredFileView }>(
          c.enc.files.copyLibraryMedia(i.fileId, {
            idempotencyKey: i.idempotencyKey,
            purpose: i.purpose,
          }),
        )
      ).file,
  },
};
