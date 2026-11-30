#!/usr/bin/env node
/*
 * The desktop shell's commands and who may call them. Once `build.rs` lists one app command,
 * Tauri refuses every app command a capability does not grant, so a command missing from the
 * list or from the calling window's capability fails silently at run time. This reads the three
 * places that must agree (`generate_handler!` in lib.rs, `APP_COMMANDS` in build.rs, the
 * capability files) and pins what each window may do with the session token.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const at = (p) => new URL(`../../src-tauri/${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), "utf8");

const handlers = [
  ...read("src/lib.rs")
    .match(/generate_handler!\[([\s\S]*?)\]/)[1]
    .matchAll(/\b[a-z_]+::([a-z_]+)\b/g),
].map((m) => m[1]);
const listed = [
  ...read("build.rs")
    .match(/const APP_COMMANDS: &\[&str\] = &\[([\s\S]*?)\];/)[1]
    .replace(/\/\/.*$/gm, "")
    .matchAll(/"([a-z_]+)"/g),
].map((m) => m[1]);
const capabilities = readdirSync(at("capabilities"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => ({ file: f, ...JSON.parse(read(`capabilities/${f}`)) }));
const permissionOf = (command) => `allow-${command.replaceAll("_", "-")}`;
const of = (window) => {
  const hits = capabilities.filter((c) => c.windows.includes(window));
  assert.equal(hits.length, 1, `${window} has exactly one capability file`);
  return hits[0].permissions;
};
const AUTH = ["auth_get_token", "auth_set_token", "auth_clear_token", "auth_open_browser"];
const LIVE = ["live_connect", "live_send", "live_close"];

test("every command the shell handles is listed, and nothing else is", () => {
  assert.ok(handlers.length > 20);
  assert.deepEqual([...listed].sort(), [...handlers].sort());
  assert.equal(new Set(listed).size, listed.length, "no command is listed twice");
});

test("every listed command is granted to some window, and every grant names a listed command", () => {
  const granted = new Set(capabilities.flatMap((c) => c.permissions));
  for (const command of listed)
    assert.ok(granted.has(permissionOf(command)), `${command} is granted to no window`);
  const known = new Set(listed.map(permissionOf));
  for (const c of capabilities)
    for (const p of c.permissions)
      if (p.startsWith("allow-")) assert.ok(known.has(p), `${c.file}: ${p} names no command`);
});

test("an unlisted command fails the check", () => {
  // The same rule, applied to a command that is handled but not listed or granted.
  const withNew = [...handlers, "brand_new_command"];
  assert.notDeepEqual([...listed].sort(), withNew.sort());
  const granted = new Set(capabilities.flatMap((c) => c.permissions));
  assert.equal(granted.has(permissionOf("brand_new_command")), false);
});

test("no window names a remote origin or a general-purpose plugin", () => {
  for (const c of capabilities) {
    assert.equal(c.remote, undefined, `${c.file} names a remote origin`);
    for (const p of c.permissions) {
      // Core events and the two title-bar window calls are the only non-app permissions.
      if (!p.startsWith("allow-")) assert.match(p, /^core:(event|window):/, `${c.file}: ${p}`);
      assert.doesNotMatch(p, /^(websocket|shell|fs|http|opener|deep-link|updater):/, c.file);
    }
  }
});

test("the main window signs in, holds the token and opens the other windows and live streams", () => {
  const main = of("main");
  for (const command of [
    ...AUTH,
    "auth_set_ending",
    "auth_is_ending",
    ...LIVE,
    "open_kiosk",
    "open_schedule_window",
  ])
    assert.ok(main.includes(permissionOf(command)), command);
  // The station's own commands are the station's.
  for (const command of ["set_kiosk_locked", "exit_kiosk"])
    assert.equal(main.includes(permissionOf(command)), false, command);
});

test("the check-in station may read and clear the token, and opens no other window", () => {
  const kiosk = of("kiosk");
  for (const command of ["auth_get_token", "auth_clear_token", "set_kiosk_locked", "exit_kiosk"])
    assert.ok(kiosk.includes(permissionOf(command)), command);
  // No way out of the station: no other window, no sign-in, no token write, no live stream.
  for (const command of [
    "auth_set_token",
    "auth_open_browser",
    "auth_set_ending",
    "auth_is_ending",
    ...LIVE,
    "open_kiosk",
    "open_schedule_window",
    "install_update",
  ])
    assert.equal(kiosk.includes(permissionOf(command)), false, command);
  assert.equal(
    kiosk.some((p) => p.startsWith("core:window:")),
    false,
  );
});

test("the schedule window may only read the token", () => {
  const schedule = of("schedule");
  assert.ok(schedule.includes(permissionOf("auth_get_token")));
  for (const command of [
    "auth_set_token",
    "auth_clear_token",
    "auth_open_browser",
    ...LIVE,
    "open_kiosk",
  ])
    assert.equal(schedule.includes(permissionOf(command)), false, command);
});
