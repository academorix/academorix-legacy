/**
 * Guardrail (ACA-2318): a data region that is not live yet shows its opening date, from one constant
 * (`src/constants/marketing/regions/rollout.constant.ts`), never a typed "Planned", "Coming" or "Target: <month>".
 *
 * What this test holds:
 *   1. The dates: the UAE opens 15 days after the public launch, Saudi Arabia 15 days later, the EU
 *      15 days after that; with no launch date every token reads "date to be announced".
 *   2. The words, in English, Arabic and Russian: a chip phrase, an in-sentence phrase, lower case
 *      inside a sentence, Latin digits.
 *   3. The launch date, once set, is a real `YYYY-MM-DD` and leaves the DPA's 14 days' notice before
 *      the UAE move (DPA v1.0 §8).
 *   4. The content: every rollout token in the English documents is well formed and resolves; no
 *      region chip is typed "Planned" or "Coming"; no "Target: <month> <year>" anywhere.
 *   5. The Arabic and Russian dictionaries and the on-demand ones (`public/i18n`) keep the same
 *      rollout tokens as their English key.
 *   6. The UAE move has no date (legal v2.2; CTO ruling 28 Nov, ACA-2523): no UAE date token
 *      (`{{opens:uae}}`, `{{opensOn:uae}}` or any other `{{…:uae}}`) in the public copy of any of
 *      the fifteen locales; the copy says only "a move to the UAE is planned". The machinery stays
 *      for the regions that do have a date (Saudi Arabia, the EU).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const {
  PUBLIC_LAUNCH_DATE,
  ROLLOUT_GAP_DAYS,
  ROLLOUT_ORDER,
  opensOn,
  resolveRollout,
  resolveRolloutText,
  rolloutTokensIn,
} = await import("../../src/constants/marketing/regions/rollout.constant.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { LOCALES } = await import("../../src/functions/i18n/locale.function.ts");
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const LAUNCH = "2026-12-01";

/* ------------------------------------------------------------------------------- the dates */

test("each region opens 15 days after the one before it, the UAE 15 days after launch", () => {
  assert.equal(ROLLOUT_GAP_DAYS, 15);
  assert.deepEqual([...ROLLOUT_ORDER], ["uae", "ksa", "eu"]);
  assert.equal(opensOn("uae", LAUNCH), "2026-12-16");
  assert.equal(opensOn("ksa", LAUNCH), "2026-12-31");
  assert.equal(opensOn("eu", LAUNCH), "2027-01-15");
  // across a month and a leap day
  assert.equal(opensOn("uae", "2028-02-20"), "2028-03-06");
  for (const r of ROLLOUT_ORDER) assert.equal(opensOn(r, null), null);
  assert.throws(() => opensOn("uae", "1 Dec 2026"), /YYYY-MM-DD/);
});

test("the launch date is unset, or a real date that leaves the DPA's 14 days' notice", () => {
  if (PUBLIC_LAUNCH_DATE === null) return;
  assert.match(PUBLIC_LAUNCH_DATE, /^\d{4}-\d{2}-\d{2}$/);
  const launch = Date.parse(`${PUBLIC_LAUNCH_DATE}T00:00:00Z`);
  assert.ok(Number.isFinite(launch), `not a date: ${PUBLIC_LAUNCH_DATE}`);
  const uae = Date.parse(`${opensOn("uae")}T00:00:00Z`);
  assert.ok((uae - launch) / 86_400_000 >= 14, "the UAE move needs at least 14 days' notice");
});

/* ------------------------------------------------------------------------------- the words */

test("no launch date: every token reads 'date to be announced', in each language", () => {
  const t = (s, l) => resolveRolloutText(s, l, null);
  assert.equal(t("{{opens:uae}}", "en"), "Date to be announced");
  assert.equal(
    t("UAE · me-central-1 · {{opens:uae}}", "en"),
    "UAE · me-central-1 · date to be announced",
  );
  assert.equal(t("moving {{opensOn:uae}}.", "en"), "moving on a date to be announced.");
  assert.equal(t("{{opens:ksa}}", "ar"), "يُعلَن الموعد لاحقًا");
  assert.equal(t("{{opens:eu}}", "ru"), "Дата будет объявлена");
  assert.equal(
    t("Регион данных в ЕС, {{opens:eu}}", "ru"),
    "Регион данных в ЕС, дата будет объявлена",
  );
  // a language without its own words reads the English
  assert.equal(t("{{opens:uae}}", "de"), "Date to be announced");
  for (const l of ["en", "ar", "ru"])
    for (const s of ["{{opens:uae}}", "x {{opensOn:eu}}"])
      assert.doesNotMatch(t(s, l), /Coming|Planned|\{\{/i);
});

test("with a launch date: day, short month and year, Latin digits", () => {
  const t = (s, l) => resolveRolloutText(s, l, LAUNCH);
  assert.equal(t("{{opens:uae}}", "en"), "Opens 16 Dec 2026");
  assert.equal(
    t("Saudi Arabia data region, {{opens:ksa}}", "en"),
    "Saudi Arabia data region, opens 31 Dec 2026",
  );
  assert.equal(t("moving to the UAE {{opensOn:uae}}.", "en"), "moving to the UAE on 16 Dec 2026.");
  assert.equal(t("Opens {{opensOn:eu}}", "en"), "Opens on 15 Jan 2027");
  for (const l of ["ar", "ru"]) {
    const out = t("{{opens:uae}} {{opensOn:eu}}", l);
    assert.match(out, /16/);
    assert.match(out, /2027/);
    assert.doesNotMatch(out, /[٠-٩]/, `${l}: Latin digits only`);
  }
});

test("resolveRollout fills nested strings and keeps untouched objects as they are", () => {
  const plain = { a: "no token", b: ["x"] };
  assert.equal(resolveRollout(plain, "en", null), plain);
  const doc = { a: "no token", list: [{ chip: "{{opens:ksa}}" }, "y"] };
  const out = resolveRollout(doc, "en", LAUNCH);
  assert.notEqual(out, doc);
  assert.equal(out.a, doc.a);
  assert.equal(out.list[0].chip, "Opens 31 Dec 2026");
  assert.equal(out.list[1], "y");
  assert.equal(doc.list[0].chip, "{{opens:ksa}}", "the source is not changed");
});

/* ----------------------------------------------------------------------------- the content */

/** Every string of the documents with its path. */
function strings(node, path = "", out = []) {
  if (typeof node === "string") out.push([path, node]);
  else if (Array.isArray(node)) node.forEach((n, i) => strings(n, `${path}[${i}]`, out));
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) strings(v, path ? `${path}.${k}` : k, out);
  return out;
}

const SITE = strings(LOCAL_DOCS);
/**
 * Places that are data regions not live yet and have a date, by key (the trust centre, residency
 * map, legend). The UAE (`uae`) is not one: it is where an academy operates, never a data region to
 * come (ACA-2543).
 */
const FUTURE_REGIONS = new Set(["ksa", "eu", "eu-region"]);

test("every rollout token in the documents is well formed and resolves", () => {
  const seen = SITE.flatMap(([, s]) => rolloutTokensIn(s));
  // 3 Dec, owner-signed interim EU hosting package (ACA-3137): Helsinki, Finland is active for now and
  // the UAE, Bahrain and Saudi Arabia are paused due to current circumstances, so no location is
  // dated: the documents carry no rollout token while the Gulf locations are paused.
  assert.deepEqual(seen, []);
  const bad = SITE.filter(
    ([, s]) =>
      /\{\{\s*opens/i.test(s) &&
      s.replace(/\{\{(opens|opensOn):(uae|ksa|eu)\}\}/g, "").includes("{{opens"),
  );
  assert.deepEqual(bad, []);
  const left = strings(resolveRollout(LOCAL_DOCS, "en")).filter(([, s]) => s.includes("{{opens"));
  assert.deepEqual(left, []);
});

/** A Gulf location's signed status (owner-signed interim EU hosting package, 3 Dec 2026). */
const PAUSED = "Paused due to current circumstances";

test("no region chip is typed 'Planned' or 'Coming', and no 'Target: <month> <year>'", () => {
  const typed = [];
  const walk = (node, path) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`));
    if (!node || typeof node !== "object") return;
    if (
      FUTURE_REGIONS.has(node.key) &&
      typeof node.chip === "string" &&
      node.chip !== PAUSED &&
      !/^\{\{opens:(uae|ksa|eu)\}\}$/.test(node.chip)
    )
      typed.push(`${path}: ${node.key} chip "${node.chip}"`);
    for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`);
  };
  walk(LOCAL_DOCS, "docs");
  assert.deepEqual(typed, []);
  const targets = SITE.filter(([, s]) => /\bTarget:\s*[A-Z][a-z]+ \d{4}/.test(s));
  assert.deepEqual(targets, []);
});

test("the Trust page and the data residency page show each hosting location's signed status", () => {
  // Legal v1.0.5 privacy §10 and DPA §8: "The current status of each location is shown on our
  // Trust page" (owner-signed interim EU hosting package, 3 Dec 2026, ACA-3137).
  const signed = [
    ["European Union: Helsinki, Finland", "Active (temporary)", "live"],
    ["United Arab Emirates", PAUSED, "paused"],
    ["Bahrain", PAUSED, "paused"],
    ["Saudi Arabia", PAUSED, "paused"],
  ];
  for (const [slug, key] of [
    ["trust", "locations"],
    ["data-residency", "regions"],
  ]) {
    const page = LOCAL_DOCS.page.find((d) => d.slug === slug);
    const cells = page.sections.find((s) => s._key === key).cells;
    assert.deepEqual(
      cells.map((c) => [c.name, c.chip, c.status]),
      signed,
      slug,
    );
  }
  // the move promise as signed on the site's pages: 14 days before a planned move, 72 hours
  // after a forced one (the frozen legal records keep their own words)
  const pages = strings(LOCAL_DOCS.page);
  const unsigned = pages.filter(([, s]) =>
    /14 days' written notice before (any move|we move|its data moves|data moves)/.test(s),
  );
  assert.deepEqual(unsigned, []);
  const opens = pages.filter(([, s]) => /Nothing is stored here yet|Planned regions:/.test(s));
  assert.deepEqual(opens, []);
});

/* ------------------------------------------------------------------------- the dictionaries */

const tokenSet = (text) => rolloutTokensIn(text).sort().join("|");

function differing(entries) {
  return entries
    .filter(([k, v]) => tokenSet(k) !== tokenSet(v))
    .map(([k, v]) => `${k.slice(0, 80)} => ${v.slice(0, 80)}`);
}

for (const [name, dict] of [
  ["ar", AR],
  ["ru", RU],
]) {
  test(`${name}: dictionary entries keep their English key's rollout tokens`, () => {
    assert.deepEqual(differing(Object.entries(dict.strings)), []);
  });
}

test("the on-demand dictionaries (public/i18n) keep the English rollout tokens", () => {
  const dir = join(WEB, "public/i18n");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const { strings: dict } = JSON.parse(readFileSync(join(dir, file), "utf8"));
    assert.deepEqual(differing(Object.entries(dict)), [], file);
  }
});

/* ------------------------------------------------------------- the UAE move has no date */

/** A UAE date token of any kind: `{{opens:uae}}`, `{{opensOn:uae}}`, `{{<anything>:uae}}`. */
const UAE_DATE_TOKEN = /\{\{[^{}]*\buae\b[^{}]*\}\}/i;

/** Where public copy carries a UAE date token: `where: "words"` for every string that does. */
export function uaeDateTokens(entries) {
  return entries
    .filter(([, text]) => UAE_DATE_TOKEN.test(text))
    .map(([where, text]) => `${where}: "${text.match(UAE_DATE_TOKEN)[0]}"`);
}

/** A dictionary's strings as entries, its English keys and its translations both. */
const dictEntries = (name, dict) =>
  Object.entries(dict).flatMap(([en, tr]) => [
    [`${name} key "${en.slice(0, 60)}"`, en],
    [`${name} "${en.slice(0, 60)}"`, tr],
  ]);

/** The public copy of a locale: English is the documents, menu and settings; every other locale its dictionaries. */
function localeCopy(locale) {
  if (locale === "en")
    return strings({ docs: LOCAL_DOCS, navigation: LOCAL_NAVIGATION, site: LOCAL_SITE_SETTINGS });
  const file = join(WEB, "public/i18n", `${locale}.json`);
  const { strings: asset } = JSON.parse(readFileSync(file, "utf8"));
  const entries = dictEntries(`public/i18n/${locale}.json`, asset);
  const source = { ar: AR, ru: RU }[locale];
  return source ? [...entries, ...dictEntries(`content/${locale}`, source.strings)] : entries;
}

test("no UAE date token in the public copy of any of the fifteen locales", () => {
  assert.equal(LOCALES.length, 15);
  for (const locale of LOCALES) {
    const copy = localeCopy(locale);
    assert.ok(copy.length > 1000, `${locale}: only ${copy.length} strings read`);
    assert.deepEqual(uaeDateTokens(copy), [], locale);
  }
});

test("the UAE token guard fails on a planted UAE date, in a document and in a dictionary", () => {
  const docs = structuredClone(LOCAL_DOCS);
  const trust = docs.page.find((d) => d.slug === "trust");
  trust.sections[0].planted = "We move to the UAE {{opensOn:uae}}.";
  assert.equal(uaeDateTokens(strings(docs)).length, 1);
  for (const token of ["{{opens:uae}}", "{{opensOn:uae}}", "{{ opensOn:UAE }}", "{{date:uae}}"])
    assert.equal(uaeDateTokens(dictEntries("planted", { x: `Opens ${token}` })).length, 1, token);
  assert.equal(uaeDateTokens(dictEntries("planted", { "UAE · {{opens:uae}}": "x" })).length, 1);
  // a region that has a date keeps its token
  assert.deepEqual(uaeDateTokens([["ksa", "Saudi Arabia, {{opens:ksa}}"]]), []);
  assert.deepEqual(uaeDateTokens([["eu", "x {{opensOn:eu}}"]]), []);
  assert.deepEqual(uaeDateTokens([["move", "A move to the UAE is planned."]]), []);
});
