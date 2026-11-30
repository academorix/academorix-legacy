import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isModeChoice, MODE_CHOICES, resolveChoice, THEME_KEY } from "../theme.function.ts";

test("a person can choose light, dark or the device, and nothing else", () => {
  assert.deepEqual([...MODE_CHOICES], ["light", "dark", "system"]);
  for (const choice of MODE_CHOICES) assert.equal(isModeChoice(choice), true);
  for (const other of ["", "auto", "Dark", null, undefined, 1])
    assert.equal(isModeChoice(other), false);
});

test("light and dark are shown as chosen, whatever the device prefers", () => {
  assert.equal(resolveChoice("light", true), "light");
  assert.equal(resolveChoice("light", false), "light");
  assert.equal(resolveChoice("dark", true), "dark");
  assert.equal(resolveChoice("dark", false), "dark");
});

test("system shows what the device prefers", () => {
  assert.equal(resolveChoice("system", true), "dark");
  assert.equal(resolveChoice("system", false), "light");
});

test("the script that runs before first paint reads the same key and knows system", () => {
  const boot = readFileSync(new URL("../../../public/boot.js", import.meta.url), "utf8");
  assert.ok(boot.includes(`"${THEME_KEY}"`), "boot.js reads another storage key");
  assert.ok(boot.includes('"system"'), "boot.js does not know the system choice");
  assert.ok(boot.includes("prefers-color-scheme"), "boot.js does not ask the device");
});
