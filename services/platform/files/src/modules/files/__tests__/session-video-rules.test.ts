// Academorix file contract:
// Purpose: proves a stream recording is read only from the streaming provider's own signed download address over https (no other host, port, credentials, query or path), and the fake's inline body only under test or on a developer's machine.
// Boundary: pure; plain vitest runs it.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

import { describe, expect, it } from "vitest";

import { streamDownloadAllowed } from "../actions/session-video-rules";

const CLOUD = { type: "production", cloud: "gcp" };
const TEST = { type: "test", cloud: "local" };
const TOKEN = "eyJhbGciOiJSUzI1NiJ9.payload.signature-part";
const GOOD = `https://customer-abc123xyz.cloudflarestream.com/${TOKEN}/downloads/default.mp4`;

describe("streamDownloadAllowed", () => {
  it("takes the provider's own signed download address", () => {
    expect(streamDownloadAllowed(GOOD, CLOUD)).toBe(true);
    expect(streamDownloadAllowed(GOOD.replace(".com/", ".com:443/"), CLOUD)).toBe(true);
  });

  it("refuses any other host, scheme, port, credentials, query, fragment or path", () => {
    for (const url of [
      GOOD.replace("https:", "http:"),
      GOOD.replace("customer-abc123xyz.cloudflarestream.com", "evil.example.com"),
      GOOD.replace(
        "customer-abc123xyz.cloudflarestream.com",
        "customer-abc123xyz.cloudflarestream.com.evil.io",
      ),
      GOOD.replace("customer-abc123xyz", "videodelivery"),
      GOOD.replace(".com/", ".com:8443/"),
      GOOD.replace("https://", "https://user:pass@"),
      `${GOOD}?redirect=https://evil.example.com`,
      `${GOOD}#x`,
      GOOD.replace("/downloads/default.mp4", "/manifest/video.m3u8"),
      `https://customer-abc123xyz.cloudflarestream.com/short/downloads/default.mp4`,
      "not a url",
      "",
    ])
      expect(streamDownloadAllowed(url, CLOUD)).toBe(false);
  });

  it("takes the fake's inline body only under test or on a developer's machine", () => {
    const inline = "data:video/mp4;base64,AAAA";
    expect(streamDownloadAllowed(inline, TEST)).toBe(true);
    expect(streamDownloadAllowed(inline, { type: "development", cloud: "local" })).toBe(true);
    expect(streamDownloadAllowed(inline, CLOUD)).toBe(false);
    expect(streamDownloadAllowed(inline, { type: "development", cloud: "gcp" })).toBe(false);
    expect(streamDownloadAllowed("data:text/html;base64,AAAA", TEST)).toBe(false);
  });
});
