#!/usr/bin/env node
/* Review 2026-11-12, F2: community settings are not offered while the community module is off. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  PREPARE_FIRST_KEYS,
  permissionOffered,
  settingOffered,
} from "../../src/components/dashboard/settings/framework/module-gate.ts";

const off = () => false;
const on = () => true;

/** Every `community.*` key the community service registers (read as text: no service import). */
const definitions = readFileSync(
  resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "..",
    "services",
    "community",
    "community",
    "src",
    "modules",
    "community",
    "functions",
    "settings-definitions.function.ts",
  ),
  "utf8",
);
const keys = [
  ...new Set([...definitions.matchAll(/"(community\.[A-Za-z.]+)"/g)].map((m) => m[1])),
].filter((k) => !k.endsWith(".description"));

test("the community service still registers the keys this test expects", () => {
  assert.ok(keys.length >= 11, `found ${keys.length}`);
  assert.ok(keys.includes("community.externalPublishing"));
  assert.ok(keys.includes("community.moderationContact"));
  assert.match(definitions, /EXTERNAL_TOKEN_KEY = "community\.externalPublishing\.buffer\.token"/);
});

test("while the community is off only the moderation contact is offered", () => {
  const offered = [...keys, "community.externalPublishing.buffer.token"].filter((k) =>
    settingOffered(k, off),
  );
  assert.deepEqual(offered, ["community.moderationContact"]);
  assert.deepEqual(PREPARE_FIRST_KEYS, ["community.moderationContact"]);
});

test("external sharing and the Buffer key are never offered while off", () => {
  assert.equal(settingOffered("community.externalPublishing", off), false);
  assert.equal(settingOffered("community.externalPublishing.buffer.token", off), false);
});

test("every community key is offered once the community is on", () => {
  for (const k of keys) assert.equal(settingOffered(k, on), true, k);
});

test("other modules' keys are untouched", () => {
  assert.equal(settingOffered("privacy.analytics", off), true);
  assert.equal(settingOffered("notifications.quietHours", off), true);
});

test("the settings search and the settings cards both ask the gate", () => {
  const read = (p) =>
    readFileSync(
      resolve(import.meta.dirname, "..", "..", "src", "components", "dashboard", "settings", p),
      "utf8",
    );
  assert.match(read("framework/model.ts"), /offered\(m\.key\)/);
  assert.match(read("framework/framework-page.tsx"), /settingOffered\(/);
  assert.match(read("settings-shell.tsx"), /settingOffered\(/);
});

/* Review 2026-11-12, F10: "Community — …" permissions are not listed in Users & access while off. */
test("community permissions are listed only while the community is on", () => {
  for (const k of ["community.view", "community.moderate", "community.oversee"]) {
    assert.equal(permissionOffered(k, off), false, k);
    assert.equal(permissionOffered(k, on), true, k);
  }
  assert.equal(permissionOffered("athletes.edit", off), true);
  assert.equal(permissionOffered("messages.oversee", off), true);
});

test("Users & access asks the gate for both the picker and the effective list", () => {
  const page = readFileSync(
    resolve(
      import.meta.dirname,
      "..",
      "..",
      "src",
      "components",
      "dashboard",
      "settings",
      "users-access-page.tsx",
    ),
    "utf8",
  );
  assert.match(page, /permissionOffered\(key, moduleOn\)/);
  assert.match(page, /options,/);
  assert.match(page, /\.filter\(offered\)/);
});
