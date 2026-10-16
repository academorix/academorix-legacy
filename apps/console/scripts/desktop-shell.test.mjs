#!/usr/bin/env node
/*
 * Backlog 3D.3: the page's side of the desktop shell — it only follows in-app paths, collects
 * links that arrived before it was listening, and is a no-op in a browser.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  installDesktopShell,
  installUpdate,
  isDesktopShell,
  isInAppPath,
} from "../src/lib/desktop-shell.ts";

afterEach(() => {
  delete globalThis.__TAURI__;
});

test("isInAppPath accepts console routes and nothing else", () => {
  for (const ok of ["/", "/people/athletes/ath_1", "/teams?workspace=elite"])
    assert.equal(isInAppPath(ok), true, ok);
  for (const bad of [
    "teams",
    "//evil.example/x",
    "https://evil.example/",
    "/a\\b",
    "/a\nb",
    "",
    null,
    42,
    `/${"x".repeat(3000)}`,
  ])
    assert.equal(isInAppPath(bad), false, String(bad));
});

test("a browser has no shell", async () => {
  assert.equal(isDesktopShell(), false);
  await installDesktopShell({ navigate: () => assert.fail(), updateReady: () => assert.fail() });
  await assert.rejects(installUpdate(), /no_update/);
});

test("events and the cold-start backlog reach the handlers; foreign paths are dropped", async () => {
  const listeners = new Map();
  globalThis.__TAURI__ = {
    core: {
      invoke: async (cmd) => {
        assert.equal(cmd, "desktop_ready");
        return { navigate: ["/athletes/1", "//evil.example"], update: "1.2.0" };
      },
    },
    event: {
      listen: async (name, fn) => {
        listeners.set(name, fn);
        return () => listeners.delete(name);
      },
    },
  };
  const opened = [];
  const updates = [];
  await installDesktopShell({
    navigate: (p) => opened.push(p),
    updateReady: (v) => updates.push(v),
  });
  assert.deepEqual(opened, ["/athletes/1"]);
  assert.deepEqual(updates, ["1.2.0"]);

  listeners.get("desktop:navigate")({ payload: "/teams" });
  listeners.get("desktop:navigate")({ payload: "https://evil.example/" });
  listeners.get("desktop:update-ready")({ payload: "1.3.0" });
  listeners.get("desktop:update-ready")({ payload: { not: "a string" } });
  assert.deepEqual(opened, ["/athletes/1", "/teams"]);
  assert.deepEqual(updates, ["1.2.0", "1.3.0"]);
});

test("installUpdate invokes the shell command", async () => {
  const calls = [];
  globalThis.__TAURI__ = { core: { invoke: async (cmd) => void calls.push(cmd) } };
  await installUpdate();
  assert.deepEqual(calls, ["install_update"]);
});
