#!/usr/bin/env node
/*
 * The desktop app's own catalogues (src/desktop-strings/*.json, read by lib/desktop-i18n.ts) are
 * outside the console's catalogue check, so this keeps them in step: the same keys in en / ar /
 * ru, the same ICU arguments, no empty text, and every key the desktop code asks for exists.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f) =>
  JSON.parse(
    readFileSync(new URL(`../../src/constants/desktop-strings/${f}.json`, import.meta.url), "utf8"),
  );
const [en, ar, ru] = ["en", "ar", "ru"].map(read);
const args = (message) =>
  [...new Set([...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((m) => m[1]))].sort();

test("the three desktop catalogues have the same keys and arguments", () => {
  for (const [name, catalog] of [
    ["ar", ar],
    ["ru", ru],
  ]) {
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(en).sort(), name);
    for (const [key, text] of Object.entries(en)) {
      assert.ok(catalog[key].trim().length > 0, `${name}: ${key} is empty`);
      assert.deepEqual(args(catalog[key]), args(text), `${name}: ${key} arguments`);
    }
  }
});

test("every key the desktop code asks for is in the catalogue", () => {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? e.name === "build" // the build plugins sat beside src/ until owner rule b moved them under it
          ? []
          : walk(new URL(`${e.name}/`, dir))
        : /\.tsx?$/.test(e.name)
          ? [readFileSync(new URL(e.name, dir), "utf8")]
          : [],
    );
  const source = walk(new URL("../../src/", import.meta.url)).join("\n");
  const used = new Set(
    [
      ...source.matchAll(
        /"(console\.(?:desktop|prefs\.desktop|shortcuts\.desktopGroup)[A-Za-z0-9_.]*)"/g,
      ),
    ].map((m) => m[1]),
  );
  assert.ok(used.size > 60, "the desktop code's keys were found");
  for (const key of used) assert.ok(key in en, `${key} is used but not in desktop-strings/en.json`);
});

test("the console's own catalogue no longer carries the desktop strings", () => {
  const main = readFileSync(
    new URL("../../../../../packages/figentra/i18n/assets/lang/en.json", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(main, /"console\.desktop\./);
});
