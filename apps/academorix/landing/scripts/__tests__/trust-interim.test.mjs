/**
 * /trust on interim EU hosting (ACA-3137 waves h2, h3; the owner's display of 3 Dec 2026, FIG-88), read at
 * request time from the API's public GET /platform/residency (ISR five minutes, no build variable):
 * - API up, Milan (or Paris) active: the map shows the running EU place, its flag and pin, never the
 *   UAE's or Doha's, and the region display lists the running region Active (temporary), then the UAE,
 *   Bahrain and Saudi Arabia Paused due to current circumstances, in English and Arabic from the
 *   `residency` locale namespace;
 * - API up with the cell's own region (not temporary): unchanged, place for place, no display;
 * - API down (or any other answer): the always-true fallback words, no Gulf region as where data is.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The app's `@/` alias (tsconfig paths): to an absolute path, which ts-resolve then gives its extension.
registerHooks({
  resolve(specifier, ctx, next) {
    return next(specifier.startsWith("@/") ? join(WEB, specifier.slice(2)) : specifier, ctx);
  },
});

const { resolvePlaces, resolveRegionDisplay, resolveResidencyFallback } =
  await import("../../src/components/land/sections/trust/places.ts");
const { fetchResidencyStatus, getResidencyView, residencyView, RESIDENCY_REVALIDATE_SECONDS } =
  await import("../../src/functions/marketing/residency-status.function.ts");
const { interimRegion, dataRegion } = await import("@academorix/domain");
const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");

const words = (l) =>
  JSON.parse(
    readFileSync(
      join(WEB, `../../../packages/academorix/domain/assets/lang/${l}/residency.json`),
      "utf8",
    ),
  );
const en = words("en");
const ar = words("ar");

/** The trust page's residency map from the local content snapshot. */
function trustMap() {
  const docs = Object.values(LOCAL_DOCS).flat();
  for (const d of docs)
    for (const s of d?.sections ?? []) if (s?._type === "dataResidency" && s.map) return s.map;
  throw new Error("no dataResidency map in the local docs");
}
const map = trustMap();

/** The API's answers (GET /platform/residency), as the config service sends them. */
const PAUSED = [
  { key: "uae", labelKey: "region.uae" },
  { key: "bhr", labelKey: "region.bhr" },
  { key: "ksa", labelKey: "region.ksa" },
];
const MILAN_ANSWER = {
  active: {
    key: "eu-milan",
    labelKey: "region.eu_milan",
    providerRegion: "eu-south-1",
    temporary: true,
  },
  paused: PAUSED,
};
const PARIS_ANSWER = {
  active: {
    key: "eu-paris",
    labelKey: "region.eu_paris",
    providerRegion: "eu-west-3",
    temporary: true,
  },
  paused: PAUSED,
};
const REGISTRY_ANSWER = {
  active: { key: "uae", labelKey: "region.uae", providerRegion: "me-central-1", temporary: false },
  paused: [],
};
const view = (answer) => residencyView(answer);
const MILAN = view(MILAN_ANSWER);
const PARIS = view(PARIS_ANSWER);
const REGISTRY = view(REGISTRY_ANSWER);
const DOWN = view(undefined);
const API = { ACADEMORIX_API_URL: "https://api.example.test", ACADEMORIX_APP_ENV: "production" };
/** A fetch that answers `body` with `status`, recording the calls. */
function fakeFetch(body, status = 200) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { impl, calls };
}
/** Words a page must never show as where data is while the API's answer is unknown. */
const GULF_ACTIVE = /Doha|Qatar|United Arab Emirates|\bUAE\b|Bahrain|Saudi|me-central|me-south/;

test("API up with the cell's own region: places as before, no display, no fallback", () => {
  const base = resolvePlaces(map, { residency: REGISTRY, words: en, english: en });
  assert.deepEqual(
    base.map((p) => p.key),
    map.places.map((p) => p.key).filter((k) => k !== "bhr"),
  );
  assert.ok(base.some((p) => p.key === "qa"));
  assert.equal(resolveRegionDisplay({ residency: REGISTRY, words: en, english: en }), null);
  assert.equal(resolveResidencyFallback({ residency: REGISTRY, words: en, english: en }), null);
  // an answer naming an unknown entry is not the server's shape: unknown, so no display either
  const odd = view({ ...MILAN_ANSWER, active: { ...MILAN_ANSWER.active, key: "eu-interim" } });
  assert.deepEqual(odd, { kind: "unknown" });
  assert.equal(resolveRegionDisplay({ residency: odd, words: en, english: en }), null);
});

test("API up, eu-milan active: the running place stands where Doha stood, IT flag and its own pin, no Gulf place", () => {
  const places = resolvePlaces(map, { residency: MILAN, words: en, english: en });
  const keys = places.map((p) => p.key);
  assert.equal(keys.filter((k) => k === "eu-milan").length, 1);
  assert.equal(
    keys.indexOf("eu-milan"),
    map.places.findIndex((p) => p.key === "qa"),
  );
  for (const gone of ["qa", "uae", "ksa", "bhr"]) assert.ok(!keys.includes(gone), gone);
  const milan = places.find((p) => p.key === "eu-milan");
  assert.equal(milan.kind, "stored");
  assert.equal(milan.flag, "IT");
  assert.notEqual(milan.flag, "AE");
  assert.ok(
    milan.geo && milan.geo.x < 700 && milan.geo.y < 260,
    "the pin is in Europe, not the Gulf",
  );
  assert.equal(milan.name, "European Union (Helsinki, Finland)");
  assert.equal(milan.short, "Milan");
  assert.equal(milan.chip, "Active (temporary)");
  assert.equal(milan.code, "eu-south-1");
  assert.equal(milan.where, "European Union (Helsinki, Finland) · eu-south-1");
  assert.doesNotMatch(JSON.stringify(milan), /Doha|Qatar|Google|me-central/);
  // the other places are the document's, unchanged
  for (const k of ["us-ai", "eu-subs", "demo"])
    assert.deepEqual(
      places.find((p) => p.key === k)?.name,
      map.places.find((p) => p.key === k)?.name,
    );
});

test("ACA-3982 wave r6: an answer naming eu-paris (unsigned) is refused: unknown, never Paris", () => {
  assert.deepEqual(PARIS, { kind: "unknown" });
  const paris = resolvePlaces(map, { residency: PARIS, words: en, english: en });
  assert.ok(!paris.some((p) => p.key === "eu-paris" || p.code === "eu-west-3"));
  assert.ok(!paris.some((p) => p.kind === "stored"), "no place is shown as where data is stored");
  assert.equal(resolveRegionDisplay({ residency: PARIS, words: en, english: en }), null);
  const milan = resolvePlaces(map, { residency: MILAN, words: en, english: en });
  assert.ok(!milan.some((p) => p.key === "eu-paris"));
});

test("the owner's display: order, statuses and words in English and Arabic", () => {
  const d = resolveRegionDisplay({ residency: MILAN, words: en, english: en });
  assert.equal(d.title, "Where academy data is hosted");
  assert.deepEqual(
    d.rows.map((r) => [r.key, r.status, r.temporary, r.flag, r.label, r.statusText]),
    [
      [
        "eu-milan",
        "active",
        true,
        "IT",
        "European Union (Helsinki, Finland)",
        "Active (temporary)",
      ],
      ["uae", "paused", false, "AE", "United Arab Emirates", "Paused due to current circumstances"],
      ["bhr", "paused", false, "BH", "Bahrain", "Paused due to current circumstances"],
      ["ksa", "paused", false, "SA", "Saudi Arabia", "Paused due to current circumstances"],
    ],
  );
  const a = resolveRegionDisplay({ residency: MILAN, words: ar, english: en });
  assert.equal(a.rows[0].label, "الاتحاد الأوروبي (هلسنكي، فنلندا)");
  for (const r of a.rows) assert.match(`${r.label} ${r.statusText}`, /[؀-ۿ]/);
  // a language without the namespace yet reads English
  const ru = resolveRegionDisplay({ residency: MILAN, words: null, english: en });
  assert.equal(ru.rows[3].statusText, "Paused due to current circumstances");
});

test("the section reads the view at request time and renders the display, the fallback and the legend from it", () => {
  const src = readFileSync(join(WEB, "src/components/land/sections/trust/sections.tsx"), "utf8");
  assert.match(src, /export async function DataResidency\(/);
  assert.match(src, /const residency = await getResidencyView\(\);/);
  assert.match(src, /const display = resolveRegionDisplay\(words\);/);
  assert.match(src, /const fallback = resolveResidencyFallback\(words\);/);
  assert.match(src, /\{display \? \(/);
  assert.match(src, /\{fallback \? \(/);
  assert.match(src, /const stored = display \? display\.rows\[0\]!\.label : fallback\?\.line;/);
  const hero = readFileSync(join(WEB, "src/components/land/sections/trust/heroes.tsx"), "utf8");
  assert.match(hero, /export async function TrustHero\(/);
  assert.match(hero, /const view = await getResidencyView\(\);/);
});

/* ------------------------------------------------------- wave h3: read at request time */

test("API up: the active region is what the API says (Milan), the display follows it", async () => {
  const { impl, calls } = fakeFetch(MILAN_ANSWER);
  const v = await getResidencyView({ fetchImpl: impl, env: API });
  assert.equal(v.kind, "interim");
  assert.equal(v.active, interimRegion("eu-milan"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/platform/residency");
  // ISR: revalidated every few minutes, never a build-time value; a GET with no visitor header
  assert.equal(calls[0].init.next.revalidate, RESIDENCY_REVALIDATE_SECONDS);
  assert.ok(RESIDENCY_REVALIDATE_SECONDS >= 60 && RESIDENCY_REVALIDATE_SECONDS <= 600);
  assert.equal(calls[0].init.method, undefined);
  assert.deepEqual(Object.keys(calls[0].init.headers), ["accept"]);
  const d = resolveRegionDisplay({ residency: v, words: en, english: en });
  assert.equal(d.rows[0].label, "European Union (Helsinki, Finland)");
  assert.equal(d.rows[0].statusText, "Active (temporary)");
  assert.equal(resolveResidencyFallback({ residency: v, words: en, english: en }), null);
  const places = resolvePlaces(map, { residency: v, words: en, english: en });
  assert.ok(places.some((p) => p.key === "eu-milan" && p.kind === "stored"));
});

test("the fetch runs on Cloudflare Workers: redirect is follow or manual, never error", async () => {
  // workerd (the landing's OpenNext runtime) throws on redirect "error" before any request is made, so
  // the view would always be unknown in production; Node accepts it, so pin the init itself.
  const { impl, calls } = fakeFetch(MILAN_ANSWER);
  await fetchResidencyStatus({ fetchImpl: impl, env: API });
  assert.equal(calls.length, 1);
  assert.ok(["follow", "manual"].includes(calls[0].init.redirect), String(calls[0].init.redirect));
  assert.equal(calls[0].init.redirect, "manual", "a redirect is never followed to another host");
  // a redirect answer (what "manual" hands back) is not ok: the fallback, never a followed answer
  const moved = async () =>
    new Response(null, { status: 302, headers: { location: "https://elsewhere.example.test/" } });
  assert.deepEqual(await getResidencyView({ fetchImpl: moved, env: API }), { kind: "unknown" });
});

test("API up naming Paris (ACA-3982 wave r6, unsigned): refused, the always-true fallback", async () => {
  const v = await getResidencyView({ fetchImpl: fakeFetch(PARIS_ANSWER).impl, env: API });
  assert.deepEqual(v, { kind: "unknown" });
  assert.equal(resolveRegionDisplay({ residency: v, words: en, english: en }), null);
  assert.ok(resolveResidencyFallback({ residency: v, words: en, english: en }));
});

test("API down: the always-true fallback, in English and Arabic, and no Gulf region as active", async () => {
  const failing = [
    async () => {
      throw new TypeError("fetch failed");
    },
    fakeFetch({ code: "unavailable" }, 503).impl,
    fakeFetch({ active: "uae" }).impl,
    fakeFetch({ ...REGISTRY_ANSWER, active: { ...REGISTRY_ANSWER.active, temporary: true } }).impl,
  ];
  for (const impl of failing) {
    const v = await getResidencyView({ fetchImpl: impl, env: API });
    assert.deepEqual(v, { kind: "unknown" });
  }
  // no API configured for a production build: unknown as well, nothing fetched
  const none = fakeFetch(MILAN_ANSWER);
  assert.equal(
    await fetchResidencyStatus({ fetchImpl: none.impl, env: { ACADEMORIX_APP_ENV: "production" } }),
    undefined,
  );
  assert.equal(none.calls.length, 0);

  const f = resolveResidencyFallback({ residency: DOWN, words: en, english: en });
  assert.deepEqual(f, {
    title: "Where academy data is hosted",
    line: "Academy data, including backups, is hosted in one location at a time.",
    status: "See current status",
  });
  const a = resolveResidencyFallback({ residency: DOWN, words: ar, english: en });
  for (const w of [a.line, a.status]) assert.match(w, /[؀-ۿ]/);
  assert.equal(resolveRegionDisplay({ residency: DOWN, words: en, english: en }), null);
  // the map: no registry region and no hosting place, so no Gulf place is where data is
  const places = resolvePlaces(map, { residency: DOWN, words: en, english: en });
  for (const gone of ["qa", "uae", "ksa", "bhr"])
    assert.ok(!places.some((p) => p.key === gone), gone);
  assert.ok(!places.some((p) => p.kind === "stored"), "no place is shown as where data is stored");
  for (const p of places)
    assert.doesNotMatch(`${p.name} ${p.where} ${p.chip ?? ""}`, GULF_ACTIVE, p.key);
  assert.doesNotMatch(JSON.stringify(f), GULF_ACTIVE);
  // the other places are the document's, unchanged
  for (const k of ["us-ai", "eu-subs"])
    assert.deepEqual(
      places.find((p) => p.key === k)?.name,
      map.places.find((p) => p.key === k)?.name,
    );
});

test("no view given (any other caller): the fail-safe unknown, never the Gulf as active", () => {
  assert.ok(resolveResidencyFallback({ words: en, english: en }));
  assert.ok(!resolvePlaces(map, { words: en, english: en }).some((p) => p.kind === "stored"));
});

test("the build-time variable path is gone", () => {
  for (const rel of [
    "src/components/land/sections/trust/places.ts",
    "src/components/land/sections/trust/heroes.tsx",
    "src/components/land/sections/trust/sections.tsx",
    "src/functions/marketing/residency-status.function.ts",
  ])
    assert.doesNotMatch(
      readFileSync(join(WEB, rel), "utf8"),
      /NEXT_PUBLIC_ACADEMORIX_RESIDENCY_INTERIM|RESIDENCY_INTERIM_KEY/,
      rel,
    );
  assert.throws(() =>
    readFileSync(join(WEB, "src/constants/marketing/regions/interim.constant.ts")),
  );
  // the registry answer is the region's own (dataRegion unchanged): the registry hosts the UAE cell
  // in Helsinki, Finland, for now (legal v1.0.5, ACA-3137 wave e1)
  assert.equal(REGISTRY.kind, "registry");
  assert.equal(dataRegion("uae").hosting.country, "IT");
});
