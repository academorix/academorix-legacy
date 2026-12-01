import { describe, expect, it } from "vitest";

import {
  cleanCode,
  codeComplete,
  holdLine,
  phoneChip,
  pollMs,
  publishTarget,
  recordAction,
  shouldPublish,
} from "../camera-phone-words.function";

/* The phone camera's Record screen choices (ACA-2830). */

const rtmps = { url: "rtmps://live.example/app", key: "k_secret" };
const srt = { url: "srt://live.example:778?passphrase=p" };

describe("publishTarget", () => {
  it("prefers RTMPS, falls back to SRT, and is null without an address", () => {
    expect(publishTarget({ rtmps, srt })).toEqual({ protocol: "rtmps", ...rtmps });
    expect(publishTarget({ rtmps: null, srt })).toEqual({ protocol: "srt", url: srt.url });
    expect(publishTarget({ rtmps: null, srt: null })).toBeNull();
    expect(publishTarget(null)).toBeNull();
  });
});

describe("phoneChip and holdLine", () => {
  it("every state has a tone and a word", () => {
    expect(phoneChip("recording")).toEqual({ key: "recording", tone: "success" });
    expect(phoneChip("held")).toEqual({ key: "held", tone: "warning" });
    expect(phoneChip("ready")).toEqual({ key: "ready", tone: "accent" });
    expect(phoneChip("no_session")).toEqual({ key: "no_session", tone: "neutral" });
    expect(phoneChip("not_added")).toEqual({ key: "not_added", tone: "neutral" });
  });
  it("says why only while held or without a session", () => {
    expect(holdLine({ state: "held", hold: "consent_missing" })).toBe("consent_missing");
    expect(holdLine({ state: "no_session", hold: "recording_off" })).toBe("recording_off");
    expect(holdLine({ state: "recording", hold: null })).toBeNull();
    expect(holdLine({ state: "ready", hold: "unknown" })).toBeNull();
  });
});

describe("recordAction and shouldPublish", () => {
  it("Record while a session runs; Stop once pressed; nothing otherwise", () => {
    expect(recordAction("ready")).toBe("record");
    expect(recordAction("held")).toBe("stop");
    expect(recordAction("recording")).toBe("stop");
    expect(recordAction("no_session")).toBeNull();
    expect(recordAction("not_added")).toBeNull();
  });
  it("sends only while recording, with an address, on a build that can", () => {
    expect(shouldPublish({ state: "recording", ingest: { rtmps, srt: null } }, true)).toBe(true);
    expect(shouldPublish({ state: "recording", ingest: { rtmps, srt: null } }, false)).toBe(false);
    expect(shouldPublish({ state: "held", ingest: { rtmps, srt: null } }, true)).toBe(false);
    expect(shouldPublish({ state: "recording", ingest: null }, true)).toBe(false);
  });
});

describe("pollMs and the code", () => {
  it("asks again as the server says, between 2 and 60 seconds", () => {
    expect(pollMs(10)).toBe(10_000);
    expect(pollMs(0)).toBe(2_000);
    expect(pollMs(600)).toBe(60_000);
    expect(pollMs(undefined)).toBe(10_000);
  });
  it("reads a typed code as six letters and digits", () => {
    expect(cleanCode("h3t-8r5")).toBe("H3T8R5");
    expect(cleanCode(" H3T 8R5 9")).toBe("H3T8R5");
    expect(codeComplete("H3T-8R")).toBe(false);
    expect(codeComplete("H3T-8R5")).toBe(true);
  });
});
