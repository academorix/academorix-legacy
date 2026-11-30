import { isApiError, isUploadsUnavailable } from "@academorix/api";

/*
 * What a failed upload row in <FileDropzone> shows. ACA-2192: an environment without a virus
 * scanner refuses the upload before any link is issued (`files_scanning_unavailable`); the row
 * then says "Uploads aren't available yet. You can carry on without one." (the catalogue's
 * `error.code.files_scanning_unavailable`), offers no retry and the field stays optional.
 */

/** The catalogue key the unavailable row shows. */
export const UPLOADS_UNAVAILABLE_KEY = "error.code.files_scanning_unavailable";

export type UploadFailure =
  | { phase: "unavailable"; error: null }
  /** `error` null: the caller shows its generic sentence. */
  | { phase: "failed"; error: string | null };

export function uploadFailure(e: unknown): UploadFailure {
  if (isUploadsUnavailable(e)) return { phase: "unavailable", error: null };
  return { phase: "failed", error: isApiError(e) ? e.message : null };
}
