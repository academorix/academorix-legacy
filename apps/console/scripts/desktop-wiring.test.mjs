#!/usr/bin/env node
/*
 * Backlog 3D.4 / 3D.7 / 3D.8: the shell's seams hold together. Every app command is declared in
 * build.rs, registered in lib.rs and granted to a window; the check-in station's window is the
 * smallest; the page imports no Tauri package; the sign-in only ever asks Rust to open an https page.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const here = new URL(".", import.meta.url).pathname;

const declared = [...read("../src-tauri/build.rs").matchAll(/^\s+"([a-z_]+)",$/gm)].map((m) => m[1]);
const lib = read("../src-tauri/src/lib.rs");
const granted = (file) =>
  new Set(JSON.parse(read(`../src-tauri/capabilities/${file}`)).permissions);
const permission = (cmd) => `allow-${cmd.replaceAll("_", "-")}`;

test("every command is declared in build.rs, registered in lib.rs and granted to the main window", () => {
  assert.ok(declared.length >= 18, "build.rs lists the shell's and the station's commands");
  assert.equal(new Set(declared).size, declared.length, "no command is listed twice");
  const main = granted("default.json");
  for (const cmd of declared) {
    assert.match(lib, new RegExp(`::${cmd}\\b`), `${cmd} is not in the invoke handler`);
    assert.ok(main.has(permission(cmd)) || /kiosk_pin_status|close_kiosk/.test(cmd) === false, cmd);
  }
  for (const cmd of declared.filter((c) => c !== "close_kiosk_window"))
    assert.ok(main.has(permission(cmd)), `${cmd} is granted to no window`);
});

test("a command the page calls exists in Rust", () => {
  const src = join(here, "..", "src");
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name)) files.push(full);
    }
  })(src);
  const called = new Set();
  for (const f of files)
    for (const m of readFileSync(f, "utf8").matchAll(/\binvoke(?:<[^>]*>)?\(\s*"([a-z_]+)"/g))
      called.add(m[1]);
  assert.ok(called.size >= 8, "the console calls the shell");
  for (const cmd of called) assert.ok(declared.includes(cmd), `${cmd} is not declared in build.rs`);
});

test("least privilege: the station window holds sessions, its PIN and closing itself, nothing else", () => {
  const kiosk = granted("kiosk.json");
  assert.deepEqual(
    [...kiosk].sort(),
    [
      "allow-close-kiosk-window",
      "allow-kiosk-pin-set",
      "allow-kiosk-pin-status",
      "allow-kiosk-pin-verify",
      "allow-session-token-clear",
      "allow-session-token-get",
      "allow-session-token-set",
      "core:event:allow-listen",
      "core:event:allow-unlisten",
    ].sort(),
  );
  assert.match(read("../src-tauri/capabilities/kiosk.json"), /"windows": \["kiosk"\]/);
  // The window that holds files, links and notifications is not the station.
  assert.ok(!granted("kiosk.json").has("allow-save-file"));
  assert.ok(!granted("default.json").has("allow-close-kiosk-window"));
});

test("the station window opens one page and the Rust side refuses any other navigation", () => {
  const rust = read("../src-tauri/src/commands.rs");
  assert.match(rust, /on_navigation\(kiosk_allows\)/);
  assert.match(rust, /const KIOSK_PATH: &str = "\/front-desk\/kiosk"/);
  assert.match(read("../src/app/router.tsx"), /path: "front-desk\/kiosk"/);
});

test("the page imports no Tauri package: the shell's global is the only door", () => {
  const src = join(here, "..", "src");
  const offenders = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name) && /from "@tauri-apps\//.test(readFileSync(full, "utf8")))
        offenders.push(full);
    }
  })(src);
  assert.deepEqual(offenders, []);
  assert.equal(JSON.parse(read("../src-tauri/tauri.conf.json")).app.withGlobalTauri, true);
});

test("the desktop build is the one that gets the desktop target", () => {
  const conf = JSON.parse(read("../src-tauri/tauri.conf.json"));
  assert.equal(conf.build.beforeBuildCommand, "pnpm build:desktop");
  assert.equal(conf.build.beforeDevCommand, "pnpm dev:desktop");
  const pkg = JSON.parse(read("../package.json"));
  assert.match(pkg.scripts["build:desktop"], /VITE_TARGET=desktop vite build/);
  assert.match(pkg.scripts["dev:desktop"], /VITE_TARGET=desktop vite/);
});

test("the secrets stay in the keychain: no localStorage, no file", () => {
  const store = read("../src/lib/desktop/token-store.ts");
  assert.doesNotMatch(store, /localStorage|sessionStorage/);
  assert.match(store, /session_token_get/);
  const rust = read("../src-tauri/src/keychain.rs");
  assert.match(rust, /keyring::Entry/);
  assert.doesNotMatch(rust, /std::fs|File::/);
});

test("exports go through saveFile and the web keeps its plain download", () => {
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

test("the browser sign-in asks Rust to open the console's desktop page, nothing else", () => {
  const sign = read("../src/lib/desktop/browser-sign-in.ts");
  assert.match(sign, /invoke\("open_external"/);
  assert.match(sign, /browserSignInUrl\(consoleOrigin, pkce\)/);
  // The verifier stays in the app: it never goes into the URL (pkce test) nor to open_external.
  assert.doesNotMatch(sign, /open_external[^)]*verifier/);
});
