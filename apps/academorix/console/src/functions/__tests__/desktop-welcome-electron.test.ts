// Academorix file contract:
// Purpose: the first-run welcome in the Electron app: main's marker decides it (checking until main answers), finishing
//          tells main, "Show welcome again" brings it back, a link that arrives while it shows wins, and each end is told once.
// Boundary: a fake Electron preload and a stand-in window (location, storage, timers), set before the module loads; this file
//           runs in its own process, so the module's state is fresh.
// Runtime: node --test (scripts/run-node-tests.mjs; `__DESKTOP__` reads as on).
// Governing contract: lib/desktop-welcome.ts; apps/desktop functions/shell-state.function.ts; ACA-2835.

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

const session = memoryStorage();
Reflect.set(globalThis, "window", {
  location: { pathname: "/", search: "" },
  sessionStorage: session,
  localStorage: memoryStorage(),
  setTimeout,
  clearTimeout,
});
const calls: string[] = [];
const listeners = new Map<string, (payload: unknown) => void>();
Reflect.set(globalThis, "academorixDesktop", {
  invoke: async (key: string) => {
    calls.push(key);
    return key === "welcome.status" ? { pending: true } : null;
  },
  on: (event: string, listener: (payload: unknown) => void) => {
    listeners.set(event, listener);
    return () => listeners.delete(event);
  },
});

const tick = () => new Promise((r) => setTimeout(r, 0));

test("checking until main answers, then due; finishing tells main once and says how it ended", async () => {
  const w = await import("../desktop-welcome.function");
  const ends: string[] = [];
  const off = w.onWelcomeEnd((how) => ends.push(how));
  assert.equal(w.welcomeState(), "checking");
  assert.equal(w.welcomePending(), true, "the consent card and the app wait while main says");
  await tick();
  assert.equal(w.welcomeState(), "due");
  w.finishWelcome("skipped");
  w.finishWelcome("skipped");
  await tick();
  assert.equal(w.welcomeState(), "none");
  assert.deepEqual(ends, ["skipped"]);
  assert.deepEqual(
    calls.filter((k) => k === "welcome.finish"),
    ["welcome.finish"],
  );
  assert.equal(session.getItem("academorix.desktop.welcomed"), "1");
  assert.deepEqual(calls.slice(0, 1), ["welcome.status"]);
  off();
});

test("Show welcome again brings it back; a link that arrives while it shows wins", async () => {
  const w = await import("../desktop-welcome.function");
  const ends: string[] = [];
  const off = w.onWelcomeEnd((how) => ends.push(how));
  listeners.get("desktop:welcome")?.(true);
  assert.equal(w.welcomeState(), "due");
  assert.equal(session.getItem("academorix.desktop.welcomed"), null);
  listeners.get("desktop:navigate")?.({ nonsense: 1 });
  assert.equal(w.welcomeState(), "due", "only a real link counts");
  listeners.get("desktop:navigate")?.({ path: "/invite/accept" });
  assert.equal(w.welcomeState(), "none");
  assert.deepEqual(ends, ["link"]);
  off();
});
