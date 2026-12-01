#!/usr/bin/env node
/*
 * K2 (ACA-1201) wiring in the console: the Electron shortcut opens the ONE ⌘K palette (the K1
 * command center, ACA-703 ruling), the launcher is desktop-only and lazy, behind desktop.launcher,
 * and reads existing API hooks (never fetch).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DESKTOP_MARKERS, DESKTOP_ONLY_SOURCES } from "../../src/build/desktop.plugin.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const launcher = read("../../src/components/dashboard/electron-launcher.tsx");
const lazy = read("../../src/components/dashboard/desktop-menu-lazy.tsx");

test("the shortcut opens the same command center the shells open on OPEN_PALETTE_EVENT", () => {
  assert.match(
    launcher,
    /shell\.on\("desktop:palette", \(\) =>\s*window\.dispatchEvent\(new Event\(OPEN_PALETTE_EVENT\)\)/,
  );
  for (const shell of [
    "../../src/components/dashboard/shell.tsx",
    "../../src/components/platform/shell/console-shell-v2.tsx",
  ])
    assert.match(read(shell), /addEventListener\(OPEN_PALETTE_EVENT/, shell);
  assert.doesNotMatch(launcher, /CommandCenter|@heroui-pro\/react\/command/, "no second palette");
});

test("desktop-only and lazy: the web build drops it, and its sources and command never reach a web bundle", () => {
  assert.match(
    lazy,
    /const Launcher = __DESKTOP__ \? lazy\(\(\) => import\("\.\/electron-launcher"\)\) : null;/,
  );
  assert.match(lazy, /if \(__DESKTOP__ && Launcher && electronShell\(\)\)/);
  for (const src of [
    "src/components/dashboard/electron-launcher.tsx",
    "src/lib/electron-launcher-model.ts",
  ])
    assert.ok(DESKTOP_ONLY_SOURCES.includes(src), src);
  assert.ok(DESKTOP_MARKERS.includes("launcher.set_today"));
});

test("behind desktop.launcher, from existing hooks, never fetch; off when the flag is off or on unmount", () => {
  assert.match(launcher, /useFlag\("desktop\.launcher"\)/);
  assert.match(launcher, /useCoachToday\(\)/);
  assert.match(launcher, /useNotificationCounts\(\)/);
  assert.doesNotMatch(launcher, /\bfetch\(/);
  assert.match(launcher, /if \(!on\) return <LauncherOff shell=\{shell\} \/>;/);
  assert.match(launcher, /shell\.invoke\("launcher\.set_today", LAUNCHER_OFF\)/);
  // Sessions only for someone the server lets open the schedule.
  assert.match(launcher, /canOpen\(SCHEDULE_PATH\)/);
});
