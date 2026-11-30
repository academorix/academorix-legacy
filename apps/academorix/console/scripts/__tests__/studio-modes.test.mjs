#!/usr/bin/env node
/**
 * Tests for studio-modes.ts (pure, no React, no DOM except minimal localStorage stub).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STUDIO_MODES,
  parseStudioMode,
  studioModeKey,
  readStudioMode,
  writeStudioMode,
  modeLayout,
} from "../../src/components/studio/studio-modes.ts";

test("parseStudioMode accepts valid modes", () => {
  assert.equal(parseStudioMode("normal"), "normal");
  assert.equal(parseStudioMode("focus"), "focus");
  assert.equal(parseStudioMode("presentation"), "presentation");
});

test("parseStudioMode returns normal for invalid values", () => {
  assert.equal(parseStudioMode(undefined), "normal");
  assert.equal(parseStudioMode("x"), "normal");
  assert.equal(parseStudioMode(3), "normal");
  assert.equal(parseStudioMode(null), "normal");
  assert.equal(parseStudioMode(""), "normal");
});

test("modeLayout returns the correct booleans for each mode", () => {
  const normal = modeLayout("normal");
  assert.deepEqual(normal, {
    collapseSidebar: false,
    header: true,
    toolbar: true,
    panel: true,
    statusBar: true,
    fullscreen: false,
  });

  const focus = modeLayout("focus");
  assert.deepEqual(focus, {
    collapseSidebar: true,
    header: true,
    toolbar: true,
    panel: false,
    statusBar: false,
    fullscreen: false,
  });

  const presentation = modeLayout("presentation");
  assert.deepEqual(presentation, {
    collapseSidebar: true,
    header: false,
    toolbar: false,
    panel: false,
    statusBar: false,
    fullscreen: true,
  });
});

test("studioModeKey with and without a user id", () => {
  assert.equal(studioModeKey("usr_123"), "academorix.console.studio.mode:usr_123");
  assert.equal(studioModeKey(null), "academorix.console.studio.mode:anon");
});

test("readStudioMode and writeStudioMode round trip with localStorage stub", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };

  const userId = "usr_test";
  writeStudioMode(userId, "focus");
  assert.equal(readStudioMode(userId), "focus");

  writeStudioMode(userId, "presentation");
  assert.equal(readStudioMode(userId), "presentation");

  // Unknown stored value falls back to "normal"
  store.set(studioModeKey(userId), "invalid");
  assert.equal(readStudioMode(userId), "normal");

  delete globalThis.localStorage;
});

test("readStudioMode falls back to normal when localStorage throws", () => {
  globalThis.localStorage = {
    getItem: () => {
      throw new Error("Blocked");
    },
    setItem: () => {
      throw new Error("Blocked");
    },
  };

  assert.equal(readStudioMode("usr_xyz"), "normal");

  // writeStudioMode should not throw
  assert.doesNotThrow(() => writeStudioMode("usr_xyz", "focus"));

  delete globalThis.localStorage;
});

test("STUDIO_MODES constant contains the three modes", () => {
  assert.deepEqual(STUDIO_MODES, ["normal", "focus", "presentation"]);
});
