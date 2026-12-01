#!/usr/bin/env node
/* Review 2026-11-12, F2: community settings are not offered while the community module is off. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  FLAG_GATED_SETTING_KEYS,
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
  for (const k of keys.filter((x) => !FLAG_GATED_SETTING_KEYS.has(x)))
    assert.equal(settingOffered(k, on), true, k);
});

/* Academy quick reactions (ACA-1839): behind `comms.quickReactions`, off everywhere. */
test("a flag-gated key is offered only with its flag on, whatever the module", () => {
  for (const k of ["community.quickReactions", "messaging.quickReactions"]) {
    assert.equal(FLAG_GATED_SETTING_KEYS.get(k), "comms.quickReactions");
    assert.equal(settingOffered(k, on), false, `${k} without a flag answer`);
    assert.equal(
      settingOffered(k, on, () => false),
      false,
      `${k} with the flag off`,
    );
  }
  assert.equal(
    settingOffered("messaging.quickReactions", off, () => true),
    true,
  );
  assert.equal(
    settingOffered("community.quickReactions", on, () => true),
    true,
  );
  assert.equal(
    settingOffered("community.quickReactions", off, () => true),
    false,
  );
});

test("the flag-gated keys are the ones the services register", () => {
  const messaging = readFileSync(
    resolve(
      import.meta.dirname,
      "../../../../../services/academorix/messaging/src/modules/messaging/functions/settings-definitions.function.ts",
    ),
    "utf8",
  );
  assert.match(definitions, /QUICK_REACTIONS_KEY = "community\.quickReactions"/);
  assert.match(messaging, /QUICK_REACTIONS_KEY = "messaging\.quickReactions"/);
});

/* Naming rules (ACA-1841): behind `tenancy.namingRules`, off everywhere; no module gate. */
test("the naming-rule keys are offered only with their flag on", () => {
  const tenancy = readFileSync(
    resolve(
      import.meta.dirname,
      "../../../../../packages/academorix/domain/src/core/site/naming-rules.ts",
    ),
    "utf8",
  );
  for (const k of [
    "tenancy.naming.teamPrefixes",
    "tenancy.naming.groupPrefixes",
    "tenancy.naming.channelPrefixes",
  ]) {
    assert.equal(FLAG_GATED_SETTING_KEYS.get(k), "tenancy.namingRules", k);
    assert.ok(tenancy.includes(`"${k}"`), `${k} is the key the domain names`);
    assert.equal(settingOffered(k, on), false, `${k} without a flag answer`);
    assert.equal(
      settingOffered(k, on, () => false),
      false,
      `${k} with the flag off`,
    );
    assert.equal(
      settingOffered(k, off, (f) => f === "tenancy.namingRules"),
      true,
      `${k} with the flag on`,
    );
  }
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
