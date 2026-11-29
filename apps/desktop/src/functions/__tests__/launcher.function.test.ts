// Academorix file contract:
// Purpose: the launcher: shortcut per platform, held once, released when off or signed out; the menu rows act.
// Boundary: tests over fake ports (no globalShortcut, no Tray).
// Runtime: node --test.
// Governing contract: functions/launcher.function.ts; ACA-1201, ACA-703 ruling.

import assert from "node:assert/strict";
import { test } from "node:test";

import { createLauncher, launcherAccelerator, type LauncherPorts } from "../launcher.function.ts";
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
    warn: (m) => log.push(`warn:${m}`),
  };
  return { p, log, press: () => press?.() };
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
  l.run({ kind: "navigate", path: "/schedule" });
  l.run({ kind: "show" });
  assert.deepEqual(w.log, ["reveal", 'send:desktop:navigate:{"path":"/schedule"}', "reveal"]);
});
