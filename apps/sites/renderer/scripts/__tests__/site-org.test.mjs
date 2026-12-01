/**
 * The organisation hub page and the map with consent (sites revamp, boards SiteOrgHub and
 * SiteMapConsent): the words in three languages with the same keys and plural forms, and source
 * guards: the hub page shows published facts only and sends nothing; the map asks before anything
 * outside loads, sets no cookie and keeps its "every visit" yes only on the device, guarded.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { plural } from "../../src/functions/words.function.ts";
import { W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const ORG = { en: W.en.org, ar: W.ar.org, ru: W.ru.org };
const flat = (o) =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === "string"
      ? [[k, v]]
      : Array.isArray(v)
        ? v.map((x, i) => [`${k}.${i}`, x])
        : Object.entries(v).map(([f, x]) => [`${k}.${f}`, x]),
  );

test("org words: en, ar and ru have the same keys and no English left in ar or ru", () => {
  const keys = (l) => Object.keys(ORG[l]).sort();
  assert.deepEqual(keys("ar"), keys("en"));
  assert.deepEqual(keys("ru"), keys("en"));
  for (const l of ["ar", "ru"])
    for (const [k, v] of flat(ORG[l])) {
      if (!v) continue;
      const words = v.replace(/\{[a-z]+\}/g, "").replace(/\b6\b/g, "");
      assert.equal(/[A-Za-z]{3,}/.test(words), false, `${l}.${k} still has English: ${v}`);
    }
});

test("org words: plain copy, no em dash, exclamation mark or emoji", () => {
  for (const l of ["en", "ar", "ru"])
    for (const [k, v] of flat(ORG[l])) {
      assert.equal(/[—!]/.test(v), false, `${l}.${k}`);
      assert.equal(/\p{Extended_Pictographic}/u.test(v), false, `${l}.${k}`);
    }
});

test("org words: the board's heading and counted branches in each language", () => {
  const title = (l, n) => plural(l, ORG[l].title, n, ORG[l].numberWords);
  assert.equal(title("en", 3), "Three academies, one family of coaches");
  assert.equal(title("en", 12), "12 academies, one family of coaches");
  assert.equal(title("ru", 3), "Три академии, одна семья тренеров");
  assert.equal(title("ru", 5), "Пять академий, одна семья тренеров");
  assert.equal(title("ar", 2), "أكاديميتان، وعائلة واحدة من المدربين");
  assert.equal(plural("en", ORG.en.branches, 1), "1 branch");
  assert.equal(plural("en", ORG.en.branches, 3), "3 branches");
  assert.equal(plural("ru", ORG.ru.branches, 2), "2 филиала");
  assert.equal(plural("ar", ORG.ar.branches, 2), "فرعان");
});

test("the map's question names the provider twice and says where the choice is kept", () => {
  for (const l of ["en", "ar", "ru"]) {
    assert.equal(ORG[l].mapAskBody.match(/\{provider\}/g)?.length, 2, l);
    assert.match(ORG[l].mapSaved, /6/, l);
  }
  assert.equal(ORG.en.mapAskTitle, "Show the interactive map?");
  assert.equal(ORG.en.mapOnce, "Show it this time");
  assert.equal(ORG.en.mapAlways, "Show it on every visit");
  assert.equal(ORG.en.mapKeep, "Keep the simple map");
});

test("hub page: server component, published facts only, nothing sent or stored", () => {
  const hub = code(read("src", "components", "site", "org", "hub.tsx"));
  const page = code(read("src", "components", "site", "generated", "org.tsx"));
  for (const src of [hub, page]) {
    assert.equal(/"use client"/.test(src), false);
    assert.equal(/<script|<form|fetch\(|cookie|localStorage/i.test(src), false);
  }
  // Every card links to the academy's own site; no price, person or record on it.
  assert.match(hub, /href=\{`\$\{origin\}\/`\}/);
  assert.equal(/formatMoney|Price|amountMinor|coach|guardian/i.test(hub), false);
  // One listed academy forwards; any other path or language of a hub host is not this page.
  assert.match(page, /redirect\(hub\.forwardTo\)/);
  assert.match(page, /input\.path !== "\/"/);
});

test("map with consent: nothing outside before the yes, no cookie, device memory guarded", () => {
  const consent = code(read("src", "components", "site", "live", "map-consent.tsx"));
  const choice = code(read("src", "components", "site", "org", "map-choice.tsx"));
  // Off entirely while no provider is approved.
  assert.match(consent, /if \(!provider \|\| !children\) return children;/);
  for (const src of [consent, choice]) {
    assert.equal(
      /document\.cookie|<script|<iframe|mapbox\.com|googleapis|openstreetmap/i.test(src),
      false,
    );
  }
  // The choice works without script: plain links that carry `?map=`.
  assert.match(consent, /map: choice/);
  assert.equal(/onClick=/.test(consent), false);
  // "Every visit" is kept on the device only, every access guarded.
  const accesses = choice.match(/localStorage\.(getItem|setItem|removeItem)/g) ?? [];
  assert.ok(accesses.length >= 3);
  assert.equal((choice.match(/try \{/g) ?? []).length, 2);
});
