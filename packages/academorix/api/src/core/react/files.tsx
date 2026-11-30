import type { BusinessEntityId, Id } from "@academorix/domain";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import {
  fileStatusVia,
  pollFileStatusVia,
  UPLOAD_ACCEPTED_MIME,
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_FILES,
  uploadFileVia,
  type FileRef,
  type FileStatus,
  type FileVariant,
  type MediaLibraryPurpose,
  type UploadPurpose,
  type UploadSource,
} from "../platform/files";
import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * Upload hooks (services/platform/files). `useFileUpload` gives a screen an `upload(file)` that runs the
 * whole signed-URL flow for one file (hash → slot → PUT with progress → complete) and a
 * `pollStatus(fileId)` that follows the virus scan. Nothing here is cached: a FileRef lives in
 * the form that uploaded it until the owning service attaches it to a record.
 */

export const filesKeys = {
  download: (fileId: string, variant?: FileVariant) =>
    ["files", "download", fileId, variant ?? "original"] as const,
  entityDocument: (entityId: string, fileId: string) =>
    ["files", "entity-document", entityId, fileId] as const,
  status: (fileId: string) => ["files", "status", fileId] as const,
  /** The media library (ACA-893), per purpose filter ("all" = every purpose). */
  media: (purpose?: MediaLibraryPurpose) => ["files", "media", purpose ?? "all"] as const,
};

export interface FileUploadLimits {
  /** MIME types the service accepts. */
  accept: readonly string[];
  /** Bytes per file. */
  maxSizeBytes: number;
  /** Files per record (message attachments). */
  maxFiles: number;
}

export interface UseFileUpload {
  purpose: UploadPurpose;
  limits: FileUploadLimits;
  /**
   * Upload one file. Resolves with its FileRef (normally `scanning`); rejects with an `ApiError`
   * (show its message), or `UploadAbortedError` when `signal` aborted it (`isUploadAborted`).
   */
  upload(
    file: UploadSource,
    opts?: {
      onProgress?: (fraction: number) => void;
      signal?: AbortSignal;
      idempotencyKey?: string;
      /** Academy logo slots with `branding.svgLogo` on: let an SVG through to the service. */
      allowSvg?: boolean;
      /** A recorded voice note's length in whole seconds (message uploads only). */
      durationSeconds?: number;
    },
  ): Promise<FileRef>;
  /** One status read (clean / scanning / infected). */
  checkStatus(fileId: Id<"file">): Promise<FileStatus>;
  /** Follow the scan with back-off (~30 s); answers the first settled status, else `scanning`. */
  pollStatus(fileId: Id<"file">, opts?: { signal?: AbortSignal }): Promise<FileStatus>;
}

export function useFileUpload({ purpose }: { purpose: UploadPurpose }): UseFileUpload {
  const api = useApi();

  const upload = useCallback<UseFileUpload["upload"]>(
    (file, opts = {}) => uploadFileVia(api, file, { purpose, ...opts }),
    [api, purpose],
  );
  const checkStatus = useCallback((fileId: Id<"file">) => fileStatusVia(api, fileId), [api]);
  const pollStatus = useCallback<UseFileUpload["pollStatus"]>(
    (fileId, opts) => pollFileStatusVia(api, fileId, opts),
    [api],
  );

  return useMemo(
    () => ({
      purpose,
      limits: {
        accept: UPLOAD_ACCEPTED_MIME,
        maxSizeBytes: UPLOAD_MAX_BYTES,
        maxFiles: UPLOAD_MAX_FILES,
      },
      upload,
      checkStatus,
      pollStatus,
    }),
    [purpose, upload, checkStatus, pollStatus],
  );
}

/**
 * A short-lived signed GET URL for a clean file (5 min on the server; refreshed after 4). Not
 * kept once unused (`gcTime: 0`) and never retried — `failed_precondition` means still scanning
 * or infected, `not_found` means the caller may not read it.
 */
export const useFileDownloadUrl = (
  fileId: Id<"file"> | null | undefined,
  /** A bounded WebP for avatars, thumbnails and logos; omit for the original (downloads). */
  variant?: FileVariant,
) => {
  const api = useApi();
  return useQuery({
    queryKey: filesKeys.download(fileId ?? "", variant),
    queryFn: () => api.downloadUrl(fileId!, variant),
    enabled: !!fileId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
};

/**
 * A file's stored status (uploading, scanning, clean, quarantined …), read again every `pollMs`
 * while `keepPolling` says so (a scan in progress), then left alone. Never a download link.
 */
export const useFileStatus = (
  fileId: Id<"file"> | null | undefined,
  opts: {
    keepPolling?: (status: Awaited<ReturnType<typeof fileStatusVia>>) => boolean;
    pollMs?: number;
  } = {},
) => {
  const api = useApi();
  const { keepPolling, pollMs = 5000 } = opts;
  return useQuery({
    queryKey: filesKeys.status(fileId ?? ""),
    queryFn: () => fileStatusVia(api, fileId!),
    enabled: !!fileId,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      query.state.data !== undefined && keepPolling && !keepPolling(query.state.data)
        ? false
        : keepPolling
          ? pollMs
          : false,
  });
};

/**
 * A business entity's legal document as a signed GET URL, from any academy of the account (the
 * file stays under the academy that uploaded it). Same caching rules as `useFileDownloadUrl`.
 */
export const useEntityDocumentUrl = (
  entityId: BusinessEntityId | null | undefined,
  fileId: Id<"file"> | null | undefined,
) => {
  const api = useApi();
  return useQuery({
    queryKey: filesKeys.entityDocument(entityId ?? "", fileId ?? ""),
    queryFn: () => api.entityDocumentUrl({ entityId: entityId!, fileId: fileId! }),
    enabled: !!entityId && !!fileId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
};

/**
 * A logo reference (spec 043: `https://…` or an uploaded `fil_…`) as an image URL: an https
 * address as it is, an uploaded logo as a signed URL (the academy's members may read it once
 * the saved theme attached it). null while loading, when unreadable, or for anything else.
 */
export function useLogoUrl(ref: string | null | undefined): string | null {
  const file = ref?.startsWith("fil_") ? (ref as Id<"file">) : null;
  const signed = useFileDownloadUrl(file, "256");
  if (ref?.startsWith("https://")) return ref;
  return file ? (signed.data?.url ?? null) : null;
}

/**
 * The media library (ACA-893), newest first, "Show more" via `fetchNextPage`. `media.manage` only:
 * pass `enabled = false` for anyone else (the server refuses them anyway). The signed URLs last
 * 5 minutes, so pages are re-read every 4 and never kept once unused.
 */
export const useMediaLibrary = (purpose?: MediaLibraryPurpose, enabled = true) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: filesKeys.media(purpose),
    queryFn: ({ pageParam }) => api.mediaLibrary({ purpose, cursor: pageParam, limit: 30 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
};

/** Take a library item down (reason required); every files read is refreshed. */
export const useTakeDownMedia = () => usePageWrite("takeDownMedia", ["files"]);

/** Copy a library item into an upload slot (MEDIA_USE_TARGETS): resolves the new file. */
export const useCopyLibraryMedia = () => usePageWrite("copyLibraryMedia", ["files"]);
