// Academorix file contract:
// Purpose: the rules of a match's tracking file slot (ADR 0080): its purpose, output name, type, size cap, the Parquet check and who may own it.
// Boundary: pure functions; no Encore, no database, no bucket.
// Runtime: encore service (files), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId } from "@academorix/db";

export const VIDEO_TRACKING_PURPOSE = "video_tracking";
/** The name the match's job and a rewrite write the file under, beside `result.json`. */
export const TRACKING_OUTPUT_NAME = "tracking.parquet";
export const TRACKING_MIME = "application/vnd.apache.parquet";
/** A full match at 25 Hz is about 60 MB; twice that is refused. */
export const TRACKING_MAX_BYTES = 128 * 1024 * 1024;

const MAGIC = Buffer.from("PAR1", "ascii");

/** A Parquet file starts and ends with `PAR1` (and is longer than the two of them). */
export function isParquet(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const head = Buffer.from(bytes.subarray(0, 4));
  const tail = Buffer.from(bytes.subarray(bytes.length - 4));
  return head.equals(MAGIC) && tail.equals(MAGIC);
}

/** The owner of a tracking file is a match (`vmt_…`); anything else is refused. */
export function trackingOwnerOk(ownerId: string): boolean {
  if (typeof ownerId !== "string" || !ownerId.startsWith("vmt_")) return false;
  try {
    fromPublicId("videoMatch", ownerId);
    return true;
  } catch {
    return false;
  }
}
