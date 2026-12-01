#!/usr/bin/env node
/*
 * The desktop app's own catalogues (src/desktop-strings/*.json, read by lib/desktop-i18n.ts) are
 * outside the console's catalogue check, so this keeps them in step: the same keys in en / ar /
 * ru, the same ICU arguments, no empty text, and every key the desktop code asks for exists.
 *
 * Russian has no native review recorded (ACA-2987, CTO fail-closed ruling of 29 Nov 2026): its
 * legal and consent texts (the first-run privacy choice, the Privacy / Terms menu items; listed in
 * packages/figentra/i18n/legal-fallback.keys as `desktop:<key>`) leave ru.json, and the desktop
 * translator shows the approved English. Arabic is approved and keeps every key.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f) =>
  JSON.parse(readFileSync(new URL(`../src/desktop-strings/${f}.json`, import.meta.url), "utf8"));
const [en, ar, ru] = ["en", "ar", "ru"].map(read);
const desktopLegal = readFileSync(
  new URL("../../../packages/figentra/i18n/legal-fallback.keys", import.meta.url),
  "utf8",
)
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l.startsWith("desktop:"))
  .map((l) => l.slice("desktop:".length));
const args = (message) =>
  [...new Set([...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((m) => m[1]))].sort();

test("the three desktop catalogues have the same keys and arguments, but Russian's legal texts", () => {
  for (const [name, catalog, leftToEnglish] of [
    ["ar", ar, []],
    ["ru", ru, desktopLegal],
  ]) {
    assert.deepEqual(
      Object.keys(catalog).sort(),
      Object.keys(en)
        .filter((k) => !leftToEnglish.includes(k))
        .sort(),
      name,
    );
    for (const [key, text] of Object.entries(en)) {
      if (leftToEnglish.includes(key)) continue;
      assert.ok(catalog[key].trim().length > 0, `${name}: ${key} is empty`);
      assert.deepEqual(args(catalog[key]), args(text), `${name}: ${key} arguments`);
    }
  }
});

test("Russian leaves the desktop privacy choice and the Privacy / Terms items to English", () => {
  assert.ok(desktopLegal.length >= 16, "legal-fallback.keys lists the desktop legal texts");
  for (const key of desktopLegal) {
    assert.ok(key in en, `${key} is listed but not in desktop-strings/en.json`);
    assert.ok(key in ar, `ar: ${key} keeps its approved Arabic`);
    assert.ok(!(key in ru), `ru: ${key} carries machine-translated legal text`);
  }
  for (const key of ["console.desktop.welcome.privacy.title", "console.desktop.menu.privacy"])
    assert.ok(desktopLegal.includes(key), key);
});

test("every key the desktop code asks for is in the catalogue", () => {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir))
        : /\.tsx?$/.test(e.name)
          ? [readFileSync(new URL(e.name, dir), "utf8")]
          : [],
    );
  const source = walk(new URL("../src/", import.meta.url)).join("\n");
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
    new URL("../../../packages/figentra/i18n/locales/en.json", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(main, /"console\.desktop\./);
});
