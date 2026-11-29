// Academorix file contract:
// Purpose: the coach live view's provider boundary (ACA-2833, ADR 0081): a recorder is only ever handed an SRT or
// RTMPS feed (never WHIP), a coach only an https playback address that ends with the grant, and the fake behaves.
// Boundary: pure; no Encore runtime, no network.
// Runtime: vitest (plain)
// Governing contract: docs/adr/0081-coach-live-view.md

import { describe, expect, it } from "vitest";

import { safeFeed, safePlayback } from "./live-provider";
import { FakeLiveProvider } from "./live-provider-fake";

describe("no WHIP ingest (ADR 0034 section 7, CD-21)", () => {
  it("passes an SRT or RTMPS feed through unchanged", () => {
    expect(safeFeed({ protocol: "srt", url: "srt://live.example:778?streamid=a" })).toEqual({
      protocol: "srt",
      url: "srt://live.example:778?streamid=a",
    });
    expect(safeFeed({ protocol: "rtmps", url: "rtmps://live.example/live/a" })).toEqual({
      protocol: "rtmps",
      url: "rtmps://live.example/live/a",
    });
  });

  it("drops a WHIP answer, a plain RTMP feed and a protocol that does not match its address", () => {
    expect(safeFeed({ protocol: "whip", url: "https://x.example/a/webRTC/publish" })).toBeNull();
    expect(safeFeed({ protocol: "webrtc", url: "https://x.example/a/webRTC/publish" })).toBeNull();
    expect(safeFeed({ protocol: "rtmp", url: "rtmp://x.example/live/a" })).toBeNull();
    expect(safeFeed({ protocol: "srt", url: "https://x.example/a/webRTC/publish" })).toBeNull();
    expect(safeFeed({ protocol: "rtmps", url: "srt://x.example:778" })).toBeNull();
  });

  it("the fake answering with WHIP is caught at the boundary", async () => {
    const p = new FakeLiveProvider();
    const { inputRef } = await p.createInput("vcm_1");
    expect(safeFeed(await p.ingest(inputRef))?.protocol).toBe("srt");
    p.ingestProtocol = "rtmps";
    expect(safeFeed(await p.ingest(inputRef))?.protocol).toBe("rtmps");
    p.ingestProtocol = "whip";
    expect(safeFeed(await p.ingest(inputRef))).toBeNull();
  });
});

describe("playback for the coach's app", () => {
  const until = new Date("2026-11-29T15:02:00.000Z");

  it("never outlives the grant", () => {
    expect(
      safePlayback(
        { whepUrl: "https://x.example/t/webRTC/play", expiresAt: "2026-11-29T16:00:00.000Z" },
        until,
      ),
    ).toEqual({ whepUrl: "https://x.example/t/webRTC/play", expiresAt: until.toISOString() });
  });

  it("refuses a plain-http address, one with a user in it, and an unreadable time", () => {
    expect(
      safePlayback({ whepUrl: "http://x.example/t", expiresAt: until.toISOString() }, until),
    ).toBeNull();
    expect(
      safePlayback({ whepUrl: "https://u:p@x.example/t", expiresAt: until.toISOString() }, until),
    ).toBeNull();
    expect(safePlayback({ whepUrl: "https://x.example/t", expiresAt: "soon" }, until)).toBeNull();
    expect(
      safePlayback({ whepUrl: "not a url", expiresAt: until.toISOString() }, until),
    ).toBeNull();
  });

  it("the fake's inputs work until deleted", async () => {
    const p = new FakeLiveProvider();
    const { inputRef } = await p.createInput("vcm_2");
    const pb = await p.playback(inputRef, until);
    expect(pb.whepUrl).toMatch(/^https:\/\/live\.invalid\/[A-Za-z0-9_-]+\/webRTC\/play$/);
    await p.deleteInput(inputRef);
    await expect(p.playback(inputRef, until)).rejects.toThrow();
    expect(p.calls.map((c) => c.op)).toEqual([
      "createInput",
      "playback",
      "deleteInput",
      "playback",
    ]);
  });
});
