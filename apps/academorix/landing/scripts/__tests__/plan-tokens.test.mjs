/**
 * Guardrail (CTO ruling, ACA-2546): a plan value is never typed into the landing's content. The trial
 * length, a plan's limits and allowances, the number of plans, the card fee, the founding offer's
 * terms and the plan currency are plan-value TOKENS (`{{plan:trial.days}}`,
 * `src/constants/marketing/prices/plan-tokens.constant.ts`) that the content loader fills from the public catalogue,
 * with the plan tables in code as the fallback (`src/constants/marketing/prices/plan-values.constant.ts`), the way a
 * price token is filled. So the Sanity seed carries tokens, never numbers.
 *
 * What this test holds:
 *   1. The grammar: `planValue` writes what `planTokensIn` reads; `PLAN_KEY` takes the documented
 *      keys and refuses anything else.
 *   2. The formats: digits with grouping, an English word ("four") in English only, one decimal for
 *      the fee cards, a code as it is.
 *   3. The resolver: a token the table lacks prints nothing and is reported, never guessed; a value
 *      with no token comes back as the same object.
 *   4. The table: every code value is the plan tables' own (`@academorix/domain` through
 *      `src/functions/marketing/plan-facts.function.ts`), and the public catalogue's values win key by key.
 *   5. Every token in the English documents, the navigation, the site settings and the fifteen
 *      dictionaries has a valid key that the code table fills.
 *   6. Every dictionary entry (Arabic, Russian and the twelve on-demand languages) carries the same
 *      plan values as its English key.
 *   7. No plan value is typed in the English documents (the trial length, the plan count, a card fee,
 *      the founding offer's terms), legal text v1.0 aside (pinned, `apps/academorix/docs/src/internal/policies/legal*`).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const P = "../../src/constants/marketing/prices";
const {
  PLAN_KEY,
  collectPlanTokens,
  formatPlanValue,
  hasPlanToken,
  isPlanKey,
  planTokensIn,
  planValue,
  resolvePlanText,
  resolvePlanValues,
} = await import(`${P}/plan-tokens.constant.ts`);
const { codePlanValues, overlayPlanCatalogue, planValueTable } = await import(
  `${P}/plan-values.constant.ts`
);
const facts = await import("../../src/functions/marketing/plan-facts.function.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const TABLE = codePlanValues();
const en = (text) => resolvePlanText(text, { locale: "en", table: TABLE });

/* ------------------------------------------------------------------------------- grammar */

test("planValue writes what planTokensIn reads, in every format", () => {
  assert.equal(planValue("trial.days"), "{{plan:trial.days}}");
  assert.equal(planValue("plans.count", "Word"), "{{plan:plans.count|Word}}");
  const text = `${planValue("pro.athletes")} athletes, ${planValue("pro.fee_pct", "1dp")}% and ${planValue("plans.count", "word")} plans`;
  assert.deepEqual(
    planTokensIn(text).map((t) => [t.key, t.format]),
    [
      ["pro.athletes", "number"],
      ["pro.fee_pct", "1dp"],
      ["plans.count", "word"],
    ],
  );
  assert.ok(hasPlanToken(text));
  assert.ok(!hasPlanToken("Start a free trial"));
  // A price token is not a plan token, and an unknown format is no token at all.
  assert.deepEqual(planTokensIn("{{price:plan.pro.month}} {{plan:pro.athletes|bold}}"), []);
  assert.deepEqual(
    collectPlanTokens({ a: ["{{plan:trial.days}}"], b: { c: "{{plan:plans.count}}" } }).map(
      (t) => t.key,
    ),
    ["trial.days", "plans.count"],
  );
});

test("PLAN_KEY takes the documented keys and refuses the rest", () => {
  for (const key of [
    "trial.days",
    "trial.reminder_2",
    "plans.count",
    "plans.currency",
    "plans.annual_months",
    "plans.tolerance_pct",
    "starter.athletes",
    "business.staff_logins",
    "enterprise.academies",
    "pro.fee_pct",
    "enterprise.term_months",
    "pro.ai_credits",
    "business.video_hours",
    "addon.payroll.business.included",
    "addon.live_streaming.includes.stream_stored",
    "pack.video_10h.hours",
    "meter.api.requests.per",
    "founding.founding_2026.max_grants",
  ])
    assert.ok(isPlanKey(key), key);
  for (const key of [
    "",
    "trial",
    "trial.weeks",
    "gold.athletes",
    "pro.name",
    "pro.athletes.extra",
    "Pro.athletes",
    "addon.payroll.included",
    "founding.x.list",
    "plan.pro.month",
  ])
    assert.ok(!PLAN_KEY.test(key), key);
});

/* ------------------------------------------------------------------------------- formats */

test("a value prints as digits with grouping, a word in English only, one decimal for fees", () => {
  assert.equal(formatPlanValue(2000, "number", "en"), "2,000");
  assert.equal(formatPlanValue(1.5, "number", "en"), "1.5");
  assert.equal(formatPlanValue(4, "word", "en"), "four");
  assert.equal(formatPlanValue(4, "Word", "en"), "Four");
  // Another language prints the digits (its own words are its translation's business).
  assert.equal(formatPlanValue(4, "Word", "ar"), "4");
  assert.equal(formatPlanValue(4, "word", "de"), "4");
  // Past twelve, or not whole, a word format prints digits.
  assert.equal(formatPlanValue(25, "word", "en"), "25");
  assert.equal(formatPlanValue(2.5, "Word", "en"), "2.5");
  assert.equal(formatPlanValue(1, "1dp", "en"), "1.0");
  assert.equal(formatPlanValue(0.75, "1dp", "en"), "0.75");
  assert.equal(formatPlanValue("AED", "number", "en"), "AED");
});

/* ------------------------------------------------------------------------------ resolver */

test("the resolver fills tokens from the table and never guesses a missing one", () => {
  const table = { "trial.days": 21, "plans.count": 3, "pro.fee_pct": 1 };
  const missing = [];
  const ctx = { locale: "en", table, onMissing: (k) => missing.push(k) };
  assert.equal(
    resolvePlanText("{{plan:plans.count|Word}} plans and a {{plan:trial.days}}-day trial", ctx),
    "Three plans and a 21-day trial",
  );
  assert.equal(resolvePlanText("A fee of {{plan:pro.fee_pct|1dp}}%", ctx), "A fee of 1.0%");
  assert.equal(resolvePlanText("Up to {{plan:pro.athletes}} athletes", ctx), "Up to athletes");
  assert.deepEqual(missing, ["pro.athletes"]);
  // Arabic reads the digits.
  assert.equal(resolvePlanText("{{plan:plans.count|Word}} خطط", { locale: "ar", table }), "3 خطط");
  // Nothing to fill: the same string, the same object.
  const doc = { title: "Plain", list: ["a", "b"] };
  assert.equal(resolvePlanValues(doc, ctx), doc);
  const filled = resolvePlanValues({ ...doc, note: "{{plan:trial.days}} days" }, ctx);
  assert.equal(filled.note, "21 days");
  assert.equal(filled.list, doc.list);
});

/* --------------------------------------------------------------------------------- table */

test("every code value is the plan tables' own", () => {
  assert.equal(TABLE["trial.days"], facts.TRIAL_DAYS);
  // The reminder days are the page's own until the copy follows the domain's trial notices (plan-values.ts).
  assert.deepEqual([TABLE["trial.reminder_1"], TABLE["trial.reminder_2"]], [10, 14]);
  assert.equal(TABLE["plans.count"], facts.ACADEMY_PLAN_IDS.length);
  assert.equal(TABLE["plans.currency"], facts.ACADEMY_PLAN_CURRENCY);
  assert.equal(TABLE["plans.annual_months"], facts.ANNUAL_MONTHS_CHARGED);
  for (const id of facts.ACADEMY_PLAN_IDS) {
    const p = facts.PLAN_CATALOGUE[id];
    assert.equal(TABLE[`${id}.fee_pct`], p.payFeeBps / 100, `${id} fee`);
    assert.equal(TABLE[`${id}.term_months`], p.minimumTermMonths, `${id} term`);
    assert.equal(TABLE[`${id}.tolerance_pct`], p.capacity.athleteTolerancePct, `${id} tolerance`);
    if (p.capacity.branches !== null) assert.equal(TABLE[`${id}.branches`], p.capacity.branches);
    else assert.equal(TABLE[`${id}.branches`], undefined, `${id}: unlimited has no key`);
    assert.equal(TABLE[`${id}.ai_credits`], facts.AI_TOKEN_CREDITS_PER_MONTH[id], `${id} credits`);
  }
  const offer = facts.FOUNDING_OFFER_DEFAULTS;
  const key = facts.FOUNDING_OFFER_KEY;
  assert.equal(TABLE[`founding.${key}.max_grants`], offer.maxGrants);
  assert.equal(TABLE[`founding.${key}.lock_months`], offer.lockMonths);
  assert.equal(TABLE[`founding.${key}.notice_days`], offer.noticeDays);
  // Every key the table holds is one the grammar takes.
  const bad = Object.keys(TABLE).filter((k) => !isPlanKey(k));
  assert.deepEqual(bad, []);
  assert.ok(Object.keys(TABLE).length > 60, `only ${Object.keys(TABLE).length} keys`);
});

test("the public catalogue's values win key by key; a key it lacks keeps the code's", () => {
  const key = facts.FOUNDING_OFFER_KEY;
  const catalogue = {
    trial: { days: 21 },
    plans: [
      {
        id: "pro",
        capacity: {
          athletes: 300,
          athleteTolerancePct: 10,
          academies: 1,
          branches: 3,
          staffLogins: 20,
        },
        allowances: { "ai.credits": 1500 },
        payFeeBps: 100,
        minimumTermMonths: 1,
        annualMonthsCharged: 11,
      },
    ],
    addOns: [{ id: "payroll", perPlan: { business: { kind: "included", quantity: 30 } } }],
    packs: [],
    usage: [],
    foundingOffers: [{ key, maxGrants: 10, lockMonths: 6, noticeDays: 7 }],
  };
  const t = overlayPlanCatalogue(TABLE, catalogue);
  assert.equal(t["trial.days"], 21);
  assert.equal(t["plans.count"], 1);
  assert.equal(t["pro.athletes"], 300);
  assert.equal(t["pro.branches"], 3);
  assert.equal(t["pro.fee_pct"], 1);
  assert.equal(t["pro.ai_credits"], 1500);
  assert.equal(t["plans.annual_months"], 11);
  assert.equal(t["addon.payroll.business.included"], 30);
  assert.equal(t[`founding.${key}.lock_months`], 6);
  // Not in the catalogue: the code's value stays.
  assert.equal(t["starter.athletes"], TABLE["starter.athletes"]);
  assert.equal(t["plans.currency"], TABLE["plans.currency"]);
  // No catalogue: the code table as it is.
  assert.deepEqual(planValueTable(null), TABLE);
  assert.equal(overlayPlanCatalogue(TABLE, null), TABLE);
});

/* ----------------------------------------------------------------------- shipped content */

const ENGLISH = [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .map((d) => [`${d._type}:${d.slug}`, d]),
  ["navigation", LOCAL_NAVIGATION],
  ["siteSettings", LOCAL_SITE_SETTINGS],
];
const ASSETS = readdirSync(join(WEB, "public/i18n"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => [f, JSON.parse(readFileSync(join(WEB, "public/i18n", f), "utf8")).strings]);
const DICTIONARIES = [["ar", AR.strings], ["ru", RU.strings], ...ASSETS];

test("every plan token in the content has a valid key that the code table fills", () => {
  const bad = [];
  let count = 0;
  const check = (where, tokens) => {
    for (const t of tokens) {
      count++;
      if (!isPlanKey(t.key)) bad.push(`${where}: invalid key ${t.raw}`);
      else if (TABLE[t.key] === undefined) bad.push(`${where}: no value for ${t.raw}`);
    }
  };
  for (const [where, doc] of ENGLISH) check(where, collectPlanTokens(doc));
  for (const [name, dict] of DICTIONARIES) check(name, collectPlanTokens(Object.values(dict)));
  assert.deepEqual(bad, []);
  assert.ok(count > 200, `only ${count} plan tokens: the documents should carry them`);
  // A "{{plan:" that is not a token (a typo, an unknown format) is never left in a string.
  for (const [where, doc] of ENGLISH)
    for (const text of collectStrings(doc))
      assert.equal(
        (text.match(/\{\{plan:/g) ?? []).length,
        planTokensIn(text).length,
        `${where}: a malformed plan token: ${text.slice(0, 90)}`,
      );
});

function collectStrings(value, into = []) {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, into);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) collectStrings(v, into);
  return into;
}

const keysOf = (text) =>
  planTokensIn(text)
    .map((t) => t.key)
    .sort()
    .join("|");

test("every dictionary entry carries the same plan values as its English key", () => {
  const bad = [];
  for (const [name, dict] of DICTIONARIES)
    for (const [key, value] of Object.entries(dict))
      if (keysOf(key) !== keysOf(value))
        bad.push(`${name}: ${key.slice(0, 70)} => ${value.slice(0, 70)}`);
  assert.deepEqual(bad, []);
});

test("every English string with a plan token has its translation in Arabic and Russian", () => {
  const missing = [];
  const seen = new Set();
  for (const [, doc] of ENGLISH)
    for (const text of collectStrings(doc)) {
      if (!hasPlanToken(text) || seen.has(text)) continue;
      seen.add(text);
      // A string of tokens and figures alone needs no translation ("{{plan:pro.storage_gb}} GB").
      if (!/\p{L}{2,}/u.test(text.replace(/\{\{[^}]*\}\}/g, "").replace(/\bGB\b/g, ""))) continue;
      for (const [name, dict] of [
        ["ar", AR.strings],
        ["ru", RU.strings],
      ])
        if (dict[text] === undefined) missing.push(`${name}: ${text.slice(0, 90)}`);
    }
  assert.deepEqual(missing, []);
});

/* ------------------------------------------------------------------------ nothing typed */

const WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

test("no plan value is typed in the English documents", () => {
  const offer = facts.FOUNDING_OFFER_DEFAULTS;
  const count = facts.ACADEMY_PLAN_IDS.length;
  const fees = [
    ...new Set(facts.ACADEMY_PLAN_IDS.map((id) => facts.PLAN_CATALOGUE[id].payFeeBps / 100)),
  ];
  const rules = [
    ["the trial length", new RegExp(`\\b${facts.TRIAL_DAYS}[- ]days?\\b`, "i")],
    ["the plan count", new RegExp(`\\b(${count}|${WORDS[count]}) plans\\b`, "i")],
    [
      "a card fee",
      new RegExp(
        `\\bfee\\b[^.]*?\\b(${fees.map((f) => String(f).replace(".", "\\.")).join("|")})%`,
        "i",
      ),
    ],
    [
      "the founding months",
      new RegExp(`\\b(${offer.lockMonths}|${WORDS[offer.lockMonths]}) months free\\b`, "i"),
    ],
    ["the founding places", new RegExp(`\\bfirst (${offer.maxGrants}) academies\\b`, "i")],
  ];
  const typed = [];
  for (const [where, doc] of ENGLISH) {
    // Legal text v1.0 is pinned and stays as published (`scripts/__tests__/legal-v1.test.mjs`).
    if (where.startsWith("legal")) continue;
    for (const text of collectStrings(doc))
      for (const [what, re] of rules)
        if (re.test(text)) typed.push(`${where}: ${what}: ${text.slice(0, 100)}`);
  }
  assert.deepEqual(typed, []);
  // The rules catch what they guard: a planted sentence fails each of them.
  const planted = [
    `Start a ${facts.TRIAL_DAYS}-day free trial`,
    `${WORDS[count]} plans, sized to you`,
    `A card fee of ${fees[0]}% on family payments`,
    `${offer.lockMonths} months free on Pro`,
    `Be one of our first ${offer.maxGrants} academies`,
  ];
  rules.forEach(([what, re], i) =>
    assert.ok(re.test(planted[i]), `${what} rule misses ${planted[i]}`),
  );
  // And the tokens print the same sentence.
  assert.equal(en(`Start a ${planValue("trial.days")}-day free trial`), planted[0]);
});
