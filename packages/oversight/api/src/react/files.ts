import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * FILES hooks. A screen does not call these four writes in sequence by hand: `useOversightUpload`
 * (./upload.ts) runs the whole upload (hash, ticket, bytes, complete, scan). These are the pieces:
 * the state of one file, a download link, a delete.
 */

/** One file with the state of its scan. Pass `poll` to ask again while the scan is pending. */
export const useFile = (fileId: string | null, poll = false) =>
  useOversightRead(
    "files",
    "getFile",
    { fileId: fileId ?? "" },
    {
      enabled: fileId !== null,
      // Never keep a file's record after the screen closes, and ask again while it is checked.
      gcTime: 0,
      refetchInterval: poll ? 1000 : undefined,
    },
  );

/** A signed link for the bytes (5 minutes). Each press is a new intent with a new link. */
export const useCreateDownload = () => useOversightWrite("createDownload", []);

/**
 * A signed link to draw a brand image (a minute; not recorded as a download). Like a download's, the
 * answer is withheld from the cache: take it from `mutateAsync` and let it go once the bytes are read.
 */
export const useCreatePreview = () => useOversightWrite("createPreview", []);

/** Deletes a file nothing refers to. */
export const useDeleteFile = () => useOversightWrite("deleteFile", []);

/** The lower-level steps, for a caller that runs the protocol itself (`useOversightUpload` does not need them). */
export const useCreateUpload = () => useOversightWrite("createUpload", []);
export const useCompleteUpload = () => useOversightWrite("completeUpload", []);
