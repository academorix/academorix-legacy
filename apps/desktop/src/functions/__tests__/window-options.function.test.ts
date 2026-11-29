// Academorix file contract:
// Purpose: each webPreferences lock of the main window, and DevTools only in a local build.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/window-options.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import { mainWindowOptions } from "../window-options.function.ts";

const base = { preload: "/app/dist/preload.cjs", backgroundColor: "#000000", title: "Academorix" };

test("every renderer lock is set", () => {
  const w = mainWindowOptions({ ...base, devTools: false }).webPreferences;
  assert.ok(w);
  assert.equal(w.contextIsolation, true);
  assert.equal(w.sandbox, true);
  assert.equal(w.nodeIntegration, false);
  assert.equal(w.nodeIntegrationInWorker, false);
  assert.equal(w.nodeIntegrationInSubFrames, false);
  assert.equal(w.webSecurity, true);
  assert.equal(w.allowRunningInsecureContent, false);
  assert.equal(w.webviewTag, false);
  assert.equal(w.experimentalFeatures, false);
  assert.equal(w.spellcheck, false);
  assert.equal(w.navigateOnDragDrop, false);
  assert.equal(w.safeDialogs, true);
  assert.equal(w.preload, base.preload);
  // The first-run opening's sound needs no click; nothing but app://console ever loads in the window.
  assert.equal(w.autoplayPolicy, "no-user-gesture-required");
});

test("DevTools only when asked (a local build); the window waits for its first paint", () => {
  assert.equal(mainWindowOptions({ ...base, devTools: false }).webPreferences?.devTools, false);
  assert.equal(mainWindowOptions({ ...base, devTools: true }).webPreferences?.devTools, true);
  const o = mainWindowOptions({ ...base, devTools: false });
  assert.equal(o.show, false);
  assert.equal(o.backgroundColor, "#000000");
  assert.ok((o.minWidth ?? 0) >= 960);
});
