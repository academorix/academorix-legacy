#!/usr/bin/env node
/*
 * The desktop app's own catalogues (src/desktop-strings/*.json, read by lib/desktop-i18n.ts) are
 * outside the console's catalogue check, so this keeps them in step: the same keys in en / ar /
 * ru, the same ICU arguments, no empty text, and every key the desktop code asks for exists.
 * Russian is not approved for legal text (ACA-2987): it leaves out exactly the keys
 * packages/figentra/i18n/legal-fallback.keys lists as `desktop:<key>`, which read in English.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f) =>
  JSON.parse(
    readFileSync(new URL(`../../src/constants/desktop-strings/${f}.json`, import.meta.url), "utf8"),
  );
const [en, ar, ru] = ["en", "ar", "ru"].map(read);
// ACA-2987: the desktop legal and consent keys a catalogue that is not approved leaves to English.
const keysFile = readFileSync(
  new URL("../../../../../packages/figentra/i18n/legal-fallback.keys", import.meta.url),
  "utf8",
);
const approved = (keysFile.split("\n").find((l) => l.trim() !== "") ?? "")
  .replace(/^# approved: /, "")
  .split(/\s+/)
  .filter(Boolean);
const legalDesktop = new Set(
  keysFile
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("desktop:"))
    .map((l) => l.slice("desktop:".length)),
);
const args = (message) =>
  [...new Set([...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((m) => m[1]))].sort();

test("the three desktop catalogues have the same keys and arguments", () => {
  for (const [name, catalog] of [
    ["ar", ar],
    ["ru", ru],
  ]) {
    const expected = Object.keys(en).filter((k) => approved.includes(name) || !legalDesktop.has(k));
    assert.deepEqual(Object.keys(catalog).sort(), expected.sort(), name);
    for (const [key, text] of Object.entries(en)) {
      if (!expected.includes(key)) continue;
      assert.ok(catalog[key].trim().length > 0, `${name}: ${key} is empty`);
      assert.deepEqual(args(catalog[key]), args(text), `${name}: ${key} arguments`);
    }
  }
});

test("the desktop legal and consent keys are listed, and only approved catalogues carry them", () => {
  assert.deepEqual(approved, ["en", "ar"]);
  assert.ok(legalDesktop.has("console.desktop.menu.privacy"));
  assert.ok(legalDesktop.has("console.desktop.welcome.privacy.title"));
  for (const key of legalDesktop) {
    assert.ok(key in en, `${key} is not in desktop-strings/en.json`);
    assert.ok(key in ar, `ar: ${key}`);
    assert.equal(key in ru, false, `ru carries the legal or consent text ${key}`);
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
