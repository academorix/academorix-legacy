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
  alwaysOpenInApp,
  alwaysOpenInAppToggle,
  appDeepLink,
  appScheme,
  cameFromDesktop,
  desktopOs,
  handoffDue,
  usesDesktopApp,
  withoutFromDesktop,
} from "../../src/functions/app-promo.function.ts";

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

describe("open in the desktop app", () => {
  const MAC_DESKTOP =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130 Safari/537.36";
  const WIN =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36";

  it("knows the desktop app from the server's sign-in history only", () => {
    assert.ok(usesDesktopApp([{ browser: "Chrome" }, { browser: "Academorix desktop app" }]));
    assert.ok(!usesDesktopApp([{ browser: "Chrome" }, { browser: "Academorix app" }]));
    assert.ok(!usesDesktopApp([]));
  });

  it("is for a computer the app exists for", () => {
    assert.equal(desktopOs({ userAgent: MAC_DESKTOP }), "Mac");
    assert.equal(desktopOs({ userAgent: WIN }), "Windows");
    assert.equal(desktopOs({ userAgent: IPHONE }), null);
    assert.equal(desktopOs({ userAgent: ANDROID_PHONE }), null);
    assert.equal(desktopOs({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), null);
  });

  it("builds the deep link for a console path and nothing else", () => {
    assert.equal(
      appDeepLink("/people/athletes?view=all"),
      "academorix:///people/athletes?view=all",
    );
    assert.equal(appDeepLink("/"), "academorix:///");
    assert.equal(appDeepLink("//evil.example/x"), "academorix:///");
    assert.equal(appDeepLink("https://evil.example"), "academorix:///");
  });

  it("each environment's console opens its own app", () => {
    assert.equal(appScheme("production"), "academorix");
    assert.equal(appScheme("development"), "academorix");
    assert.equal(appScheme("staging"), "academorix-staging");
    assert.equal(appDeepLink("/teams", appScheme("staging")), "academorix-staging:///teams");
    assert.equal(appDeepLink("//evil.example", appScheme("staging")), "academorix-staging:///");
  });

  it("recognises and removes the from-the-desktop mark", () => {
    assert.ok(cameFromDesktop("?checkout=done&from=desktop"));
    assert.ok(!cameFromDesktop("?from=email"));
    assert.equal(withoutFromDesktop("?checkout=done&from=desktop"), "?checkout=done");
    assert.equal(withoutFromDesktop("?from=desktop"), "");
    assert.equal(withoutFromDesktop("?from=email"), "?from=email");
  });

  it("the always choice can be turned on and off again on a list that only grows", () => {
    const ids = new Set();
    const has = (id) => ids.has(id);
    assert.equal(alwaysOpenInApp(has), false);
    assert.equal(alwaysOpenInAppToggle(has, false), null);
    ids.add(alwaysOpenInAppToggle(has, true));
    assert.equal(alwaysOpenInApp(has), true);
    assert.equal(alwaysOpenInAppToggle(has, true), null);
    ids.add(alwaysOpenInAppToggle(has, false));
    assert.equal(alwaysOpenInApp(has), false);
    ids.add(alwaysOpenInAppToggle(has, true));
    assert.equal(alwaysOpenInApp(has), true);
    assert.deepEqual([...ids], ["open-in-app.on.1", "open-in-app.off.1", "open-in-app.on.2"]);
  });

  it("the handoff page is for an outside link, once per tab, only for people who asked", () => {
    const due = {
      always: true,
      usesApp: true,
      os: "Mac",
      arrived: true,
      shownThisTab: false,
      fromDesktop: false,
    };
    assert.ok(handoffDue(due));
    for (const off of [
      { always: false },
      { usesApp: false },
      { os: null },
      { arrived: false },
      { shownThisTab: true },
      { fromDesktop: true },
    ])
      assert.ok(!handoffDue({ ...due, ...off }), JSON.stringify(off));
  });
});
