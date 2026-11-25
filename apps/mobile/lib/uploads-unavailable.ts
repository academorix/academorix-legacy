import { isUploadsUnavailable } from "@academorix/api";

import type { T } from "@/lib/message";

/*
 * ACA-2192: an environment without a virus scanner refuses every upload before a link is issued
 * (`files_scanning_unavailable`) and stores nothing. Every upload surface says so plainly —
 * "Uploads aren't available yet. You can carry on without one." — instead of a generic failure,
 * and a record whose photo or file is optional still saves without it.
 */

/** The catalogue sentence when an upload was refused for want of a scanner, else null. */
export function uploadsUnavailableText(t: T, e: unknown): string | null {
  return isUploadsUnavailable(e) ? t("error.code.files_scanning_unavailable") : null;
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
