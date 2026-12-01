// Academorix file contract:
// Purpose: the first-run welcome in the Tauri app is unchanged: the shell's page flag decides it at once, finishing calls
//          `desktop_welcome_done`, "Show welcome again" and a link arrive as Tauri events, and each end is told once.
// Boundary: a fake Tauri global and a stand-in window, set before the module loads; this file runs in its own process.
// Runtime: node --test (scripts/run-node-tests.mjs; `__DESKTOP__` reads as on).
// Governing contract: lib/desktop-welcome.ts; src-tauri/src/welcome.rs; ACA-2835.

import assert from "node:assert/strict";
import { test } from "node:test";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

Reflect.set(globalThis, "window", {
  location: { pathname: "/", search: "" },
  sessionStorage: memoryStorage(),
  localStorage: memoryStorage(),
  setTimeout,
  clearTimeout,
});
const calls: string[] = [];
const listeners = new Map<string, (e: { payload: unknown }) => void>();
Reflect.set(globalThis, "__ACADEMORIX_WELCOME__", true);
Reflect.set(globalThis, "__TAURI__", {
  event: {
    listen: async (name: string, cb: (e: { payload: unknown }) => void) => {
      listeners.set(name, cb);
      return () => listeners.delete(name);
    },
  },
  core: {
    invoke: async (cmd: string) => {
      calls.push(cmd);
      return undefined;
    },
  },
});

const tick = () => new Promise((r) => setTimeout(r, 0));

test("the page flag decides it at once; finishing calls desktop_welcome_done and says it was finished", async () => {
  const w = await import("../desktop-welcome.function");
  const ends: string[] = [];
  const off = w.onWelcomeEnd((how) => ends.push(how));
  assert.equal(w.welcomeState(), "due", "no round trip in Tauri");
  w.finishWelcome();
  await tick();
  assert.equal(w.welcomeState(), "none");
  assert.deepEqual(ends, ["finished"]);
  assert.deepEqual(calls, ["desktop_welcome_done"]);
  off();
});

test("Show welcome again and a link arrive as Tauri events; a held link (desktop_ready) wins too", async () => {
  const w = await import("../desktop-welcome.function");
  await tick();
  const ends: string[] = [];
  const off = w.onWelcomeEnd((how) => ends.push(how));
  listeners.get("desktop:welcome")?.({ payload: true });
  assert.equal(w.welcomeState(), "due");
  listeners.get("desktop:navigate")?.({ payload: "/schedule/calendar" });
  assert.equal(w.welcomeState(), "none");
  listeners.get("desktop:welcome")?.({ payload: true });
  w.welcomeLinkArrived();
  assert.equal(w.welcomeState(), "none");
  assert.deepEqual(ends, ["link", "link"]);
  off();
});
