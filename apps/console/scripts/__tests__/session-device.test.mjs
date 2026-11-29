#!/usr/bin/env node
/* Signed-in devices: a readable name from the user agent, and relative last-active time (D7). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseUserAgent, relativeTime } from "../../src/components/auth/session-device.ts";

const UA = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  edgeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
};

test("Chrome is named before the Safari token it also carries", () => {
  assert.deepEqual(parseUserAgent(UA.chromeMac), {
    browser: "Chrome",
    os: "macOS",
    kind: "desktop",
  });
});

test("Edge, Safari on iPhone, Firefox on Linux, an Android tablet", () => {
  assert.equal(parseUserAgent(UA.edgeWin).browser, "Edge");
  assert.equal(parseUserAgent(UA.edgeWin).os, "Windows");
  assert.deepEqual(parseUserAgent(UA.safariIphone), {
    browser: "Safari",
    os: "iOS",
    kind: "mobile",
  });
  assert.equal(parseUserAgent(UA.firefoxLinux).browser, "Firefox");
  assert.equal(parseUserAgent(UA.firefoxLinux).os, "Linux");
  assert.equal(parseUserAgent(UA.androidTablet).os, "Android");
  assert.equal(parseUserAgent(UA.androidTablet).kind, "tablet");
});

test("empty or unrecognised strings name nothing", () => {
  assert.deepEqual(parseUserAgent(null), { browser: null, os: null, kind: "unknown" });
  assert.deepEqual(parseUserAgent("curl/8"), { browser: null, os: null, kind: "unknown" });
});

test("relative time uses the largest whole unit", () => {
  const now = Date.parse("2026-11-10T12:00:00Z");
  assert.equal(relativeTime("2026-11-10T11:55:00Z", "en", now), "5 minutes ago");
  assert.equal(relativeTime("2026-11-10T09:00:00Z", "en", now), "3 hours ago");
  assert.equal(relativeTime("2026-11-09T12:00:00Z", "en", now), "yesterday");
  assert.equal(relativeTime("2026-11-10T11:59:40Z", "en", now), "this minute");
});

test("the desktop app's own session is named as the app, not as a browser", () => {
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) AcademorixDesktop/1.4.0";
  assert.deepEqual(parseUserAgent(mac), {
    browser: "Academorix desktop app",
    os: "macOS",
    kind: "desktop",
  });
  assert.equal(parseUserAgent("AcademorixDesktop/0").browser, "Academorix desktop app");
});
