import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  VISIT_ANSWER_LIMITS,
  VISIT_ANSWER_STORAGE,
  VISIT_VIDEO_PURPOSE,
  VISIT_VOICE_NOTE_PURPOSE,
  visitAnswerProblem,
} from "../actions/visit-answer-purpose";

/* The visit answer purposes (A13, ACA-878): limits, privacy and that no tenant upload takes them. */

const here = dirname(fileURLToPath(import.meta.url));

describe("visit answer purposes", () => {
  it("cap both recordings at 30 seconds", () => {
    expect(VISIT_ANSWER_LIMITS[VISIT_VIDEO_PURPOSE].maxDurationMs).toBe(30_000);
    expect(VISIT_ANSWER_LIMITS[VISIT_VOICE_NOTE_PURPOSE].maxDurationMs).toBe(30_000);
  });

  it("are private, scanned and never a variant or a downloadUrl", () => {
    expect(VISIT_ANSWER_STORAGE).toEqual({
      public: false,
      variants: false,
      downloadUrl: false,
      scanned: true,
    });
  });

  it("accept a fitting video and voice note", () => {
    expect(
      visitAnswerProblem({
        purpose: VISIT_VIDEO_PURPOSE,
        mime: "video/mp4",
        sizeBytes: 20_000_000,
        durationMs: 30_000,
      }),
    ).toBeNull();
    expect(
      visitAnswerProblem({
        purpose: VISIT_VOICE_NOTE_PURPOSE,
        mime: "audio/mp4",
        sizeBytes: 400_000,
        durationMs: 12_500,
      }),
    ).toBeNull();
  });

  it("refuse an unknown purpose, a wrong type, an empty or large file and a long recording", () => {
    const ok = { purpose: VISIT_VIDEO_PURPOSE, mime: "video/mp4", sizeBytes: 10, durationMs: 10 };
    expect(visitAnswerProblem({ ...ok, purpose: "document" })).toBe("purpose");
    expect(visitAnswerProblem({ ...ok, mime: "audio/mp4" })).toBe("mime");
    expect(visitAnswerProblem({ ...ok, mime: "image/jpeg" })).toBe("mime");
    expect(visitAnswerProblem({ ...ok, sizeBytes: 0 })).toBe("size");
    expect(visitAnswerProblem({ ...ok, sizeBytes: 32 * 1024 * 1024 + 1 })).toBe("size");
    expect(visitAnswerProblem({ ...ok, durationMs: 30_001 })).toBe("duration");
    expect(visitAnswerProblem({ ...ok, durationMs: 1.5 })).toBe("duration");
    expect(
      visitAnswerProblem({
        purpose: VISIT_VOICE_NOTE_PURPOSE,
        mime: "video/mp4",
        sizeBytes: 10,
        durationMs: 10,
      }),
    ).toBe("mime");
  });

  it("are not client upload purposes of a tenant (an authority is not a tenant)", () => {
    const api = readFileSync(join(here, "../actions/api.action.ts"), "utf8");
    const list = /const PURPOSES = \[([\s\S]*?)\] as const;/.exec(api)?.[1] ?? "";
    expect(list.length).toBeGreaterThan(0);
    expect(list).not.toContain(VISIT_VIDEO_PURPOSE);
    expect(list).not.toContain(VISIT_VOICE_NOTE_PURPOSE);
    expect(list).not.toContain("VISIT_VIDEO_PURPOSE");
    expect(list).not.toContain("VISIT_VOICE_NOTE_PURPOSE");
  });
});
