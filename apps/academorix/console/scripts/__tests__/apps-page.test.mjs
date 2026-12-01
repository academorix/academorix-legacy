#!/usr/bin/env node
/*
 * The Apps page (backlog X19): which desktop installer comes first, the card order on a phone,
 * the "inside the desktop app" state, the front-desk actions and the click ids.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  APPS_CARDS,
  APPS_PAGE_AREA,
  APPS_PAGE_CTA,
  appsCardOrder,
  desktopCardState,
  desktopOffer,
  desktopPlatform,
  frontDeskActions,
  FRONT_DESK_PATHS,
} from "../../src/functions/apps-page-model.function.ts";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const UBUNTU_FIREFOX =
  "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0";
const CHROME_OS = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/130.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) Chrome/130 Safari/537.36";
// Chromium's reduced user agent: the string says little, the client hints say the rest.
const REDUCED = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36";

describe("desktop platform choice", () => {
  it("reads the user agent", () => {
    assert.equal(desktopPlatform({ userAgent: MAC }), "mac");
    assert.equal(desktopPlatform({ userAgent: WINDOWS }), "windows");
    assert.equal(desktopPlatform({ userAgent: LINUX }), "linux");
    assert.equal(desktopPlatform({ userAgent: UBUNTU_FIREFOX }), "linux");
    assert.equal(desktopPlatform({ userAgent: CHROME_OS }), "unknown");
    assert.equal(desktopPlatform({ userAgent: "" }), "unknown");
    assert.equal(desktopPlatform({ userAgent: "curl/8.4.0" }), "unknown");
  });

  it("treats phones and tablets as phones", () => {
    assert.equal(desktopPlatform({ userAgent: IPHONE }), "phone");
    assert.equal(desktopPlatform({ userAgent: IPAD }), "phone");
    assert.equal(desktopPlatform({ userAgent: ANDROID_PHONE }), "phone");
    assert.equal(desktopPlatform({ userAgent: ANDROID_TABLET }), "phone");
    // iPadOS asking for the desktop site: a Mac user agent with touch points.
    assert.equal(
      desktopPlatform({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 5 }),
      "phone",
    );
    assert.equal(
      desktopPlatform({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 0 }),
      "mac",
    );
  });

  it("prefers navigator.platform over the user agent", () => {
    assert.equal(desktopPlatform({ userAgent: REDUCED, platform: "Win32" }), "windows");
    assert.equal(desktopPlatform({ userAgent: REDUCED, platform: "MacIntel" }), "mac");
    assert.equal(desktopPlatform({ userAgent: REDUCED, platform: "Linux x86_64" }), "linux");
    assert.equal(desktopPlatform({ userAgent: REDUCED, platform: "" }), "linux");
  });

  it("prefers userAgentData over navigator.platform", () => {
    const hints = (platform, mobile = false) => ({
      userAgent: REDUCED,
      platform: "Linux x86_64",
      userAgentData: { platform, mobile },
    });
    assert.equal(desktopPlatform(hints("macOS")), "mac");
    assert.equal(desktopPlatform(hints("Windows")), "windows");
    assert.equal(desktopPlatform(hints("Linux")), "linux");
    assert.equal(desktopPlatform(hints("Chrome OS")), "unknown");
    assert.equal(desktopPlatform(hints("Android", true)), "phone");
    assert.equal(desktopPlatform(hints("Windows", true)), "phone");
    assert.equal(desktopPlatform(hints("")), "linux");
    assert.equal(desktopPlatform({ userAgent: WINDOWS, userAgentData: null }), "windows");
  });

  it("puts the visitor's own installer first", () => {
    assert.deepEqual(desktopOffer("mac"), { primary: "mac", secondary: ["windows"] });
    assert.deepEqual(desktopOffer("windows"), { primary: "windows", secondary: ["mac"] });
    for (const p of ["linux", "phone", "unknown"])
      assert.deepEqual(desktopOffer(p), { primary: null, secondary: ["mac", "windows"] });
  });
});

describe("apps page cards", () => {
  it("puts the phone app first on a phone", () => {
    assert.deepEqual(appsCardOrder("phone"), ["mobile", "desktop", "frontDesk", "everywhere"]);
  });

  it("keeps the desktop card first on a computer", () => {
    for (const p of ["mac", "windows", "linux", "unknown"])
      assert.deepEqual(appsCardOrder(p), [...APPS_CARDS]);
    assert.equal(appsCardOrder("mac")[0], "desktop");
  });

  it("shows every card once, whatever the platform", () => {
    for (const p of ["mac", "windows", "linux", "phone", "unknown"])
      assert.deepEqual([...appsCardOrder(p)].sort(), [...APPS_CARDS].sort());
  });
});

describe("inside the desktop app", () => {
  it("says so with the version instead of offering a download", () => {
    for (const platform of ["mac", "windows", "linux", "unknown"])
      assert.deepEqual(desktopCardState({ inDesktopApp: true, version: "1.4.2", platform }), {
        kind: "installed",
        version: "1.4.2",
      });
  });

  it("offers the downloads in a browser", () => {
    assert.deepEqual(desktopCardState({ inDesktopApp: false, version: "1.4.2", platform: "mac" }), {
      kind: "download",
      offer: { primary: "mac", secondary: ["windows"] },
      onPhone: false,
    });
    const phone = desktopCardState({ inDesktopApp: false, version: "1.4.2", platform: "phone" });
    assert.equal(phone.kind, "download");
    assert.equal(phone.onPhone, true);
    assert.equal(phone.offer.primary, null);
  });

  it("opens the check-in station and the schedule in windows of their own there, the pages elsewhere", () => {
    const all = () => true;
    // The desktop app does not offer the station until its shell confines it.
    assert.deepEqual(frontDeskActions({ inDesktopApp: true, ownWindows: true, enabled: all }), [
      "checkIn",
      "reception",
      "scheduleWindow",
    ]);
    // The Electron app has no second window: the schedule is the page there.
    assert.deepEqual(frontDeskActions({ inDesktopApp: true, ownWindows: false, enabled: all }), [
      "checkIn",
      "reception",
      "schedule",
    ]);
    assert.deepEqual(frontDeskActions({ inDesktopApp: false, ownWindows: false, enabled: all }), [
      "checkIn",
      "reception",
      "station",
      "schedule",
    ]);
  });

  it("the station is the front desk's own page", () => {
    assert.equal(FRONT_DESK_PATHS.station, "/front-desk/kiosk");
    assert.ok(FRONT_DESK_PATHS.station.startsWith(`${FRONT_DESK_PATHS.reception}/`));
  });

  it("leaves out pages whose module is off", () => {
    const noDesk = (path) => path === FRONT_DESK_PATHS.schedule;
    assert.deepEqual(frontDeskActions({ inDesktopApp: true, ownWindows: true, enabled: noDesk }), [
      "scheduleWindow",
    ]);
    assert.deepEqual(
      frontDeskActions({ inDesktopApp: false, ownWindows: false, enabled: () => false }),
      [],
    );
    // The station goes with the front desk's module: off with it, on with it.
    const deskOnly = (path) => path.startsWith(FRONT_DESK_PATHS.reception);
    assert.deepEqual(
      frontDeskActions({ inDesktopApp: true, ownWindows: true, enabled: deskOnly }),
      ["reception"],
    );
    assert.deepEqual(
      frontDeskActions({ inDesktopApp: false, ownWindows: false, enabled: deskOnly }),
      ["reception", "station"],
    );
  });
});

describe("apps page click ids", () => {
  it("are fixed, lower-case ids in the get_apps family", () => {
    const ids = Object.values(APPS_PAGE_CTA);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^get_apps\.[a-z_]+$/);
    assert.match(APPS_PAGE_AREA, /^[a-z_]+$/);
  });
});
