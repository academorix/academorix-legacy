// Academorix file contract:
// Purpose: the `video_blurs` table: one Doha face-blur pass of one stored file — its version, parameters' hash, status, the CPU job and attempt whose output is the blurred copy, what the worker reported (size, hash, length, a count of regions) and when the copy expires.
// Boundary: tenant-owned rows (RLS ENABLE + FORCE, migration 12); ids, codes and counts only: never a URL, an object key, a frame, a box or a face.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

/** The states of a blur pass (blur-rules.ts). */
export type VideoBlurStatus = "queued" | "running" | "succeeded" | "failed";

/** One blur pass of one stored file (blur.ts makes it before any GPU job may read the video). */
export const VideoBlurRow = defineEntity({
  name: "VideoBlurRow",
  tableName: "video_blurs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoBlur"),
    ...tenantColumns(),
    /** The file slot's owner, as its public id (vmt_ | vts_ | ska_). */
    ownerId: p.text(),
    fileId: publicIdRef("file"),
    blurVersion: p.text(),
    paramsSha256: p.text().fieldName("params_sha256"),
    status: p.text().$type<VideoBlurStatus>(),
    jobId: publicIdRef("videoJob").nullable(),
    jobAttempt: p.integer().nullable(),
    sizeBytes: p.bigint("number").nullable(),
    sha256: p.text().fieldName("sha256").nullable(),
    durationMs: p.integer().nullable(),
    regionsBlurred: p.integer().nullable(),
    errorCode: p.text().nullable(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    finishedAt: ts().nullable(),
    expiresAt: ts().nullable(),
    deletedAt: ts().nullable(),
  },
});
export type VideoBlur = InferEntity<typeof VideoBlurRow>;

export const BLUR_ENTITIES = [VideoBlurRow];
