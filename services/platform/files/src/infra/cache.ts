import { StructKeyspace, expireInHours, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "files/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** One pending upload, keyed by its single-use token (`upload.ts`). */
export interface UploadSlot {
  objectKey: string;
  mime: string;
  sizeBytes: number;
  /**
   * The file row the bytes belong to (public ids). `storeUpload` writes only while that row is
   * still `pending`, so a link (or a replayed `requestUpload`) can never overwrite a completed,
   * scanned object. Parts of a multipart video carry none (their row ends `stored` after complete).
   */
  fileId?: string;
  tenantId?: string;
}

// shortcut: best-effort under eviction (allkeys-lru); an evicted slot fails the PUT and the client
// retries with a fresh `requestUpload`. Move to a column on `files` if that ever shows in traces.
export const uploadSlots = new StructKeyspace<{ token: string }, UploadSlot>(cluster, {
  keyPattern: "files/upload/:token",
  defaultExpiry: expireInMinutes(15),
});
