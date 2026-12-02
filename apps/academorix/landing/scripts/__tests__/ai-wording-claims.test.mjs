/**
 * Guardrail (ACA-2817, CTO settlements of 29 Nov 2026): the website states where Academorix AI runs,
 * that it is on from day one, what an athlete under 18 gets, and which case each deletion number
 * covers, in one wording, and the old variants fail. It extends the data-hosting claims guards
 * (`data-location-copy.test.mjs`, `hosting-claims.test.mjs`, `ireland-claims.test.mjs`) to the AI
 * wording, and reads source text only, so it runs without the workspace install.
 *
 * The one wording is `AI_PROCESSING` (`src/constants/marketing/content/ai-processing.constant.ts`):
 *
 *   - where: "Academorix AI requests are processed in the United States or the European Union, and
 *     are not used to train models." (27 Nov decision, Legal Framework v2.2; never "Anthropic in the
 *     United States" alone, never "the one exception" for one provider's country, never Ireland);
 *   - on from day one, one switch turns it off; a child's data only with the academy's switch on and
 *     the guardian's yes (25 Nov "AI day 1, all on", reconfirmed 28 Nov);
 *   - under 18: no age gate; the /ai consent wording ("An athlete under 18 gets no Assistant of their
 *     own. Coaches and guardians may still use it, with the family's yes.") on /safety and home;
 *   - deletion: a person's account is erased within 30 days; an academy that leaves exports in days
 *     1 to 30, is archived in days 31 to 90 and deleted by day 90.
 *
 * Held here:
 *
 *   1. no English source the site serves (`content/docs`, the content modules, legal files aside)
 *      carries an old variant (`OLD_VARIANTS`);
 *   2. no Arabic or Russian dictionary part of the 2026-11 redesign (`content/ar/land`,
 *      `content/ru/land`) keeps an entry whose English is an old variant (a dead entry is removed);
 *   3. no entry of the fourteen `public/i18n` dictionaries does either, by its English key, except a
 *      key a pre-redesign dictionary (`content/ar/*.ts`, `content/ru/*.ts`, outside `land/`) or a
 *      legal file still carries (`EXEMPT_SOURCES`): the site's English no longer says those (test 1),
 *      and legal text changes only through a signed legal version (ACA-2753);
 *   4. the pages build their sentences from `AI_PROCESSING`, and the wording itself names both
 *      places and no single provider's country;
 *   5. the guard fails on each old variant planted in a sentence.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONTENT = join(WEB, "src", "constants", "marketing", "content");
const { AI_PROCESSING } = await import(join(CONTENT, "ai-processing.constant.ts"));

/** The old variants, each with why it is wrong (ACA-2817 items 1, 2, 3 and 6). */
export const OLD_VARIANTS = [
  [
    /\bby Anthropic in the United States\b/,
    "item 1: AI processing named as Anthropic in the US only",
  ],
  [/Anthropic's Claude API in the United States/, "item 1: AI processing named as the US only"],
  [/with one exception for AI processing/, "item 1: one provider's country as the one exception"],
  [/Processing runs in the US or EU\b/, "item 1: the short form of the one sentence"],
  [
    /\bturns (?:the Assistant|AI|Academorix AI) on\b/,
    "item 2: AI off until an academy turns it on",
  ],
  [/\bturns on AI features\b/, "item 2: AI off until an academy turns it on"],
  [
    /\b(?:when an academy|if your academy) turns it on\b/,
    "item 2: AI off until an academy turns it on",
  ],
  [/\bOff until an owner or admin\b/, "item 2: AI off until an owner or admin switches it on"],
  [/\bswitches it on for the academy\b/, "item 2: AI off until an owner or admin switches it on"],
  [/\bnever used for an athlete under 18\b/, "item 3: an age gate (there is none)"],
  [/\bnever for athletes under 18\b/, "item 3: an age gate (there is none)"],
  [/^Close it and receive an erasure certificate/, "item 6: closing without the academy's days"],
  [/^Delete your account whenever you decide$/, "item 6: deletion without its 30 days"],
  [/^Export your data or delete your account$/, "item 6: deletion without its 30 days"],
];

/** The old variant `text` holds, as "why: match", or null. */
export function oldVariantIn(text) {
  for (const [re, why] of OLD_VARIANTS) {
    const m = text.match(re);
    if (m) return `${why}: "${m[0]}"`;
  }
  return null;
}

/** The string literals of a source file (double-quoted and template), unescaped enough to match. */
export function literalsOf(source) {
  const out = [];
  const re = /"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  for (const m of source.matchAll(re)) out.push((m[1] ?? m[2]).replace(/\\(["'`\\])/g, "$1"));
  return out;
}

const tsFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return name.endsWith(".ts") ? [path] : [];
  });

/** Legal text is not marketing copy: it changes only through a signed legal version (ACA-2753). */
const isLegalFile = (path) => /(?:^|\/)legal[^/]*\.ts$/.test(path);

function findIn(files) {
  const found = [];
  for (const f of files)
    for (const s of literalsOf(readFileSync(f, "utf8"))) {
      const v = oldVariantIn(s);
      if (v) found.push(`${relative(WEB, f)}: ${v}`);
    }
  return found;
}

test("no English source the site serves carries an old AI or deletion variant", () => {
  const files = [
    ...tsFiles(join(CONTENT, "docs")),
    ...readdirSync(CONTENT)
      .filter((n) => n.endsWith(".ts"))
      .map((n) => join(CONTENT, n)),
  ].filter((f) => !isLegalFile(f) && !f.endsWith(".generated.ts"));
  assert.ok(files.length > 20, `${files.length} English content files read`);
  assert.deepEqual(findIn(files), []);
});

test("no Arabic or Russian dictionary part keeps an old variant's entry", () => {
  const files = ["ar", "ru"].flatMap((l) => tsFiles(join(CONTENT, l, "land")));
  assert.ok(files.length > 20, `${files.length} dictionary parts read`);
  assert.deepEqual(findIn(files), []);
});

/** Sources whose keys a language file may still carry: the pre-redesign dictionaries and the legal files. */
const EXEMPT_SOURCES = ["ar", "ru"].flatMap((l) =>
  readdirSync(join(CONTENT, l))
    .filter((n) => n.endsWith(".ts") && n !== "index.ts")
    .map((n) => readFileSync(join(CONTENT, l, n), "utf8")),
);
const exempt = (key) =>
  EXEMPT_SOURCES.some((src) => src.includes(JSON.stringify(key).slice(1, -1)));

test("no language file keeps an old variant's entry, by its English key", () => {
  const dir = join(WEB, "public", "i18n");
  const files = readdirSync(dir).filter((n) => n.endsWith(".json"));
  assert.equal(files.length, 14, "the fourteen language files");
  const found = [];
  for (const name of files) {
    const { strings } = JSON.parse(readFileSync(join(dir, name), "utf8"));
    for (const key of Object.keys(strings)) {
      const v = oldVariantIn(key);
      if (v && !exempt(key)) found.push(`${name}: ${v}`);
    }
  }
  assert.deepEqual(found, []);
});

test("the one wording names both places, no single provider's country, and no Ireland", () => {
  const { en } = AI_PROCESSING;
  assert.match(en.where, /the United States or the European Union/);
  assert.doesNotMatch(en.where, /Anthropic|Bedrock|Ireland|exception/);
  assert.match(en.onFromDayOne, /on from day one/);
  assert.match(en.childConsent, /guardian/);
  assert.match(en.under18, /^An athlete under 18 gets no Assistant of their own\./);
  for (const lang of ["ar", "ru"])
    for (const field of Object.keys(en))
      assert.ok(AI_PROCESSING[lang][field]?.length > 0, `${lang}.${field}`);
  assert.equal(oldVariantIn(en.where), null);
});

test("the pages build their sentences from the one wording", () => {
  const src = (area) => readFileSync(join(CONTENT, "docs", "land", `${area}.constant.ts`), "utf8");
  for (const area of ["ai", "trust", "safety", "roles"])
    assert.match(src(area), /\$\{AI_EN\.where\}/, `${area}: the where sentence`);
  for (const area of ["ai", "safety", "home"])
    assert.match(src(area), /AI_EN\.under18/, `${area}: the under-18 wording`);
  assert.match(src("trust"), /AI_EN\.onFromDayOne/, "trust: on from day one");
  assert.match(
    src("trust"),
    /export in days 1 to 30[^"]*archived in days 31 to 90[^"]*deleted by day 90/,
  );
  assert.match(src("tours-grow"), /erased within 30 days/);
  assert.match(src("roles"), /erased within 30 days/);
});

test("the guard catches every old variant, planted in a sentence", () => {
  const planted = [
    "AI requests processed by Anthropic in the United States, the one exception",
    "If your academy turns on AI features, the questions are processed by Anthropic's Claude API in the United States.",
    "Hosted in Doha, Qatar, with one exception for AI processing",
    "AI is on from day one. Processing runs in the US or EU, and is not used to train models.",
    "Assistant questions leave Qatar only if your academy turns the Assistant on",
    "Only when an academy turns AI on. Off until an owner or admin switches it on",
    "The Assistant, when an academy turns it on",
    "An owner or admin reads a short notice and switches it on for the academy.",
    "Academorix AI is never used for an athlete under 18.",
    "Only for a child whose guardian said yes, never for athletes under 18",
    "Close it and receive an erasure certificate once the retention periods end.",
    "Delete your account whenever you decide",
    "Export your data or delete your account",
  ];
  for (const s of planted) assert.ok(oldVariantIn(s), s);
  for (const s of Object.values(AI_PROCESSING.en)) assert.equal(oldVariantIn(s), null, s);
  assert.equal(
    oldVariantIn("Delete your account whenever you decide, and it is erased within 30 days"),
    null,
  );
});
