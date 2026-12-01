import { describe, expect, it } from "vitest";

import { DOWNLOAD_TTL_S, downloadTtlSeconds, VOICE_LINK_SLACK_S } from "../actions/voice-link";

/*
 * Backlog FU 47 (ACA-765), the pure rule: a voice note's signed link lives for one playback (its
 * length plus a minute), never longer than the five minutes every other download keeps.
 */

const voice = { purpose: "message", mime: "audio/mp4" };

describe("downloadTtlSeconds", () => {
  it("sizes a voice note's link to its length plus the slack", () => {
    expect(VOICE_LINK_SLACK_S).toBe(60);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 15 })).toBe(15 + VOICE_LINK_SLACK_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 1 })).toBe(1 + VOICE_LINK_SLACK_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 4.2 })).toBe(5 + VOICE_LINK_SLACK_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 239 })).toBe(239 + VOICE_LINK_SLACK_S);
  });

  it("covers every voice type, not only m4a", () => {
    for (const mime of ["audio/mpeg", "audio/webm", "audio/ogg"])
      expect(downloadTtlSeconds({ purpose: "message", mime, durationSeconds: 20 })).toBe(
        20 + VOICE_LINK_SLACK_S,
      );
  });

  it("never goes above the five minutes of any other download", () => {
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 240 })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 300 })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 9999 })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: Number.POSITIVE_INFINITY })).toBe(
      DOWNLOAD_TTL_S,
    );
  });

  it("keeps five minutes for everything that is not a measured voice note", () => {
    expect(DOWNLOAD_TTL_S).toBe(300);
    expect(
      downloadTtlSeconds({ purpose: "message", mime: "image/png", durationSeconds: null }),
    ).toBe(DOWNLOAD_TTL_S);
    expect(
      downloadTtlSeconds({ purpose: "message", mime: "application/pdf", durationSeconds: 15 }),
    ).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: null })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: 0 })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: -5 })).toBe(DOWNLOAD_TTL_S);
    expect(downloadTtlSeconds({ ...voice, durationSeconds: Number.NaN })).toBe(DOWNLOAD_TTL_S);
    expect(
      downloadTtlSeconds({ purpose: "document", mime: "audio/mp4", durationSeconds: 15 }),
    ).toBe(DOWNLOAD_TTL_S);
  });
});
