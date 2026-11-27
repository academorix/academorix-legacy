import { randomBytes } from "node:crypto";
import { mkdtemp, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import { careFiles } from "./bucket";
import { uploadSlots } from "./cache";
import { coded } from "../../lib/errors";

/*
 * Storage seam for the `match_video` file slot (video analysis phase 5a, ADR 0041; endpoints in
 * video-upload.ts). `LocalFakeVideoStorage` is the only implementation that runs: one single-use
 * part URL per part on our own API (`PUT /file-uploads/:token`, the same 15-minute token scheme as
 * every other upload), parts kept under `<object key>/p/<n>` in the private `care-files` bucket.
 * `S3MultipartVideoStorage` is the seam for the real bucket in me-central-1 (S3
 * CreateMultipartUpload + presigned UploadPart URLs, credentials through `readAppSecret`); it
 * refuses until the video DPIA is signed and the bucket exists.
 */

export const MATCH_VIDEO_PURPOSE = "match_video";
/** Part size for the local fake (under the 10 MB body cap of `PUT /file-uploads/:token`). */
export const FAKE_PART_BYTES = 8 * 1024 * 1024;
export const VIDEO_STORAGE_NOT_CONFIGURED =
  "Match video storage is not configured until the video DPIA is signed";

export interface VideoUploadPart {
  partNumber: number;
  url: string;
  sizeBytes: number;
}

export interface MatchVideoStorage {
  readonly name: "fake" | "s3";
  createUpload(slot: {
    objectKey: string;
    mime: string;
    sizeBytes: number;
    /** The pending file row and its academy: a part is refused once the row is not pending. */
    fileId?: string;
    tenantId?: string;
  }): Promise<{ uploadId: string; partSize: number; parts: VideoUploadPart[] }>;
  /** The stored size once every part is there, or null while a part is missing. */
  completedSize(objectKey: string, sizeBytes: number, partSize: number): Promise<number | null>;
  remove(objectKey: string, sizeBytes: number, partSize: number): Promise<void>;
  /**
   * Join the stored parts into one private local file (mode 0600) for the local video worker
   * (runner "rfdetr", a developer machine only); returns its path. The caller deletes it.
   */
  stageLocal(objectKey: string, sizeBytes: number, partSize: number, ext: string): Promise<string>;
}

const partCount = (sizeBytes: number, partSize: number) => Math.ceil(sizeBytes / partSize);
const partKey = (objectKey: string, n: number) => `${objectKey}/p/${n}`;

/** The bucket keys of every part of a stored video (what `remove` deletes), for the cleanup outbox. */
export const videoPartKeys = (objectKey: string, sizeBytes: number, partSize: number): string[] =>
  Array.from({ length: partCount(sizeBytes, partSize) }, (_, i) => partKey(objectKey, i + 1));

export class LocalFakeVideoStorage implements MatchVideoStorage {
  readonly name = "fake" as const;

  async createUpload(slot: {
    objectKey: string;
    mime: string;
    sizeBytes: number;
    fileId?: string;
    tenantId?: string;
  }) {
    const parts: VideoUploadPart[] = [];
    const n = partCount(slot.sizeBytes, FAKE_PART_BYTES);
    for (let i = 1; i <= n; i++) {
      const size = i < n ? FAKE_PART_BYTES : slot.sizeBytes - FAKE_PART_BYTES * (n - 1);
      const token = randomBytes(32).toString("base64url");
      await uploadSlots.set(
        { token },
        {
          objectKey: partKey(slot.objectKey, i),
          mime: slot.mime,
          sizeBytes: size,
          ...(slot.fileId && slot.tenantId ? { fileId: slot.fileId, tenantId: slot.tenantId } : {}),
        },
      );
      parts.push({
        partNumber: i,
        url: `${appMeta().apiBaseUrl.replace(/\/$/, "")}/file-uploads/${token}`,
        sizeBytes: size,
      });
    }
    return { uploadId: `fake-${randomBytes(8).toString("hex")}`, partSize: FAKE_PART_BYTES, parts };
  }

  async completedSize(objectKey: string, sizeBytes: number, partSize: number) {
    let total = 0;
    for (let i = 1; i <= partCount(sizeBytes, partSize); i++) {
      const k = partKey(objectKey, i);
      if (!(await careFiles.exists(k))) return null;
      total += (await careFiles.attrs(k)).size;
    }
    return total;
  }

  async stageLocal(objectKey: string, sizeBytes: number, partSize: number, ext: string) {
    const dir = await mkdtemp(join(tmpdir(), "academorix-video-stage-"));
    const path = join(dir, `match.${ext}`);
    const fh = await open(path, "w", 0o600);
    try {
      for (let i = 1; i <= partCount(sizeBytes, partSize); i++)
        await fh.write(await careFiles.download(partKey(objectKey, i)));
    } finally {
      await fh.close();
    }
    return path;
  }

  async remove(objectKey: string, sizeBytes: number, partSize: number) {
    for (let i = 1; i <= partCount(sizeBytes, partSize); i++)
      await careFiles
        .remove(partKey(objectKey, i))
        .catch((e) => warn("files: video part remove failed", { error: String(e) }));
  }
}

/** The real bucket's seam: refuses until the video DPIA is signed (no provider before it). */
export class S3MultipartVideoStorage implements MatchVideoStorage {
  readonly name = "s3" as const;
  createUpload(): never {
    throw coded.failedPrecondition(
      "files_video_storage_not_configured",
      VIDEO_STORAGE_NOT_CONFIGURED,
    );
  }
  completedSize(): never {
    throw coded.failedPrecondition(
      "files_video_storage_not_configured",
      VIDEO_STORAGE_NOT_CONFIGURED,
    );
  }
  remove(): never {
    throw coded.failedPrecondition(
      "files_video_storage_not_configured",
      VIDEO_STORAGE_NOT_CONFIGURED,
    );
  }
  stageLocal(): never {
    throw coded.failedPrecondition(
      "files_video_storage_not_configured",
      VIDEO_STORAGE_NOT_CONFIGURED,
    );
  }
}

/** The storage in use: the local fake (the only one before the video DPIA is signed). */
export const videoStorage = (): MatchVideoStorage => new LocalFakeVideoStorage();
