// Academorix file contract:
// Purpose: the launcher: shortcut per platform, held once, released when off or signed out; the menu rows act; after
//          the window closed, the palette or route waits for the new window's console.
// Boundary: tests over fake ports (no globalShortcut, no Tray).
// Runtime: node --test.
// Governing contract: functions/launcher.function.ts; ACA-1201, ACA-703 ruling.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createLauncher,
  HOLD_MS,
  launcherAccelerator,
  type LauncherPorts,
} from "../launcher.function.ts";
import { LAUNCHER_OFF } from "../today-model.function.ts";
import type { TodayModel } from "../../types/today.type.ts";

const on: TodayModel = {
  enabled: true,
  tooltip: "Academorix today",
  openLauncher: "Open the launcher",
  openApp: "Show Academorix",
  sections: [],
};

function ports(platform = "darwin", free = true) {
  const log: string[] = [];
  const clock = { now: 1_000 };
  let press: (() => void) | null = null;
  const p: LauncherPorts = {
    platform,
    registerShortcut: (accelerator, onPress) => {
      log.push(`register:${accelerator}`);
      if (free) press = onPress;
      return free;
    },
    unregisterShortcut: (accelerator) => log.push(`unregister:${accelerator}`),
    showTray: (entries, tooltip, accelerator) =>
      log.push(`tray:${entries.length}:${tooltip}:${accelerator}`),
    hideTray: () => log.push("hide"),
    reveal: () => log.push("reveal"),
    send: (event, payload) => log.push(`send:${event}:${JSON.stringify(payload)}`),
    now: () => clock.now,
    warn: (m) => log.push(`warn:${m}`),
  };
  return { p, log, clock, press: () => press?.() };
}

test("⌥ Space on a Mac (the board), Ctrl+Alt+Space elsewhere", () => {
  assert.equal(launcherAccelerator("darwin"), "Alt+Space");
  assert.equal(launcherAccelerator("win32"), "Control+Alt+Space");
  assert.equal(launcherAccelerator("linux"), "Control+Alt+Space");
});

test("on: the shortcut is held once and the menu bar shows; the shortcut opens the palette from the background", () => {
  const w = ports();
  const l = createLauncher(w.p);
  assert.deepEqual(l.setToday(on), { shortcut: true });
  assert.deepEqual(l.setToday(on), { shortcut: true });
  assert.deepEqual(w.log, [
    "register:Alt+Space",
    "tray:2:Academorix today:Alt+Space",
    "tray:2:Academorix today:Alt+Space",
  ]);
  w.log.length = 0;
  w.press();
  assert.deepEqual(w.log, ["reveal", "send:desktop:palette:null"]);
});

test("off or signed out: the shortcut is released and the icon goes", () => {
  const w = ports("win32");
  const l = createLauncher(w.p);
  l.setToday(on);
  w.log.length = 0;
  assert.deepEqual(l.setToday(LAUNCHER_OFF), { shortcut: false });
  assert.deepEqual(w.log, ["unregister:Control+Alt+Space", "hide"]);
  l.setToday(on);
  w.log.length = 0;
  l.clear();
  assert.deepEqual(w.log, ["unregister:Control+Alt+Space", "hide"]);
  w.log.length = 0;
  l.clear();
  assert.deepEqual(w.log, ["hide"]);
});

test("keys taken by another app: a warning, and the menu bar still opens the launcher", () => {
  const w = ports("linux", false);
  const l = createLauncher(w.p);
  assert.deepEqual(l.setToday(on), { shortcut: false });
  assert.ok(w.log.includes("warn:launcher: Control+Alt+Space is taken by another app"));
  w.log.length = 0;
  l.run({ kind: "palette" });
  assert.deepEqual(w.log, ["reveal", "send:desktop:palette:null"]);
});

test("a menu row brings the window forward on its route; show only reveals", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  w.log.length = 0;
  l.run({ kind: "navigate", path: "/schedule" });
  l.run({ kind: "show" });
  assert.deepEqual(w.log, ["reveal", 'send:desktop:navigate:{"path":"/schedule"}', "reveal"]);
});

test("window closed on a Mac: the shortcut opens a new window and the palette once its console listens", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  l.detach();
  w.log.length = 0;
  w.press();
  // The new window is still loading: nothing is sent to it yet.
  assert.deepEqual(w.log, ["reveal"]);
  w.log.length = 0;
  // Its console subscribed, then sent its first model: the palette opens, once.
  assert.deepEqual(l.setToday(on), { shortcut: true });
  assert.deepEqual(w.log, ["tray:2:Academorix today:Alt+Space", "send:desktop:palette:null"]);
  w.log.length = 0;
  l.setToday(on);
  assert.deepEqual(w.log, ["tray:2:Academorix today:Alt+Space"]);
});

test("window closed: a menu bar session row opens the session in the new window, not home", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  l.detach();
  w.log.length = 0;
  l.run({ kind: "navigate", path: "/schedule/evt_1" });
  l.run({ kind: "navigate", path: "/schedule/evt_2" });
  assert.deepEqual(w.log, ["reveal", "reveal"]);
  w.log.length = 0;
  l.setToday(on);
  // The latest row wins.
  assert.deepEqual(w.log, [
    "tray:2:Academorix today:Alt+Space",
    'send:desktop:navigate:{"path":"/schedule/evt_2"}',
  ]);
});

test("a waiting event survives the off model a loading flag sends first, and expires after HOLD_MS", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  l.detach();
  l.run({ kind: "palette" });
  l.setToday(LAUNCHER_OFF);
  w.log.length = 0;
  l.setToday(on);
  assert.ok(w.log.includes("send:desktop:palette:null"));

  l.detach();
  l.run({ kind: "palette" });
  w.clock.now += HOLD_MS + 1;
  w.log.length = 0;
  l.setToday(on);
  assert.ok(!w.log.some((line) => line.startsWith("send:")), "a stale palette never opens");
});

test("sign-out drops a waiting event", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  l.detach();
  l.run({ kind: "navigate", path: "/schedule/evt_1" });
  l.clear();
  w.log.length = 0;
  l.setToday(on);
  assert.ok(!w.log.some((line) => line.startsWith("send:")));
});

test("menu bar commands (ACA-2856): drawn after Show, redrawn when the list changes, gone when off or signed out", () => {
  const w = ports();
  const l = createLauncher(w.p);
  // A list that arrives while the menu bar is off draws nothing.
  l.setCommands([{ id: "today", label: "Today's schedule" }]);
  assert.deepEqual(w.log, []);
  l.setToday(on);
  assert.deepEqual(w.log, ["register:Alt+Space", "tray:3:Academorix today:Alt+Space"]);
  w.log.length = 0;
  l.setCommands([]);
  assert.deepEqual(w.log, ["tray:2:Academorix today:Alt+Space"]);
  l.setToday(LAUNCHER_OFF);
  w.log.length = 0;
  l.setCommands([{ id: "today", label: "Today's schedule" }]);
  assert.deepEqual(w.log, [], "off: nothing is drawn");
  l.setToday(on);
  l.clear();
  w.log.length = 0;
  l.setToday(on);
  assert.deepEqual(w.log, ["register:Alt+Space", "tray:2:Academorix today:Alt+Space"]);
});

test("a menu bar command's click sends back only its id, as menu:command", () => {
  const w = ports();
  const l = createLauncher(w.p);
  l.setToday(on);
  w.log.length = 0;
  l.run({ kind: "command", id: "today" });
  assert.deepEqual(w.log, ["reveal", 'send:menu:command:"today"']);
});
