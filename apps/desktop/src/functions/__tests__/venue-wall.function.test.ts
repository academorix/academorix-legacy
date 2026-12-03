// Academorix file contract:
// Purpose: the venue wall window's decisions (ACA-1236): its host per channel, its address and pin, the links it loads,
//          where it may rest, the display it takes, the closing chord and every renderer lock with no preload.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/venue-wall.function.ts; README "The venue wall"; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import { WALL_PARTITION } from "../../constants/venue-wall.constant.ts";
import {
  isWallExitKey,
  wallDisplay,
  wallNavigation,
  wallOrigin,
  wallPinOfAppUrl,
  wallPinOfPath,
  wallSettled,
  wallUrl,
  wallWindowOptions,
} from "../venue-wall.function.ts";

const ORIGIN = "https://console.academorix.com";

test("the wall shows the channel's console host, or the build's own apex", () => {
  assert.equal(wallOrigin({ env: "production", consoleApex: null }), ORIGIN);
  assert.equal(
    wallOrigin({ env: "staging", consoleApex: null }),
    "https://staging.console.academorix.com",
  );
  assert.equal(
    wallOrigin({ env: "development", consoleApex: null }),
    "https://staging.console.academorix.com",
  );
  assert.equal(
    wallOrigin({ env: "staging", consoleApex: "console.academorix.online" }),
    "https://console.academorix.online",
  );
});

test("the wall's address pins a venue id only", () => {
  assert.equal(wallUrl(ORIGIN, null), `${ORIGIN}/venue/wall`);
  assert.equal(wallUrl(ORIGIN, "ven_12"), `${ORIGIN}/venue/wall?venue=ven_12`);
  assert.equal(wallUrl(ORIGIN, "a b"), `${ORIGIN}/venue/wall`);
  assert.equal(wallUrl(ORIGIN, "x".repeat(65)), `${ORIGIN}/venue/wall`);
});

test("a link asks for the wall only at its own path; a bad pin is dropped, never passed on", () => {
  assert.deepEqual(wallPinOfPath("/venue/wall"), { venue: null });
  assert.deepEqual(wallPinOfPath("/venue/wall/"), { venue: null });
  assert.deepEqual(wallPinOfPath("/venue/wall?venue=ven_1"), { venue: "ven_1" });
  assert.deepEqual(wallPinOfPath("/venue/wall?venue=%3Cscript%3E"), { venue: null });
  for (const path of [
    "/venue",
    "/venue/walls",
    "/venue/bench",
    "venue/wall",
    "//evil.example/venue/wall",
    "",
  ])
    assert.equal(wallPinOfPath(path), null, path);
});

test("the console window's own /venue/wall opens the wall; other origins do not", () => {
  assert.deepEqual(wallPinOfAppUrl("app://console/venue/wall?venue=v1"), { venue: "v1" });
  assert.equal(wallPinOfAppUrl("app://console/venue"), null);
  assert.equal(wallPinOfAppUrl("https://console.academorix.com/venue/wall"), null);
  assert.equal(wallPinOfAppUrl("not a url"), null);
});

test("the wall loads the console's web host only; nothing else, and never the system browser", () => {
  assert.equal(wallNavigation(`${ORIGIN}/venue/wall`, ORIGIN), "load");
  assert.equal(wallNavigation(`${ORIGIN}/sign-in?next=%2Fvenue%2Fwall`, ORIGIN), "load");
  for (const url of [
    "http://console.academorix.com/venue/wall",
    "https://evil.example/venue/wall",
    "https://lions.academorix.com/venue/wall",
    "app://console/",
    "file:///etc/passwd",
    "mailto:a@example.com",
    "javascript:alert(1)",
    "nonsense",
  ])
    assert.equal(wallNavigation(url, ORIGIN), "drop", url);
});

test("the wall rests on its page and the sign-in only; anything else goes home", () => {
  for (const path of [
    "/venue/wall",
    "/venue/wall?venue=v1",
    "/sign-in",
    "/sign-in?next=%2Fvenue%2Fwall",
    "/forgot-password",
    "/reset-password",
    "/signed-out",
    "/auth/return",
    "/sso/complete",
  ])
    assert.equal(wallSettled(`${ORIGIN}${path}`, ORIGIN), true, path);
  for (const path of ["/", "/venue", "/academy/people", "/settings", "/sign-inside", "/ssovereign"])
    assert.equal(wallSettled(`${ORIGIN}${path}`, ORIGIN), false, path);
  assert.equal(wallSettled("https://evil.example/venue/wall", ORIGIN), false);
});

test("the wall takes the screen beside the desk, else the main one", () => {
  const main = { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 } };
  const big = { id: 2, bounds: { x: 1440, y: 0, width: 3840, height: 2160 } };
  assert.deepEqual(wallDisplay([main, big], 1), big.bounds);
  assert.deepEqual(wallDisplay([big, main], 1), big.bounds);
  assert.deepEqual(wallDisplay([main], 1), main.bounds);
  assert.equal(wallDisplay([], 1), null);
});

test("only ⌘⇧W (Mac) or Ctrl+Shift+W closes the wall; Escape does nothing", () => {
  const key = (k: Partial<Parameters<typeof isWallExitKey>[0]>) => ({
    type: "keyDown",
    key: "W",
    shift: true,
    control: false,
    meta: false,
    alt: false,
    ...k,
  });
  assert.equal(isWallExitKey(key({ meta: true }), "darwin"), true);
  assert.equal(isWallExitKey(key({ control: true }), "win32"), true);
  assert.equal(isWallExitKey(key({ control: true }), "linux"), true);
  assert.equal(isWallExitKey(key({ control: true }), "darwin"), false);
  assert.equal(isWallExitKey(key({ meta: true }), "win32"), false);
  assert.equal(isWallExitKey(key({ meta: true, shift: false }), "darwin"), false);
  assert.equal(isWallExitKey(key({ meta: true, alt: true }), "darwin"), false);
  assert.equal(isWallExitKey(key({ meta: true, type: "keyUp" }), "darwin"), false);
  assert.equal(isWallExitKey(key({ key: "Escape", shift: false }), "darwin"), false);
});

test("the wall window keeps every renderer lock, has no preload and its own session", () => {
  const o = wallWindowOptions({
    title: "Academorix",
    backgroundColor: "#0b0d0c",
    bounds: { x: 1440, y: 0, width: 3840, height: 2160 },
  });
  const w = o.webPreferences;
  assert.ok(w);
  assert.equal(w.preload, undefined);
  assert.equal(w.partition, WALL_PARTITION);
  assert.equal(w.contextIsolation, true);
  assert.equal(w.sandbox, true);
  assert.equal(w.nodeIntegration, false);
  assert.equal(w.nodeIntegrationInWorker, false);
  assert.equal(w.nodeIntegrationInSubFrames, false);
  assert.equal(w.webSecurity, true);
  assert.equal(w.allowRunningInsecureContent, false);
  assert.equal(w.webviewTag, false);
  assert.equal(w.experimentalFeatures, false);
  assert.equal(w.navigateOnDragDrop, false);
  assert.equal(w.safeDialogs, true);
  assert.equal(w.devTools, false);
  assert.equal(w.backgroundThrottling, false);
  assert.equal(o.kiosk, true);
  assert.equal(o.fullscreen, true);
  assert.equal(o.show, false);
  assert.equal(o.x, 1440);
  assert.equal(o.width, 3840);
});
