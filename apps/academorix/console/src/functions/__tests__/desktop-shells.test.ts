// Academorix file contract:
// Purpose: the desktop layer is shell-neutral: isDesktop() in both shells, isTauriShell() / isElectronShell() tell them
//          apart, and every call the console makes reaches the right shell with the right name and input (a fake Tauri
//          global and a fake Electron preload), while a browser calls nothing.
// Boundary: stand-in globals (`__TAURI__`, `academorixDesktop`), removed after each test; Electron and Tauri never load.
// Runtime: node --test (scripts/run-node-tests.mjs; `__DESKTOP__` reads as on).
// Governing contract: lib/desktop-env.ts, lib/desktop.ts, lib/electron-commands.ts; apps/desktop README "The desktop layer".

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import type { NativeCommand } from "@academorix/domain";

import {
  allowDesktopNotifications,
  desktopNotificationState,
  desktopOpensAtLogin,
  desktopShellPrefs,
  listenMenu,
  listenShell,
  openScheduleWindow,
  notifyDesktop,
  setDesktopAttention,
  setDesktopCommands,
  setDesktopMenuState,
  setDesktopMenuText,
  setDesktopOpensAtLogin,
  setDesktopShellPrefs,
} from "../desktop.function";
import { invokeShell, isDesktop, isTauriShell } from "../desktop-env.function";
import { isElectronShell } from "../electron-shell";

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__TAURI__");
  Reflect.deleteProperty(globalThis, "academorixDesktop");
});

type Call = [string, unknown];

/** A Tauri global whose commands answer from `answers`; records every call. */
function fakeTauri(answers: Readonly<Record<string, unknown>> = {}) {
  const calls: Call[] = [];
  const listeners = new Map<string, (e: { payload: string }) => void>();
  Reflect.set(globalThis, "__TAURI__", {
    event: {
      listen: async (name: string, cb: (e: { payload: string }) => void) => {
        listeners.set(name, cb);
        return () => listeners.delete(name);
      },
    },
    core: {
      invoke: async (cmd: string, args?: unknown) => {
        calls.push([cmd, args]);
        return answers[cmd];
      },
    },
  });
  return { calls, listeners };
}

/** An Electron preload whose keys answer from `answers`; records every call. */
function fakeElectron(answers: Readonly<Record<string, unknown>> = {}) {
  const calls: Call[] = [];
  const listeners = new Map<string, (payload: unknown) => void>();
  Reflect.set(globalThis, "academorixDesktop", {
    invoke: async (key: string, input?: unknown) => {
      calls.push([key, input]);
      return answers[key];
    },
    on: (event: string, listener: (payload: unknown) => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    },
  });
  return { calls, listeners };
}

test("a browser is neither shell and calls nothing", async () => {
  assert.equal(isDesktop(), false);
  assert.equal(isTauriShell(), false);
  assert.equal(isElectronShell(), false);
  assert.equal(await invokeShell("desktop_shell_prefs"), undefined);
  assert.deepEqual(await desktopShellPrefs(), { tray: true, badge: true, sounds: true });
});

test("Tauri: the desktop app, Tauri's shell, its commands by name as before", async () => {
  const t = fakeTauri({
    desktop_shell_prefs: { tray: false, badge: true, sounds: false },
    desktop_open_at_login: true,
    desktop_notification_state: "prompt",
  });
  assert.equal(isDesktop(), true);
  assert.equal(isTauriShell(), true);
  assert.equal(isElectronShell(), false);
  assert.deepEqual(await desktopShellPrefs(), { tray: false, badge: true, sounds: false });
  assert.equal(await desktopOpensAtLogin(), true);
  assert.equal(await desktopNotificationState(), "prompt");
  setDesktopAttention(3, "3 unread");
  notifyDesktop("New messages", "3 waiting");
  setDesktopMenuState({ signedIn: false, enabled: [], academies: [] });
  await new Promise((r) => setTimeout(r, 0));
  const names = t.calls.map(([cmd]) => cmd);
  for (const cmd of [
    "desktop_shell_prefs",
    "desktop_open_at_login",
    "desktop_notification_state",
    "desktop_set_attention",
    "desktop_notify",
    "desktop_set_menu_state",
  ])
    assert.ok(names.includes(cmd), cmd);
  assert.deepEqual(
    t.calls.find(([cmd]) => cmd === "desktop_set_attention"),
    ["desktop_set_attention", { count: 3, tooltip: "3 unread" }],
  );
});

test("Electron: the desktop app, Electron's shell; each command goes to its bridge key with only what it takes", async () => {
  const e = fakeElectron();
  assert.equal(isDesktop(), true);
  assert.equal(isTauriShell(), false);
  assert.equal(isElectronShell(), true);
  setDesktopAttention(3, "3 unread");
  notifyDesktop("New messages", "3 waiting");
  setDesktopMenuText({ palette: "Palette" });
  setDesktopMenuState({
    signedIn: true,
    enabled: ["today"],
    academies: [{ id: "ten_1", label: "Lions", current: true }],
  });
  assert.equal(await invokeShell("desktop_welcome_done"), undefined);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(e.calls, [
    ["badge.set", { count: 3 }],
    ["notify.show", { title: "New messages", body: "3 waiting" }],
    ["menu.set_text", { entries: [{ id: "palette", label: "Palette" }] }],
    [
      "menu.set_state",
      {
        signedIn: true,
        enabled: ["today"],
        academies: [{ id: "ten_1", label: "Lions", current: true }],
      },
    ],
    ["welcome.finish", undefined],
  ]);
});

test("Electron: a Tauri-only command (keychain sign-in, sockets, printing) is never sent", async () => {
  const e = fakeElectron();
  for (const cmd of [
    "auth_get_token",
    "live_connect",
    "print_html",
    "desktop_ready",
    "install_update",
  ])
    assert.equal(await invokeShell(cmd, { any: 1 }), undefined, cmd);
  assert.deepEqual(e.calls, []);
});

test("Electron: answers are read through checked helpers; an odd answer falls back like a browser", async () => {
  const e = fakeElectron({
    "shell.prefs": { tray: true, badge: false, sounds: false },
    "shell.set_prefs": { tray: false, badge: false, sounds: true },
    "shell.open_at_login": true,
    "shell.set_open_at_login": { enabled: false, failed: true },
    "notify.state": "granted",
  });
  assert.deepEqual(await desktopShellPrefs(), { tray: true, badge: false, sounds: false });
  assert.deepEqual(await setDesktopShellPrefs({ tray: false, badge: false, sounds: true }), {
    tray: false,
    badge: false,
    sounds: true,
  });
  assert.equal(await desktopOpensAtLogin(), true);
  assert.deepEqual(await setDesktopOpensAtLogin(true), { enabled: false, failed: true });
  assert.equal(await desktopNotificationState(), "granted");
  assert.deepEqual(
    e.calls.find(([key]) => key === "shell.set_prefs"),
    ["shell.set_prefs", { tray: false, badge: false, sounds: true }],
  );

  fakeElectron({
    "shell.prefs": "nonsense",
    "shell.set_open_at_login": 7,
    "notify.state": "maybe",
  });
  assert.deepEqual(await desktopShellPrefs(), { tray: true, badge: true, sounds: true });
  assert.deepEqual(await setDesktopOpensAtLogin(true), { enabled: false, failed: true });
  assert.equal(await desktopNotificationState(), "unavailable");
});

test("menu clicks: Tauri's desktop:menu event and Electron's reach the same actions", async () => {
  const seen: string[] = [];
  const ctx = () => ({ navigate: (to: string) => seen.push(to) });

  const t = fakeTauri();
  const offTauri = listenMenu(ctx);
  await new Promise((r) => setTimeout(r, 0));
  t.listeners.get("desktop:menu")?.({ payload: "today" });
  offTauri();
  Reflect.deleteProperty(globalThis, "__TAURI__");

  const e = fakeElectron();
  const offElectron = listenMenu(ctx);
  e.listeners.get("desktop:menu")?.("reception");
  e.listeners.get("desktop:menu")?.({ not: "an id" });
  offElectron();
  assert.ok(!e.listeners.has("desktop:menu"), "stop listening stops");
  assert.deepEqual(seen, ["/schedule/calendar", "/front-desk"]);
});

test("Electron commands (ACA-2856): the list goes to menu.set_commands; a menu:command id runs like a menu click", async () => {
  const seen: string[] = [];
  const e = fakeElectron();
  const items: NativeCommand[] = [
    {
      id: "new-athlete",
      label: "Register an athlete",
      placement: ["file.new"],
      shortcut: "create",
    },
  ];
  setDesktopCommands(items);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(e.calls, [["menu.set_commands", { items }]]);
  const off = listenMenu(() => ({ navigate: (to: string) => seen.push(to) }));
  e.listeners.get("menu:command")?.("new-athlete");
  e.listeners.get("menu:command")?.("reception");
  // Only a string id is read; anything else is dropped.
  e.listeners.get("menu:command")?.({ id: "today", url: "https://evil.example" });
  // An id the console has no command for does nothing.
  e.listeners.get("menu:command")?.("rm -rf");
  off();
  assert.ok(!e.listeners.has("menu:command"), "stop listening stops");
  assert.deepEqual(seen, ["/people/athletes/new", "/front-desk"]);
});

test("Tauri and a browser never get menu.set_commands (the Tauri shell keeps its own items)", async () => {
  const t = fakeTauri();
  setDesktopCommands([]);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(t.calls, []);
  Reflect.deleteProperty(globalThis, "__TAURI__");
  setDesktopCommands([]);
});

test("Electron notifications: not asked until the press; the press sends the first notification's words", async () => {
  const e = fakeElectron({ "notify.state": "prompt", "notify.allow": "granted" });
  assert.equal(await desktopNotificationState(), "prompt");
  assert.equal(
    await allowDesktopNotifications({ title: "Notifications are on.", body: "A short alert." }),
    "granted",
  );
  assert.deepEqual(e.calls, [
    ["notify.state", undefined],
    ["notify.allow", { title: "Notifications are on.", body: "A short alert." }],
  ]);

  fakeElectron({ "notify.allow": "maybe" });
  assert.equal(await allowDesktopNotifications({ title: "x", body: "" }), "unavailable");

  // Tauri asks the OS itself and takes no words.
  Reflect.deleteProperty(globalThis, "academorixDesktop");
  const t = fakeTauri({ desktop_allow_notifications: "denied" });
  assert.equal(await allowDesktopNotifications({ title: "x", body: "" }), "denied");
  assert.deepEqual(t.calls, [["desktop_allow_notifications", undefined]]);
});

test("Electron links: the page says it listens, gets what main held, then each link; odd paths are dropped", async () => {
  const e = fakeElectron({
    "shell.ready": { navigate: ["/invite/accept?code=1", "//evil.example", 7] },
  });
  const seen: string[] = [];
  const off = listenShell({ onNavigate: (path) => seen.push(path), onUpdate: () => undefined });
  await new Promise((r) => setTimeout(r, 0));
  e.listeners.get("desktop:navigate")?.({ path: "/schedule/calendar" });
  e.listeners.get("desktop:navigate")?.({ path: "https://elsewhere.example" });
  off();
  assert.ok(!e.listeners.has("desktop:navigate"), "stop listening stops");
  assert.deepEqual(e.calls, [["shell.ready", undefined]]);
  assert.deepEqual(seen, ["/invite/accept?code=1", "/schedule/calendar"]);
});

test("the schedule: its own window in Tauri, this window in Electron (no second window there)", async () => {
  const t = fakeTauri();
  const nav: string[] = [];
  await openScheduleWindow((path) => nav.push(path));
  assert.deepEqual(t.calls, [["open_schedule_window", undefined]]);
  assert.equal(nav.length, 0, "Tauri opens its own window");
  Reflect.deleteProperty(globalThis, "__TAURI__");

  const e = fakeElectron();
  await openScheduleWindow((path) => nav.push(path));
  assert.deepEqual(nav, ["/schedule/calendar"]);
  assert.deepEqual(e.calls, []);
});
