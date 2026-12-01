import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  detectPlatform,
  storeLinkTarget,
} from "../../src/functions/marketing/store-link.function.ts";

const STORES = {
  appStore: "https://apps.apple.com/app/id6818081943",
  googlePlay: "https://play.google.com/store/apps/details?id=app.academorix.mobile",
};
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15";
const CRAWLER = "WhatsApp/2.24.1 A";

describe("storeLinkTarget", () => {
  it("sends phones to their own store", () => {
    assert.equal(storeLinkTarget(IPHONE, STORES, "/download"), STORES.appStore);
    assert.equal(storeLinkTarget(ANDROID, STORES, "/download"), STORES.googlePlay);
  });

  it("sends desktops, crawlers and unknown agents to the download page", () => {
    assert.equal(storeLinkTarget(MAC, STORES, "/ar/download"), "/ar/download");
    assert.equal(storeLinkTarget(CRAWLER, STORES, "/download"), "/download");
    assert.equal(storeLinkTarget(null, STORES, "/download"), "/download");
  });

  it("falls back to the download page while a store listing is unset", () => {
    assert.equal(storeLinkTarget(IPHONE, {}, "/ru/download"), "/ru/download");
    assert.equal(storeLinkTarget(ANDROID, { appStore: STORES.appStore }, "/download"), "/download");
  });
});

describe("detectPlatform", () => {
  const WINDOWS =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36";
  const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36";

  it("names the four platforms", () => {
    assert.equal(detectPlatform(IPHONE), "ios");
    assert.equal(detectPlatform(ANDROID), "android");
    assert.equal(detectPlatform(MAC), "mac");
    assert.equal(detectPlatform(WINDOWS), "windows");
  });

  it("reads an iPad that reports a Mac by its touch screen", () => {
    assert.equal(detectPlatform(MAC, 5), "ios");
  });

  it("answers null where there is no app, so the page lists everything", () => {
    assert.equal(detectPlatform(LINUX), null);
    assert.equal(detectPlatform(CRAWLER), null);
    assert.equal(detectPlatform(null), null);
  });
});
