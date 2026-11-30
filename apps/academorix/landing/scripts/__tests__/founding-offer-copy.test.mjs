/**
 * Guardrail (ACA-2135, owner 23 Nov 2026, "Founding offer as an Ops setting"): no public copy still
 * sells the old founding offer ("Pro at AED 249 a month, locked for 12 months, invitations close
 * 31 December 2026"). The offer is now free months on Pro, automatic for the first academies to
 * sign up and with no card (scope of 23 Nov afternoon), then the list price with a card asked for
 * before the first charge; no founding price, no saving, no closing date, not invite-only.
 *
 * Reads the files as text (no TypeScript is imported), comments left out:
 *   - the landing's content and dictionaries (`lib/marketing/content/**`);
 *   - the generated Arabic and Russian dictionary assets (`public/i18n/{ar,ru}.json`, when built);
 *   - the shared catalogues `packages/figentra/i18n/assets/lang/{en,ar,ru}.json` (operator console keys
 *     `ops.*` are left out: Ops may set a paid price during the offer, and those labels name it);
 *   - the emails (`packages/academorix/emails/src/**`).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = resolve(WEB, "..", "..", "..");

/** What the old offer said. Each pattern is matched against one string (a line or a JSON value). */
const OLD_OFFER = [
  ["the old closing date", /31 December 2026|31 декабря 2026|31 ديسمبر 2026/],
  ["the removed field", /\bgrantableUntil\b/],
  [
    "a founding price",
    /founding price|السعر التأسيسي|بسعر تأسيسي|цен[аеуы] (?:основател|для первых академий)/i,
  ],
  [
    "a price locked for a number of months",
    /\b(?:locked|lock|fixed) for (?:\d+|\{months\}) months|price (?:locked|stays the same) for|stays the same for (?:\d+|\{months\}) months/i,
  ],
];

/** "249" (or 249.00) as an amount, beside founding / offer words in the same string. */
const OLD_AMOUNT = /(?<![\d.,])249(?:[.,]00)?(?![\d,])/;
const FOUNDING_WORDS =
  /found|offer|invitation|for (?:\d+|\{months\}) months|تأسيس|المؤسس|بدعوة|основател|первых академий|по приглашению/i;

const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

function walk(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" ? [] : walk(p, ext);
    return ext.test(f) ? [p] : [];
  });
}

/** [where, text] for every line of a source file, comments left out. */
const sourceStrings = (file) =>
  stripComments(readFileSync(file, "utf8"))
    .split("\n")
    .map((line, i) => [`${relative(ROOT, file)}:${i + 1}`, line]);

/** [where, text] for every string value of a JSON file (`skipKey` leaves keys out). */
function jsonStrings(file, skipKey = () => false) {
  const out = [];
  const visit = (v, path) => {
    if (typeof v === "string") out.push([`${relative(ROOT, file)} ${path}`, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) if (!skipKey(k)) visit(x, path ? `${path}.${k}` : k);
  };
  visit(JSON.parse(readFileSync(file, "utf8")), "");
  return out;
}

function offending(strings) {
  const bad = [];
  for (const [where, text] of strings) {
    for (const [what, re] of OLD_OFFER)
      if (re.test(text)) bad.push(`${where}: ${what}: ${text.trim().slice(0, 120)}`);
    if (OLD_AMOUNT.test(text) && FOUNDING_WORDS.test(text))
      bad.push(`${where}: 249 beside founding words: ${text.trim().slice(0, 120)}`);
  }
  return bad;
}

test("the landing's content and dictionaries do not sell the old founding offer", () => {
  const files = walk(join(WEB, "src", "constants", "marketing", "content"), /\.(ts|tsx)$/);
  assert.ok(files.length > 20, `only ${files.length} content files read`);
  assert.deepEqual(offending(files.flatMap(sourceStrings)), []);
});

test("the Arabic and Russian dictionary assets do not sell the old founding offer", (t) => {
  const files = ["ar", "ru"]
    .map((l) => join(WEB, "public", "i18n", `${l}.json`))
    .filter((f) => existsSync(f));
  if (!files.length) return t.skip("run scripts/gen-dictionary-assets.mjs first");
  assert.deepEqual(offending(files.flatMap((f) => jsonStrings(f))), []);
});

test("the shared locale catalogues do not sell the old founding offer (operator keys aside)", (t) => {
  const files = ["en", "ar", "ru"]
    .map((l) => join(ROOT, "packages", "figentra", "i18n", "assets", "lang", `${l}.json`))
    .filter((f) => existsSync(f));
  if (!files.length) return t.skip("no locale catalogues");
  // A catalogue is flat ("ops.invites.offer.labelPaid"); a nested one is walked key by key.
  const strings = files.flatMap((f) => jsonStrings(f, (k) => k === "ops" || k.startsWith("ops.")));
  // The settings screen shows "31 December 2026" as a sample of a date format: not the offer.
  const notDateSample = strings.filter(([where]) => !/setting\.option\.dateFormat\./.test(where));
  assert.deepEqual(offending(notDateSample), []);
});

test("the emails do not sell the old founding offer", (t) => {
  const files = walk(join(ROOT, "packages", "academorix", "emails", "src"), /\.(ts|tsx)$/).filter(
    (f) => !/\.test\.tsx?$/.test(f),
  );
  if (!files.length) return t.skip("no email sources");
  assert.deepEqual(offending(files.flatMap(sourceStrings)), []);
});

/*
 * T18 of the Legal Framework v2.2 record: the website offer and the plan screens match the approved
 * founding offer (12 months of Pro free) in every language, not only in English, Arabic and Russian.
 */
test("T18: no language dictionary asset keeps an entry for the old founding offer, used or not", () => {
  const dir = join(WEB, "public", "i18n");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 14, `only ${files.length} dictionaries read`);
  // The keys are the English strings: a dead entry for the old offer is removed, not kept.
  const keys = files.flatMap((f) =>
    Object.keys(JSON.parse(readFileSync(join(dir, f), "utf8")).strings).map((k) => [
      `public/i18n/${f} key`,
      k,
    ]),
  );
  assert.deepEqual(offending(keys), []);
});

test("T18: every locale catalogue's founding offer drops the old price and closing date", () => {
  const dir = join(ROOT, "packages", "figentra", "i18n", "assets", "lang");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith("oversight"));
  assert.ok(files.length >= 15, `only ${files.length} catalogues read`);
  const bad = [];
  for (const f of files) {
    const cat = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const [k, v] of Object.entries(cat)) {
      if (!/^auth\.(offer|slide)\.founding\./.test(k) || typeof v !== "string") continue;
      // Latin digits in every language: the old amount (249) or the old closing year (2026).
      if (/(?<![\d.,])249(?![\d,])|2026/.test(v)) bad.push(`${f} ${k}: ${v.slice(0, 100)}`);
    }
    const headline = cat["auth.offer.founding.headline"];
    if (headline !== undefined) assert.match(headline, /12/, `${f}: the free months`);
  }
  assert.deepEqual(bad, []);
});

test("the patterns catch the old offer and pass the new one", () => {
  const old = [
    "Pro at AED 249.00 a month for 12 months, by invitation.",
    "Invitations close on 31 December 2026, UAE time",
    "Be one of our first 10 academies: Pro at a founding price for 12 months",
    "Price locked for {months} months, then list price with 30 days' notice",
    "List price AED 449.00. Locked for 12 months, no VAT charged.",
  ];
  for (const text of old) assert.ok(offending([["x", text]]).length > 0, text);
  const fine = [
    "12 months free on Pro for up to 10 founding academies, by invitation.",
    "Then the Pro list price, with 30 days' notice before the first charge.",
    "Starter from AED 249.00 a month",
    "commit 3f249ab, a plan at 2,490 a year",
    "Nothing charged for 12 months",
  ];
  for (const text of fine) assert.deepEqual(offending([["x", text]]), [], text);
});

/*
 * ACA-2135, scope of 23 Nov afternoon: founding is automatic while places remain and needs no card
 * at the start, so the founding copy never says "by invitation only" or "add a card when you
 * subscribe" any more. Sign-up's own invitation-only state is an Ops setting (the site then shows
 * "Book a demo", scripts/__tests__/signup-gate.test.mjs), never the offer's rule.
 */
const INVITE_ONLY_FOUNDING = [
  [
    "invitation-only founding",
    /by invitation only|join by invitation|founding academies, by invitation|بدعوة فقط|только по приглашению/i,
  ],
  [
    "a card at the start of the founding offer",
    /add a card when you subscribe|تضيف بطاقة عند|добавляете карту при подписке/i,
  ],
];

test("ACA-2135: the founding pages and their dictionaries do not sell an invitation-only, card-first offer", () => {
  const M = join(WEB, "src", "functions", "marketing");
  const K = join(WEB, "src", "constants", "marketing");
  const files = [
    join(K, "content", "docs", "land", "founding.constant.ts"),
    join(K, "content", "docs", "land", "pricing.constant.ts"),
    join(M, "product-bar.function.ts"),
    ...["ar", "ru"].flatMap((l) =>
      ["founding", "pricing", "shell"].map((f) =>
        join(K, "content", l, "land", `${f}.constant.ts`),
      ),
    ),
  ].filter((f) => existsSync(f));
  assert.ok(files.length >= 9, `only ${files.length} files read`);
  const bad = files
    .flatMap(sourceStrings)
    .flatMap(([where, text]) =>
      INVITE_ONLY_FOUNDING.filter(([, re]) => re.test(text)).map(
        ([what]) => `${where}: ${what}: ${text.trim().slice(0, 120)}`,
      ),
    );
  assert.deepEqual(bad, []);
});
