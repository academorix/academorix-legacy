/**
 * Guardrail for the landing's two typed doors to product knowledge (boundary crossings K1, K2, K9 and
 * K10 of `cbc6fc6270:docs/plans/landing-boundaries-2026-11-17.md`; A3 for the release manifest reader):
 *   - `src/functions/marketing/plan-facts.function.ts`: plans, allowances, trial, founding offer, price book versions;
 *   - `src/functions/marketing/residency.function.ts`: the data-region table.
 *
 * What this test holds:
 *   1. A door only re-exports. Every fact is the product's own value (the same object as in
 *      `@academorix/domain`), nothing is declared, computed or typed a second time in the door, and the
 *      price table the landing builds from it equals what the domain quotes.
 *   2. The tables are not empty, and cover every plan id the price book has (counts are asserted, so
 *      an empty input cannot pass).
 *   3. The residency statements the content layer prints (the cloud region, the country name, the
 *      trial length) are the registry's and the plan table's values.
 *   4. No module under `lib/marketing` outside the price code, the content documents and the generated
 *      live shots types a currency amount literal, and the two doors none at all.
 *   5. The doors export what their callers import (every caller found by reading the sources, not a
 *      list kept here), and no caller outside the doors reads the residency table from the package.
 *   6. Hard guard: no file under `lib/marketing/content/docs`, `content/ar`, `content/ru` or
 *      `components/land` imports a name the two doors export straight from `@academorix/domain`; the
 *      allow list for files that must is in the test, each with its reason (empty today).
 *
 * No network, no browser, no `.next` output. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const M = "../../src/functions/marketing";
const K = "../../src/constants/marketing";
const facts = await import(`${M}/plan-facts.function.ts`);
const residency = await import(`${M}/residency.function.ts`);
const domain = await import("@academorix/domain");
const { codePriceTable } = await import(`${K}/prices/book.constant.ts`);
const { PRICE_CURRENCIES } = await import(`${K}/prices/currency.constant.ts`);
const { LOCAL_DOCS } = await import(`${K}/content/local.constant.ts`);
const { AR } = await import(`${K}/content/ar/index.ts`);

/* ------------------------------------------------------------------------------------ sources */

const read = (rel) => readFileSync(join(WEB, rel), "utf8");
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" || f === ".next" ? [] : walk(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

/** Every `import { a, type B } from "x"` / `export { ... } from "x"` of a source, names with their kind. */
function importsOf(code) {
  const out = [];
  const re = /\b(import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  for (const m of code.matchAll(re))
    for (const raw of m[3].split(",")) {
      const part = raw.trim();
      if (!part) continue;
      const isType = Boolean(m[2]) || part.startsWith("type ");
      const name = part
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]
        .trim();
      out.push({ keyword: m[1], name, isType, from: m[4] });
    }
  return out;
}

const DOOR_FILES = [
  "src/functions/marketing/plan-facts.function.ts",
  "src/functions/marketing/residency.function.ts",
];
const FACTS_SRC = stripComments(read("src/functions/marketing/plan-facts.function.ts"));
const RESIDENCY_SRC = stripComments(read("src/functions/marketing/residency.function.ts"));

const ALL = [
  ...walk(join(WEB, "src", "components", "land")),
  ...walk(join(WEB, "src/functions/marketing")),
  ...walk(join(WEB, "src/constants/marketing")),
].filter((f) => !/assets\.embedded/.test(f));

/** The callers of a door: any source that imports from it (the alias, or a relative path). */
function callersOf(door) {
  const base = door.replace(/\.ts$/, "");
  const found = [];
  for (const file of ALL) {
    const rel = relative(WEB, file);
    if (DOOR_FILES.includes(rel)) continue;
    const dir = dirname(rel);
    const names = importsOf(stripComments(readFileSync(file, "utf8")))
      .filter(
        (i) =>
          i.keyword === "import" &&
          (i.from === `@/${base}` ||
            (i.from.startsWith(".") && join(dir, i.from).replace(/\\/g, "/") === base)),
      )
      .map(({ name, isType }) => ({ name, isType }));
    if (names.length) found.push({ rel, names });
  }
  return found;
}

/* ------------------------------------------------------------------ 1. the doors only re-export */

test("plan-facts and residency only re-export: nothing is declared, computed or typed in them", () => {
  for (const [name, src] of [
    ["plan-facts.function.ts", FACTS_SRC],
    ["residency.function.ts", RESIDENCY_SRC],
  ]) {
    assert.ok(src.trim().length > 0, `${name} is empty`);
    // Every statement is `export { ... } from "@academorix/domain"` or `export type { ... } from ...`.
    const statements = src
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    assert.ok(statements.length >= 1, `${name} has no statement`);
    for (const s of statements)
      assert.match(
        s,
        /^export\s+(type\s+)?\{[^}]*\}\s*from\s*"@academorix\/domain"$/,
        `${name}: not a plain re-export: ${s.slice(0, 80)}`,
      );
    assert.doesNotMatch(
      src,
      /\b(const|let|var|function|class|enum|interface)\b/,
      `${name} declares`,
    );
    assert.doesNotMatch(src, /=>/, `${name} computes`);
    assert.doesNotMatch(src, /["'`]\s*\w*\d/, `${name} types a string or number literal`);
  }
});

test("every fact in plan-facts is the product's own value, the same object as in the package", () => {
  const values = importsOf(FACTS_SRC).filter((i) => !i.isType);
  assert.ok(values.length >= 20, `only ${values.length} facts exported`);
  assert.equal(new Set(values.map((v) => v.name)).size, values.length, "a name is exported twice");
  for (const { name } of values) {
    assert.ok(name in domain, `@academorix/domain has no "${name}"`);
    assert.ok(name in facts, `plan-facts does not export "${name}"`);
    assert.ok(
      Object.is(facts[name], domain[name]),
      `plan-facts "${name}" is not the package's own`,
    );
  }
  // And nothing else is exported: a value added here would be a fact typed twice.
  assert.deepEqual(Object.keys(facts).sort(), values.map((v) => v.name).sort());
});

test("residency exports exactly the registry's readers, the package's own functions", () => {
  // ACA-3137: hostedDataRegion is the third reader (the region as a cell on interim hosting shows it);
  // wave h2 adds the interim entry, the owner's region display and its words; wave h3 the strict
  // reader of the API's GET /platform/residency answer, which /trust reads at request time.
  assert.deepEqual(Object.keys(residency).sort(), [
    "dataRegion",
    "defaultDataRegion",
    "hostedDataRegion",
    "interimRegion",
    "parseResidencyStatus",
    "residencyDisplay",
    "residencyWord",
  ]);
  for (const name of Object.keys(residency))
    assert.ok(Object.is(residency[name], domain[name]), `${name} is the package's own`);
  // A build that names no interim entry has no region display.
  assert.equal(residency.residencyDisplay(residency.interimRegion("")), null);
  // A build that names no interim entry shows the registry itself, object for object.
  for (const id of ["uae", "ksa", "bhr"])
    assert.equal(residency.hostedDataRegion(id, ""), residency.dataRegion(id));
});

test("the price table the landing builds equals what the product quotes, plan by plan", () => {
  const at = new Date("2026-11-17T12:00:00Z");
  const table = codePriceTable(at);
  for (const id of facts.ACADEMY_PLAN_IDS) {
    const month = table[`plan.${id}.month`];
    assert.ok(month, `no month price for ${id}`);
    for (const currency of PRICE_CURRENCIES) {
      if (currency === "USD") continue; // authored by the catalogue's own table, checked below
      const version =
        facts.quotableVersionAt(at, "high", currency)?.version ??
        facts.priceBookVersionAt(at).version;
      const quoted = facts.quotedMonthlyMinor({ book: "high", version, currency }, id);
      if (quoted !== null) assert.equal(month[currency], quoted, `${id} ${currency}`);
    }
    // The catalogue table's own USD, and the athlete overage, are the plan definition's amounts.
    assert.deepEqual(table[`plan.${id}.overage`], { ...facts.PLAN_CATALOGUE[id].athleteOverage });
    assert.equal(
      month.USD,
      facts.quotedMonthlyMinor(
        {
          book: "high",
          version: facts.quotableVersionAt(at, "high", "USD")?.version ?? "",
          currency: "USD",
        },
        id,
      ) ?? facts.PLAN_CATALOGUE[id].monthly.USD,
      `${id} USD`,
    );
  }
  // Add-ons, packs and meters come out of the same tables, key by key.
  for (const [id, def] of Object.entries(facts.ADD_ONS))
    for (const plan of facts.ACADEMY_PLAN_IDS) {
      const on = def.perPlan[plan];
      if (on.kind === "price")
        assert.deepEqual(table[`addon.${id}.${plan}`], { ...on.amount }, `addon.${id}.${plan}`);
    }
  for (const [id, pack] of Object.entries(facts.PACKS))
    assert.deepEqual(table[`pack.${id}`], { ...pack.prices }, `pack.${id}`);
  for (const [id, pack] of Object.entries(facts.VIDEO_PACKS))
    assert.deepEqual(table[`pack.${id}`], { ...pack.prices }, `pack.${id}`);
  for (const [id, pack] of Object.entries(facts.SIDEKICK_PACKS))
    assert.deepEqual(table[`pack.${id}`], { ...pack.prices }, `pack.${id}`);
  for (const [key, meter] of Object.entries(facts.METERS))
    if (meter.overage)
      assert.deepEqual(table[`meter.${key}`], { ...meter.overage }, `meter.${key}`);
});

/* -------------------------------------------------------- 2. non-empty, covering every plan id */

test("the tables are not empty and cover every plan id of the price book", () => {
  const ids = facts.ACADEMY_PLAN_IDS;
  assert.equal(ids.length, 4, "the price book has four plans");
  assert.deepEqual([...ids].sort(), ["business", "enterprise", "pro", "starter"]);
  assert.deepEqual(Object.keys(facts.ACADEMY_PLANS).sort(), [...ids].sort());
  assert.deepEqual(Object.keys(facts.PLAN_CATALOGUE).sort(), [...ids].sort());
  assert.ok(ids.includes(facts.MOST_POPULAR_PLAN), "the most popular plan is not a plan");
  for (const id of ids) {
    assert.ok(facts.isAcademyPlanId(id));
    assert.ok(facts.ACADEMY_PLANS[id], `no plan definition for ${id}`);
    assert.ok(facts.PLAN_CATALOGUE[id], `no catalogue entry for ${id}`);
    assert.ok(id in facts.AI_TOKEN_CREDITS_PER_MONTH, `no AI credits entry for ${id}`);
    assert.ok(id in facts.VIDEO_ANALYSES_PER_MONTH, `no video allowance for ${id}`);
    for (const [kind, add] of Object.entries(facts.ADD_ONS))
      assert.ok(add.perPlan[id], `add-on ${kind} has no ${id} entry`);
  }
  assert.equal(facts.isAcademyPlanId("gold"), false);
  assert.equal(Object.keys(facts.AI_TOKEN_CREDITS_PER_MONTH).length, ids.length);
  assert.equal(Object.keys(facts.VIDEO_ANALYSES_PER_MONTH).length, ids.length);
  assert.ok(Object.keys(facts.ADD_ONS).length >= 10, "too few add-ons");
  assert.ok(Object.keys(facts.METERS).length >= 1, "no meters");
  assert.ok(Object.keys(facts.PACKS).length >= 1, "no packs");
  assert.ok(Object.keys(facts.VIDEO_PACKS).length >= 1, "no video packs");
  assert.ok(Object.keys(facts.SIDEKICK_PACKS).length >= 1, "no assistant packs");
  assert.ok(
    facts.FOUNDING_OFFER_KEY && facts.FOUNDING_OFFER_DEFAULTS.maxGrants >= 1,
    "no founding offer",
  );
  assert.ok(Number.isInteger(facts.TRIAL_DAYS) && facts.TRIAL_DAYS > 0);
  assert.ok(facts.AI_TRIAL_TOKEN_CREDITS > 0);
  assert.ok(facts.VIDEO_MINUTES_PER_UNIT > 0);
  assert.ok(facts.ANNUAL_MONTHS_CHARGED > 0 && facts.ANNUAL_MONTHS_CHARGED <= 12);

  // The price table has a month price per plan, in every currency of the landing, and a non-zero AED.
  const table = codePriceTable(new Date());
  const planKeys = Object.keys(table).filter((k) => /^plan\.[^.]+\.month$/.test(k));
  assert.equal(planKeys.length, ids.length, "one month price per plan");
  for (const id of ids) {
    const month = table[`plan.${id}.month`];
    assert.equal(
      Object.keys(month).length,
      PRICE_CURRENCIES.length,
      `${id}: a currency is missing`,
    );
    assert.ok(month.AED > 0, `${id}: no AED price`);
  }
});

/* ------------------------------------- 3. residency statements, the plan facts in the content */

const english = [...(LOCAL_DOCS.values?.() ?? Object.values(LOCAL_DOCS))];

/** Every string of the English documents, with its path. */
function strings(value, path, out) {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out);
  return out;
}
const TEXT = english.flatMap((doc, i) =>
  strings(doc, `${doc?.type ?? "doc"}:${doc?.slug ?? i}`, []),
);

test("the data region the content names is the registry's default region", () => {
  const region = residency.defaultDataRegion();
  assert.equal(region.status, "live");
  assert.equal(region.default, true);
  assert.equal(region.shortName.en, "UAE");
  assert.equal(region.name.en, "United Arab Emirates");
  assert.equal(region.country, "AE");
  assert.equal(region.cloudRegion, "me-central-1");
  assert.equal(residency.dataRegion(region.id), region);
  assert.equal(residency.dataRegion("nowhere"), undefined);
  assert.equal(
    residency.dataRegion("uae")?.cloudRegion,
    region.cloudRegion,
    "the key the trust map uses (uae) is the default region",
  );

  assert.ok(TEXT.length > 1000, `only ${TEXT.length} strings read from the English documents`);
  // Every AWS region code the English content names for the stored data is the registry's cloud region.
  const codes = new Map();
  for (const [path, text] of TEXT)
    for (const m of text.matchAll(/\bme-[a-z]+-\d\b/g)) {
      if (!codes.has(m[0])) codes.set(m[0], []);
      codes.get(m[0]).push(path);
    }
  assert.ok(codes.has(region.cloudRegion), "no English page names the data region at all");
  // The legal texts' location list (v1.0.5, the owner-signed interim EU hosting, ACA-3137) names
  // the paused Gulf regions too: Bahrain (me-south-1) there and nowhere else.
  const PAUSED = "me-south-1";
  assert.deepEqual(
    [...codes.keys()].filter((c) => c !== PAUSED),
    [region.cloudRegion],
    `other regions named: ${[...codes.keys()]}`,
  );
  const legalTexts = new Set(strings(LOCAL_DOCS.legal ?? [], "legal", []).map(([, t]) => t));
  for (const [path, text] of TEXT.filter(([, t]) => t.includes(PAUSED)))
    assert.ok(legalTexts.has(text), `${PAUSED} outside the legal location list: ${path}`);
  // Data is hosted in Helsinki, Finland, for now (legal v1.0.5, the interim EU hosting, ACA-3137; Doha,
  // Qatar before it). No page says it is "stored in the UAE", and the pages that say where it is
  // hosted name the registry's hosting country.
  const stored = TEXT.filter(([, t]) =>
    /stored (?:only )?in the (United Arab Emirates|UAE)/.test(t),
  );
  assert.deepEqual(stored, [], "a page says the data is stored in the UAE");
  assert.equal(region.hosting?.country, "IT");
  const hosted = TEXT.filter(([, t]) =>
    /(?:hosted|stored)(?: with Amazon Web Services| on Amazon Web Services)? in Helsinki, Finland/i.test(
      t,
    ),
  );
  assert.ok(hosted.length >= 3, `only ${hosted.length} hosted-in statements`);
});

test("the trust map's places that name a region of the registry exist in it, and its states follow it", () => {
  const maps = [];
  (function find(value) {
    if (Array.isArray(value)) value.forEach(find);
    else if (value && typeof value === "object") {
      if (
        Array.isArray(value.places) &&
        value.places.every((p) => p && typeof p === "object" && "key" in p && "kind" in p)
      )
        maps.push(value);
      Object.values(value).forEach(find);
    }
  })(english);
  assert.ok(maps.length >= 1, "no residency map found in the documents");
  let regionPlaces = 0;
  for (const map of maps)
    for (const place of map.places) {
      const region = residency.dataRegion(place.key);
      if (!region) continue;
      regionPlaces++;
      assert.notEqual(region.status, "planned", `${place.key} is planned and must not be a place`);
      if (region.status === "live") assert.equal(place.kind, "stored", `${place.key} kind`);
    }
  assert.ok(regionPlaces >= 1, "no place of the map is a registry region");
});

test("the Arabic content names the registry's own country, not another", () => {
  const region = residency.defaultDataRegion();
  const arabic = JSON.stringify(AR);
  assert.ok(arabic.length > 10_000, "the Arabic dictionary is empty");
  assert.ok(arabic.includes(region.shortName.ar) || arabic.includes(region.name.ar));
  assert.ok(arabic.includes(region.cloudRegion), "the Arabic pages never name the cloud region");
});

test("the trial length the content states is the plan table's trial length", () => {
  const stated = [];
  for (const [path, text] of TEXT)
    for (const m of text.matchAll(/\b(\d+)[- ]day (?:free )?trial|trial of (\d+) days/gi))
      stated.push([path, Number(m[1] ?? m[2])]);
  assert.ok(stated.length >= 2, `only ${stated.length} trial statements`);
  for (const [path, days] of stated)
    assert.equal(days, facts.TRIAL_DAYS, `${path} says a ${days}-day trial`);
});

/* -------------------------------------------- 4. no currency amount typed in the code outside */

const LITERAL = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩]/;
const BARE_AMOUNT = /(?<![\d.,:{])\d{1,3}(?:,\d{3})*\.\d{2,3}(?![\d%])/;

test("neither door types a currency amount, a price or a decimal figure", () => {
  for (const [name, src] of [
    ["plan-facts.function.ts", FACTS_SRC],
    ["residency.function.ts", RESIDENCY_SRC],
  ])
    for (const [i, line] of src.split("\n").entries()) {
      assert.doesNotMatch(line, LITERAL, `${name}:${i + 1}`);
      assert.doesNotMatch(line, BARE_AMOUNT, `${name}:${i + 1}`);
    }
});

test("no module under src/functions/marketing outside the price code, the content and the live shots types an amount", () => {
  const files = walk(join(WEB, "src/functions/marketing")).filter((f) => {
    const rel = relative(join(WEB, "src/functions/marketing"), f);
    return !/^(prices|content|live-shots)\//.test(rel) && !/assets\.embedded/.test(rel);
  });
  assert.ok(files.length >= 25, `only ${files.length} modules read`);
  assert.ok(files.some((f) => f.endsWith("plan-facts.function.ts")));
  assert.ok(files.some((f) => f.endsWith("residency.function.ts")));
  const found = [];
  for (const file of files)
    for (const [i, line] of stripComments(readFileSync(file, "utf8")).split("\n").entries())
      if (LITERAL.test(line))
        found.push(`${relative(WEB, file)}:${i + 1}: ${line.trim().slice(0, 80)}`);
  assert.deepEqual(found, []);
});

/* -------------------------------------------------------- 5. the doors export what callers import */

test("every name a caller imports from plan-facts exists in it", () => {
  const callers = callersOf("src/functions/marketing/plan-facts.function");
  // K1, K2 and K9 callers of the boundaries document.
  const expected = [
    "src/components/land/sections/ai/tokens.ts",
    "src/components/land/sections/founding/offer.ts",
    "src/components/land/sections/home/pricing.tsx",
    "src/components/land/sections/pricing/comparison.tsx",
    "src/components/land/sections/pricing/plan-cards.tsx",
    "src/components/land/sections/roles/facts.ts",
    "src/functions/marketing/og/frames.function.tsx",
    "src/functions/marketing/og/index.tsx",
    "src/constants/marketing/prices/book.constant.ts",
    "src/constants/marketing/prices/example.constant.ts",
  ];
  const have = callers.map((c) => c.rel);
  for (const rel of expected) assert.ok(have.includes(rel), `${rel} no longer reads plan-facts`);
  const typeNames = new Set(
    importsOf(FACTS_SRC)
      .filter((i) => i.isType)
      .map((i) => i.name),
  );
  let names = 0;
  for (const { rel, names: list } of callers)
    for (const { name, isType } of list) {
      names++;
      if (isType) assert.ok(typeNames.has(name), `${rel}: plan-facts has no type "${name}"`);
      else assert.ok(name in facts, `${rel}: plan-facts has no "${name}"`);
    }
  assert.ok(names >= 25, `only ${names} imported names checked`);
});

test("every name a caller imports from residency exists in it", () => {
  const callers = callersOf("src/functions/marketing/residency.function");
  const have = callers.map((c) => c.rel);
  for (const rel of [
    "src/components/land/sections/orgs/security.tsx",
    "src/components/land/sections/trust/heroes.tsx",
    "src/components/land/sections/trust/pages.tsx",
    "src/components/land/sections/trust/places.ts",
  ])
    assert.ok(have.includes(rel), `${rel} no longer reads residency`);
  let names = 0;
  for (const { rel, names: list } of callers)
    for (const { name } of list) {
      names++;
      assert.ok(name in residency, `${rel}: residency has no "${name}"`);
    }
  assert.ok(names >= 4, `only ${names} imported names checked`);
});

test("the release manifest reader (A3) exports what the download page's helper imports", async () => {
  const release = await import(`${M}/desktop-release.function.ts`);
  const src = stripComments(read("src/components/land/sections/apps/release.ts"));
  const names = importsOf(src)
    .filter(
      (i) =>
        i.keyword === "import" && i.from === "@/src/functions/marketing/desktop-release.function",
    )
    .filter((i) => !i.isType);
  assert.deepEqual(names.map((n) => n.name).sort(), [
    "getDesktopRelease",
    "getReleaseManifest",
    "parseReleaseExtras",
  ]);
  for (const { name } of names) assert.equal(typeof release[name], "function", name);
  // The helper no longer fetches the manifest itself.
  assert.doesNotMatch(src, /\bfetch\s*\(/);
  // parseReleaseExtras: a date only when it is one, a size only when positive, never throws.
  assert.deepEqual(release.parseReleaseExtras(undefined), { sizes: {} });
  const extras = release.parseReleaseExtras({
    publishedAt: "2026-11-01T10:00:00Z",
    installers: [
      { name: "a.dmg", size: 10 },
      { name: "b.exe", size: 0 },
      { name: 3, size: 5 },
      null,
    ],
  });
  assert.equal(extras.publishedAt, "2026-11-01T10:00:00Z");
  assert.deepEqual(extras.sizes, { "a.dmg": 10 });
  assert.equal(release.parseReleaseExtras({ publishedAt: "not a date" }).publishedAt, undefined);
});

test("the residency table is read through the door: no caller imports it from the package", () => {
  const direct = [];
  for (const file of ALL) {
    const rel = relative(WEB, file);
    if (DOOR_FILES.includes(rel)) continue;
    const bad = importsOf(stripComments(readFileSync(file, "utf8"))).filter(
      (i) =>
        i.from === "@academorix/domain" &&
        /^(dataRegion|defaultDataRegion|hostedDataRegion|interimRegion|parseResidencyStatus|residencyDisplay|DATA_REGION_REGISTRY|INTERIM_REGION_REGISTRY|liveDataRegions|shownDataRegions)$/.test(
          i.name,
        ),
    );
    if (bad.length) direct.push(rel);
  }
  assert.deepEqual(direct, [], "a module reads the residency table from the package");
});

/* ------------------------------------------ 6. hard guard: no plan fact straight from the package */

/**
 * Files that must read a plan, allowance, trial or residency name from `@academorix/domain` itself,
 * each with its reason. Empty: the content documents (English, Arabic, Russian) and the components
 * all read them through the doors. A file listed here that no longer imports one fails the test, so
 * the list can only shrink.
 */
const DIRECT_ALLOWED = new Map(
  /** @type {[string, string][]} */ ([
    // ["path/relative/to/apps/academorix/landing.ts", "why this file must import the package directly"],
  ]),
);

/** Every name the two doors export (values and types): the facts the landing must not import itself. */
const FORBIDDEN = new Set([
  ...importsOf(FACTS_SRC).map((i) => i.name),
  ...importsOf(RESIDENCY_SRC).map((i) => i.name),
  "DATA_REGION_REGISTRY",
  "liveDataRegions",
  "shownDataRegions",
]);

const GUARDED = [
  ...walk(join(WEB, "src", "constants", "marketing", "content", "docs")),
  ...walk(join(WEB, "src", "constants", "marketing", "content", "ar")),
  ...walk(join(WEB, "src", "constants", "marketing", "content", "ru")),
  ...walk(join(WEB, "src", "components", "land")),
];

test("content documents and components import no plan, allowance, trial or residency name from the package", () => {
  assert.ok(FORBIDDEN.size >= 25, `only ${FORBIDDEN.size} forbidden names`);
  for (const name of ["TRIAL_DAYS", "ACADEMY_PLANS", "AI_TOKEN_CREDITS_PER_MONTH", "dataRegion"])
    assert.ok(FORBIDDEN.has(name), `${name} is not in the forbidden set`);
  assert.ok(GUARDED.length >= 150, `only ${GUARDED.length} guarded files read`);
  assert.ok(GUARDED.some((f) => f.endsWith("docs/land/pricing.constant.ts")));
  assert.ok(GUARDED.some((f) => f.endsWith("ar/land/ai.constant.ts")));
  assert.ok(GUARDED.some((f) => f.endsWith("sections/integrations/catalogue.ts")));

  const offenders = new Map();
  for (const file of GUARDED) {
    const rel = relative(WEB, file);
    const bad = importsOf(stripComments(readFileSync(file, "utf8")))
      .filter((i) => i.from === "@academorix/domain" && FORBIDDEN.has(i.name))
      .map((i) => i.name);
    if (bad.length) offenders.set(rel, bad);
  }
  const unexpected = [...offenders].filter(([rel]) => !DIRECT_ALLOWED.has(rel));
  assert.deepEqual(
    unexpected,
    [],
    `import these from src/functions/marketing/plan-facts.function or residency.function instead: ${JSON.stringify(unexpected)}`,
  );
  for (const rel of DIRECT_ALLOWED.keys())
    assert.ok(
      offenders.has(rel),
      `${rel} no longer imports a plan fact directly: remove it from DIRECT_ALLOWED`,
    );
});
