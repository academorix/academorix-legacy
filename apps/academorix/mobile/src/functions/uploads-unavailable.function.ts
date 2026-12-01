import { isUploadsUnavailable } from "@academorix/api";

import type { T } from "@/src/types/message.type";

/*
 * ACA-2192: an environment without a virus scanner refuses every upload before a link is issued
 * (`files_scanning_unavailable`) and stores nothing. Every upload surface says so plainly —
 * "Uploads aren't available yet. You can carry on without one." — instead of a generic failure,
 * and a record whose photo or file is optional still saves without it.
 */

/**
 * The catalogue sentence when an upload was refused for want of a scanner, else null. A surface
 * where the upload is the point (the official photo, reading a document, a skills clip) passes its
 * own `line`: "You can carry on without one" would be wrong there (ACA-2224).
 */
export function uploadsUnavailableText(t: T, e: unknown, line?: string): string | null {
  if (!isUploadsUnavailable(e)) return null;
  return line ?? t("error.code.files_scanning_unavailable");
}

/**
 * Run an optional upload. When uploads aren't available here, answer null (the caller saves the
 * record without the file) and call `onUnavailable` so the screen can say why; any other failure
 * throws exactly as before.
 */
export async function optionalUpload<R>(
  run: () => Promise<R>,
  onUnavailable: () => void,
): Promise<R | null> {
  try {
    return await run();
  } catch (e) {
    if (!isUploadsUnavailable(e)) throw e;
    onUnavailable();
    return null;
  }
}
