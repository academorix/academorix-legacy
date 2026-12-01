// Academorix file contract:
// Purpose: proves the rules of a match's tracking file slot (ADR 0080): Parquet or nothing, owned by a match and nothing else, at most 128 MB.
// Boundary: pure.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  isParquet,
  TRACKING_MAX_BYTES,
  TRACKING_MIME,
  TRACKING_OUTPUT_NAME,
  trackingOwnerOk,
  VIDEO_TRACKING_PURPOSE,
} from "../actions/video-tracking-rules";

describe("the tracking file slot", () => {
  it("is Parquet: PAR1 at both ends, and more than the two marks", () => {
    expect(isParquet(Buffer.from("PAR1....rows....PAR1"))).toBe(true);
    expect(isParquet(Buffer.from("PAR1PAR1"))).toBe(false);
    expect(isParquet(Buffer.from("\x00\x00\x00 ftypisom....PAR1"))).toBe(false);
    expect(isParquet(Buffer.from("PAR1....rows....mp4!"))).toBe(false);
    expect(isParquet(new Uint8Array())).toBe(false);
  });

  it("is owned by a match, never by a person, a reel or a trial session", () => {
    expect(trackingOwnerOk(newPublicId("videoMatch"))).toBe(true);
    expect(trackingOwnerOk(newPublicId("athlete"))).toBe(false);
    expect(trackingOwnerOk(newPublicId("videoTrialSession"))).toBe(false);
    expect(trackingOwnerOk("vmt_not-an-id")).toBe(false);
  });

  it("has one name, one type and a cap", () => {
    expect(VIDEO_TRACKING_PURPOSE).toBe("video_tracking");
    expect(TRACKING_OUTPUT_NAME).toBe("tracking.parquet");
    expect(TRACKING_MIME).toBe("application/vnd.apache.parquet");
    expect(TRACKING_MAX_BYTES).toBe(128 * 1024 * 1024);
  });
});
