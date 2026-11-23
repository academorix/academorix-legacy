/**
 * Guardrail (ACA-2135, owner 23 Nov 2026, "Founding offer as an Ops setting"): no public copy still
 * sells the old founding offer ("Pro at AED 249 a month, locked for 12 months, invitations close
 * 31 December 2026"). The offer is now free months on Pro, by invitation, then the list price with
 * notice before the first charge; no founding price, no saving, no closing date.
 *
 * Reads the files as text (no TypeScript is imported), comments left out:
 *   - the landing's content and dictionaries (`lib/marketing/content/**`);
 *   - the generated Arabic and Russian dictionary assets (`public/i18n/{ar,ru}.json`, when built);
 *   - the shared catalogues `packages/figentra/i18n/locales/{en,ar,ru}.json` (operator console keys
 *     `ops.*` are left out: Ops may set a paid price during the offer, and those labels name it);
 *   - the emails (`packages/academorix/emails/src/**`).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(WEB, "..", "..");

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
  const files = walk(join(WEB, "lib", "marketing", "content"), /\.(ts|tsx)$/);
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
    .map((l) => join(ROOT, "packages", "figentra", "i18n", "locales", `${l}.json`))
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
