#!/usr/bin/env node
/* Backlog 3D.6: menu ids, notification rules; 3D.3 / 3D.8 / 3D.9 wiring guards. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { menuAction } from "../src/lib/desktop/menu-actions.ts";
import { nextPending } from "../src/lib/desktop/notifications.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("menu ids map to console actions; unknown and native ids do nothing", () => {
  assert.deepEqual(menuAction("palette"), { kind: "palette" });
  assert.deepEqual(menuAction("search"), { kind: "palette" });
  assert.deepEqual(menuAction("new-athlete"), { kind: "navigate", to: "/people/athletes/new" });
  assert.deepEqual(menuAction("approvals"), { kind: "navigate", to: "/front-desk/approvals" });
  assert.deepEqual(menuAction("open-kiosk"), { kind: "kiosk" });
  assert.equal(menuAction("print"), null); // handled in Rust
  assert.equal(menuAction("nope"), null);
});

test("a notification fires only when the count rises, unfocused, after the first read", () => {
  let r = nextPending({ last: null }, 3, false);
  assert.equal(r.notify, null); // first read: nothing is "new"
  r = nextPending(r.state, 3, false);
  assert.equal(r.notify, null);
  r = nextPending(r.state, 5, true);
  assert.equal(r.notify, null); // focused: the badge is enough
  r = nextPending(r.state, 7, false);
  assert.deepEqual(r.notify, { delta: 2, total: 7 });
  r = nextPending(r.state, 2, false);
  assert.equal(r.notify, null); // went down
});

test("every command the webview calls is declared, granted and registered", () => {
  const build = read("../src-tauri/build.rs");
  const lib = read("../src-tauri/src/lib.rs");
  const caps =
    read("../src-tauri/capabilities/default.json") + read("../src-tauri/capabilities/kiosk.json");
  const declared = [...build.matchAll(/^\s+"([a-z_]+)",$/gm)].map((m) => m[1]);
  assert.ok(declared.length >= 10);
  for (const c of declared) {
    assert.ok(lib.includes(`commands::${c},`), `${c} is not in the invoke handler`);
    assert.ok(caps.includes(`allow-${c.replaceAll("_", "-")}`), `${c} is granted to no window`);
  }
});

test("least privilege: the kiosk window has no file, print, link or notification command", () => {
  const kiosk = read("../src-tauri/capabilities/kiosk.json");
  for (const c of [
    "save-file",
    "print-page",
    "open-external",
    "notify-pending",
    "check-for-update",
  ])
    assert.ok(!kiosk.includes(`allow-${c}`), `kiosk must not hold allow-${c}`);
  assert.match(kiosk, /"windows": \["kiosk"\]/);
});

test("the webview gets no global Tauri object and no hard-coded API origin", () => {
  const conf = JSON.parse(read("../src-tauri/tauri.conf.json"));
  assert.equal(conf.app.withGlobalTauri, false);
  assert.doesNotMatch(conf.app.security.csp, /academorix\.(com|app)/);
  assert.equal(conf.plugins.updater, undefined); // wired in Rust from CI's key, not an empty pubkey
});

test("every export goes through saveFile; the web build keeps its plain download", () => {
  const save = read("../src/lib/desktop/save-file.ts");
  assert.match(save, /IS_DESKTOP_BUILD/);
  assert.match(save, /a\.download = name/);
  for (const f of [
    "../src/components/dashboard/crud/csv.ts",
    "../src/components/dashboard/finance-ops/kit.tsx",
    "../src/components/dashboard/reports/kit.tsx",
    "../src/components/auth/backup-codes.tsx",
  ])
    assert.match(read(f), /saveFile/, f);
});
