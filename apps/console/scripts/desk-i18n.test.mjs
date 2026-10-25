#!/usr/bin/env node
/* The Desk's strings (console.desk.*): every key the Desk uses is in en, ar and ru, translated. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url).pathname;
const catalog = (lang) =>
  JSON.parse(
    readFileSync(new URL(`../../../packages/figentra/i18n/locales/${lang}.json`, import.meta.url)),
  );
const [en, ar, ru] = ["en", "ar", "ru"].map(catalog);

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? files(join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : [],
  );
const used = new Set(
  files(src).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/"(console\.desk\.[\w.]+)"/g)].map((m) => m[1]),
  ),
);
// The alert kinds are looked up by template (`console.desk.alert.${kind}`).
for (const kind of ["latePickup", "noPickupPeople", "visitorUnescorted", "overdue"])
  used.add(`console.desk.alert.${kind}`);

test("the Desk uses catalog keys", () => assert.ok(used.size > 40, `${used.size}`));

for (const key of used)
  test(`${key} is in en, ar and ru`, () => {
    assert.ok(en[key], `en ${key}`);
    assert.ok(ar[key] && ar[key] !== en[key], `ar ${key}`);
    assert.ok(ru[key] && ru[key] !== en[key], `ru ${key}`);
  });

test("no unused console.desk.* keys", () => {
  const unused = Object.keys(en).filter((k) => k.startsWith("console.desk.") && !used.has(k));
  assert.deepEqual(unused, []);
});
