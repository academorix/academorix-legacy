import { describe, expect, it } from "vitest";

import { expiresSoon, pickPlaybackUrl } from "../clip-url.function";

const now = Date.parse("2026-11-11T10:00:00Z");
const at = (secondsFromNow: number) => new Date(now + secondsFromNow * 1000).toISOString();

describe("pickPlaybackUrl", () => {
  it("starts on the first URL", () => {
    const incoming = { url: "a", expiresAt: at(600) };
    expect(pickPlaybackUrl({ current: null, incoming, failed: false, now })).toBe(incoming);
  });

  it("keeps the playing URL when a refetch brings a new token", () => {
    const current = { url: "a", expiresAt: at(600) };
    const incoming = { url: "b", expiresAt: at(900) };
    expect(pickPlaybackUrl({ current, incoming, failed: false, now })).toBe(current);
  });

  it("switches when playback failed", () => {
    const current = { url: "a", expiresAt: at(600) };
    const incoming = { url: "b", expiresAt: at(900) };
    expect(pickPlaybackUrl({ current, incoming, failed: true, now })).toBe(incoming);
  });

  it("switches when the current URL expires within 60 s", () => {
    const current = { url: "a", expiresAt: at(59) };
    const incoming = { url: "b", expiresAt: at(900) };
    expect(pickPlaybackUrl({ current, incoming, failed: false, now })).toBe(incoming);
  });

  it("does not switch at 61 s", () => {
    const current = { url: "a", expiresAt: at(61) };
    const incoming = { url: "b", expiresAt: at(900) };
    expect(pickPlaybackUrl({ current, incoming, failed: false, now })).toBe(current);
  });

  it("never treats an unknown expiry as expiring", () => {
    const current = { url: "a", expiresAt: null };
    expect(expiresSoon(current, now)).toBe(false);
    expect(pickPlaybackUrl({ current, incoming: { url: "b" }, failed: false, now })).toBe(current);
  });

  it("treats an expired URL as expiring", () => {
    expect(expiresSoon({ url: "a", expiresAt: at(-5) }, now)).toBe(true);
  });
});
