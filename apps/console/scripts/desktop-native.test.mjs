#!/usr/bin/env node
/*
 * Backlog 3D.6: the page's side of the desktop app's native shell (menu, tray, dock badge,
 * notifications). Pins the menu contract with src-tauri/src/native.rs, the page → Rust calls,
 * the "new since last reading" rule and the per-device notification choices.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";

import {
  APPROVALS_PATH,
  MENU_IDS,
  NEW_ATHLETE_PATH,
  isDesktop,
  justHandledByMenu,
  listenMenu,
  menuAction,
  notifyDesktop,
  setAttention,
  setMenuText,
} from "../src/lib/desktop.ts";
import {
  DEFAULT_NOTIFY_PREFS,
  NOTIFY_PREFS_KEY,
  arrivedCount,
  createSignalTracker,
  getNotifyPrefs,
  sanitizeNotifyPrefs,
  setNotifyPref,
} from "../src/lib/desktop-signals.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

afterEach(() => {
  delete globalThis.__TAURI__;
  delete globalThis.localStorage;
});

function fakeTauri() {
  const calls = [];
  const handlers = new Map();
  globalThis.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        calls.push({ cmd, args });
        return Promise.resolve(null);
      },
    },
    event: {
      listen: (name, cb) => {
        handlers.set(name, cb);
        return Promise.resolve(() => handlers.delete(name));
      },
    },
  };
  return { calls, handlers };
}

test("a browser has no native shell and every call is a no-op", () => {
  assert.equal(isDesktop(), false);
  assert.doesNotThrow(() => {
    setMenuText([{ id: "palette", label: "x" }]);
    setAttention({ count: 3, tooltip: "t", approvalsLabel: "a" });
    notifyDesktop("title", "body");
    listenMenu(() => {})();
  });
});

test("menu ids map to console actions; unknown ids are ignored", () => {
  assert.deepEqual(menuAction("palette"), { kind: "palette" });
  assert.deepEqual(menuAction("search"), { kind: "palette" });
  assert.deepEqual(menuAction("preferences"), { kind: "preferences" });
  assert.deepEqual(menuAction("shortcuts"), { kind: "shortcuts" });
  assert.deepEqual(menuAction("help"), { kind: "help" });
  assert.deepEqual(menuAction("new-athlete"), { kind: "navigate", to: NEW_ATHLETE_PATH });
  assert.deepEqual(menuAction("tray-approvals"), { kind: "navigate", to: APPROVALS_PATH });
  assert.equal(NEW_ATHLETE_PATH, "/people/athletes/new");
  assert.equal(APPROVALS_PATH, "/front-desk/approvals");
  for (const bad of ["quit", "", null, 3, {}, "../x"]) assert.equal(menuAction(bad), null);
});

test("every id the page labels or handles exists in native.rs", () => {
  const rust = read("../src-tauri/src/native.rs");
  for (const id of Object.values(MENU_IDS))
    assert.ok(rust.includes(`"${id}"`) || rust.includes(`= "${id}"`), `native.rs has no "${id}"`);
  for (const cmd of ["desktop_menu_text", "desktop_set_attention", "desktop_notify"]) {
    assert.match(rust, new RegExp(`pub fn ${cmd}\\b`));
    assert.match(read("../src-tauri/src/lib.rs"), new RegExp(`native::${cmd}\\b`));
  }
  assert.match(rust, /desktop:menu/);
});

test("the page grants the webview only events, the realtime socket and the sign-in commands (Rust owns the native pieces)", () => {
  const caps = JSON.parse(read("../src-tauri/capabilities/default.json"));
  assert.deepEqual(caps.permissions, [
    "core:event:allow-listen",
    "core:event:allow-unlisten",
    "websocket:default",
    "allow-auth-get-token",
    "allow-auth-set-token",
    "allow-auth-clear-token",
    "allow-auth-open-browser",
  ]);
  assert.match(read("../src-tauri/Cargo.toml"), /tauri-plugin-notification/);
  assert.match(read("../src-tauri/Cargo.toml"), /"tray-icon"/);
});

test("menu clicks reach the handler and mark the moment (so ⌘K never toggles twice)", async () => {
  const { handlers } = fakeTauri();
  const seen = [];
  const off = listenMenu((a) => seen.push(a));
  await Promise.resolve();
  const cb = handlers.get("desktop:menu");
  assert.ok(cb);
  cb({ payload: "bogus" });
  assert.deepEqual(seen, []);
  assert.equal(justHandledByMenu(), false);
  cb({ payload: "palette" });
  assert.deepEqual(seen, [{ kind: "palette" }]);
  assert.equal(justHandledByMenu(), true);
  off();
  await Promise.resolve();
  assert.equal(handlers.has("desktop:menu"), false);
});

test("badge, menu text and notifications go to the Rust commands", () => {
  const { calls } = fakeTauri();
  assert.equal(isDesktop(), true);
  setAttention({ count: 4.9, tooltip: "T", approvalsLabel: "A" });
  setAttention({ count: -2, tooltip: "T", approvalsLabel: "A" });
  setAttention({ count: Number.NaN, tooltip: "T", approvalsLabel: "A" });
  setMenuText([{ id: "new-athlete", label: "New", enabled: false }]);
  notifyDesktop("Approvals", "Waiting for your decision: 2");
  assert.deepEqual(
    calls.map((c) => c.cmd),
    [
      "desktop_set_attention",
      "desktop_set_attention",
      "desktop_set_attention",
      "desktop_menu_text",
      "desktop_notify",
    ],
  );
  assert.deepEqual(calls.map((c) => c.args.count).slice(0, 3), [4, 0, 0]);
  assert.deepEqual(calls[0].args, { count: 4, tooltip: "T", approvalsLabel: "A" });
  assert.deepEqual(calls[3].args, {
    entries: [{ id: "new-athlete", label: "New", enabled: false }],
  });
  assert.deepEqual(calls[4].args, { title: "Approvals", body: "Waiting for your decision: 2" });
});

test("a failing native call never breaks the page", async () => {
  globalThis.__TAURI__ = { core: { invoke: () => Promise.reject(new Error("no tray")) } };
  assert.doesNotThrow(() => notifyDesktop("x"));
  await new Promise((r) => setTimeout(r, 0));
});

test("the tracker seeds on the first reading and only reports arrivals", () => {
  const t = createSignalTracker();
  assert.equal(t.newSince("approvals", 5), 0, "opening the app is not an arrival");
  assert.equal(t.newSince("approvals", 7), 2);
  assert.equal(t.newSince("approvals", 7), 0);
  assert.equal(t.newSince("approvals", 3), 0, "decided ones lower the count silently");
  assert.equal(t.newSince("approvals", 4), 1);
  assert.equal(t.newSince("messages", 9), 0, "kinds are independent");
  assert.equal(t.newSince("messages", Number.NaN), 0);
  t.reset();
  assert.equal(t.newSince("approvals", 10), 0, "another person or academy seeds again");
});

test("arrivals count who is here plus who already left", () => {
  assert.equal(arrivedCount({ here: 3, pickedUp: 2 }), 5);
});

test("notification choices: known kinds only, on by default, kept per device", () => {
  assert.deepEqual(sanitizeNotifyPrefs(null), DEFAULT_NOTIFY_PREFS);
  assert.deepEqual(sanitizeNotifyPrefs({ approvals: false, checkins: "no", other: false }), {
    approvals: false,
    checkins: true,
    messages: true,
  });

  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    },
  });
  assert.deepEqual(getNotifyPrefs(), DEFAULT_NOTIFY_PREFS);
  setNotifyPref("messages", false);
  assert.equal(getNotifyPrefs().messages, false);
  assert.equal(getNotifyPrefs().approvals, true);
  assert.deepEqual(JSON.parse(store.get(NOTIFY_PREFS_KEY)), {
    approvals: true,
    checkins: true,
    messages: false,
  });
  store.set(NOTIFY_PREFS_KEY, "{not json");
  assert.deepEqual(getNotifyPrefs(), DEFAULT_NOTIFY_PREFS);
});

test("notification copy carries counts only — no name placeholders", () => {
  const en = JSON.parse(read("../../../packages/figentra/i18n/locales/en.json"));
  for (const [key, value] of Object.entries(en)) {
    if (!key.startsWith("console.desktop.notify.") && !key.startsWith("console.desktop.tray."))
      continue;
    const params = [...String(value).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    assert.ok(
      params.every((p) => p === "n"),
      `${key} takes ${params}`,
    );
  }
});

test("the shell mounts the signals only in the desktop app", () => {
  const shell = read("../src/components/dashboard/shell.tsx");
  assert.match(shell, /isDesktop\(\) \? <DesktopSignals \/> : null/);
});
