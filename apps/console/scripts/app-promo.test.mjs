#!/usr/bin/env node
/*
 * "Get the apps": who sees the phone banner, how long a dismissal holds, and how a native-app
 * sign-in is recognised.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  APP_BANNER_SNOOZE_MS,
  appBannerDue,
  isPhoneBrowser,
  phonePlatform,
  signedInOnApp,
} from "../src/lib/app-promo.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) Chrome/130 Safari/537.36";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15";

describe("app promotion", () => {
  it("offers the banner on phones only", () => {
    assert.equal(isPhoneBrowser({ userAgent: IPHONE }), true);
    assert.equal(isPhoneBrowser({ userAgent: ANDROID_PHONE }), true);
    assert.equal(isPhoneBrowser({ userAgent: ANDROID_TABLET }), false);
    assert.equal(isPhoneBrowser({ userAgent: IPAD }), false);
    assert.equal(isPhoneBrowser({ userAgent: MAC }), false);
  });

  it("sends a phone to its own store", () => {
    assert.equal(phonePlatform({ userAgent: IPHONE }), "ios");
    assert.equal(phonePlatform({ userAgent: ANDROID_PHONE }), "android");
  });

  it("keeps a dismissed banner away for 30 days", () => {
    const at = 1_000_000;
    assert.equal(appBannerDue(null, at), true);
    assert.equal(appBannerDue(at, at + APP_BANNER_SNOOZE_MS - 1), false);
    assert.equal(appBannerDue(at, at + APP_BANNER_SNOOZE_MS), true);
  });

  it("reads a native-app sign-in from the server's label", () => {
    assert.equal(signedInOnApp([{ browser: "Chrome" }, { browser: null }]), false);
    assert.equal(signedInOnApp([{ browser: "Safari" }, { browser: "Academorix app" }]), true);
  });
});
