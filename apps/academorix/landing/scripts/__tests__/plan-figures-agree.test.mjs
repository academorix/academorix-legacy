/**
 * Guardrail (ACA-804, CTO ruling 2 Dec 2026: "keep 2,000 and 6,000 AI credits, the figures the code and
 * the pricing sheet already use; the outdated proposal document is corrected, not the code"): the three
 * places a customer or a salesperson reads a plan's AI credits show the same numbers, and the Planner
 * (included on every plan from Starter up, with no price, ACA-1334) reads the same in all three.
 *
 * The three:
 *   1. The pricing page: the plan-value table every `{{plan:<id>.ai_credits}}` token in the page content
 *      is filled from (`src/constants/marketing/prices/plan-values.constant.ts`), the "AI credits" cell of the plan cards,
 *      and the literal sentences the Arabic and Russian dictionaries carry for the AI page.
 *   2. The pricing sheet (`apps/academorix/docs/src/internal/product/sales/pricing-sheet.md`), the table row the
 *      salespeople quote.
 *   3. The plan settings defaults: the plan allowance tables in `@academorix/domain`
 *      (`AI_TOKEN_CREDITS_PER_MONTH`, `aiTokenCreditAllowance`, the catalogue's `ai.credits` allowance), which the
 *      console, billing and the AI service read, plus the figures the AI service's own guides state.
 *
 * What this test holds:
 *   1. Per plan, the credits are equal across the three, and are the figures the owner decided (D3,
 *      15 Nov 2026): 500 / 1,000 / 2,000 / 6,000. A guide that says 3,000 / 10,000 for the current price book
 *      (the figures the old proposal and the 12 Nov amendment used) fails here.
 *   2. A subscription pinned before price-book version 4 still keeps 3,000 / 10,000 (the history is the
 *      code's; this test never touches it).
 *   3. The Planner is `included` with no amount on every plan from Starter up, in the add-on table, the
 *      catalogue's included list and `addOnPriceLine` (the pricing page's price-line rule): no price key,
 *      no price line, and the pricing sheet never prices it.
 *
 * No network, no browser. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = resolve(WEB, "..", "..", "..");
const P = "../../src/constants/marketing/prices";
const facts = await import("../../src/functions/marketing/plan-facts.function.ts");
const domain = await import("@academorix/domain");
const { codePlanValues } = await import(`${P}/plan-values.constant.ts`);
const { codePriceTable } = await import(`${P}/book.constant.ts`);
const { addOnPriceLine, STORE_ADD_ON_IDS } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");

const PLANS = ["starter", "pro", "business", "enterprise"];
/** The owner's figures (D3, 15 Nov 2026; kept by the CTO on 2 Dec 2026). The one place they are typed in tests. */
const DECIDED = { starter: 500, pro: 1_000, business: 2_000, enterprise: 6_000 };

const read = (path) => readFileSync(path, "utf8");
const num = (text) => Number(String(text).replace(/[,\s]/g, ""));
const flat = (text) => text.replace(/\s+/g, " ");

/* ------------------------------------------------------------------------------ the sources */

/** The pricing page's figures: the plan-value table (what the `{{plan:<id>.ai_credits}}` tokens print). */
function pricingPage() {
  const table = codePlanValues();
  return Object.fromEntries(PLANS.map((id) => [id, table[`${id}.ai_credits`]]));
}

/** The pricing sheet's figures: the "AI (Sidekick) credits a month" row, by the column header. */
function pricingSheet() {
  const sheet = read(
    join(REPO, "apps/academorix/docs/src/internal/product/sales/pricing-sheet.md"),
  );
  const rows = sheet.split("\n").filter((l) => l.startsWith("|"));
  const cells = (row) =>
    row
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
  const header = rows
    .map(cells)
    .find((c) => c[0] === "" && /Starter/.test(c[1] ?? "") && /Enterprise/.test(c.at(-1) ?? ""));
  assert.ok(header, "the pricing sheet's plan table has no header row");
  const row = rows.map(cells).find((c) => (c[0] ?? "").startsWith("AI (Sidekick) credits a month"));
  assert.ok(row, "the pricing sheet has no 'AI (Sidekick) credits a month' row");
  const out = {};
  for (const id of PLANS) {
    const at = header.findIndex((h) => h.toLowerCase().startsWith(id));
    assert.ok(at > 0, `the pricing sheet header has no ${id} column`);
    out[id] = num(row[at]);
  }
  return out;
}

/** The plan settings defaults: the domain's allowance tables and the catalogue's `ai.credits` allowance. */
function planDefaults() {
  const out = {};
  for (const id of PLANS) {
    const table = domain.AI_TOKEN_CREDITS_PER_MONTH[id];
    assert.equal(domain.aiTokenCreditAllowance(id, "active"), table, `${id}: allowance function`);
    assert.equal(domain.PLAN_CATALOGUE[id].allowances["ai.credits"], table, `${id}: catalogue`);
    out[id] = table;
  }
  return out;
}

/* --------------------------------------------------------------------------------- credits */

test("the three places show the same AI credits per plan, and they are the decided figures", () => {
  const page = pricingPage();
  const sheet = pricingSheet();
  const defaults = planDefaults();
  for (const id of PLANS) {
    assert.equal(page[id], defaults[id], `${id}: pricing page vs plan settings defaults`);
    assert.equal(sheet[id], defaults[id], `${id}: pricing sheet vs plan settings defaults`);
    assert.equal(sheet[id], page[id], `${id}: pricing sheet vs pricing page`);
    assert.equal(defaults[id], DECIDED[id], `${id}: the figure the owner decided`);
  }
});

test("the pricing page's plan cards read their AI credits from the same table", () => {
  const cards = read(join(WEB, "src/components/land/sections/pricing/plan-cards.tsx"));
  const cell = cards.match(/case "aiCredits":\s*return ([^;]+);/);
  assert.ok(cell, "plan-cards.tsx has no aiCredits cell");
  assert.match(cell[1], /AI_TOKEN_CREDITS_PER_MONTH\[plan\.id\]/);
  // The landing's door re-exports the domain's table itself (no copy typed in the door).
  assert.equal(facts.AI_TOKEN_CREDITS_PER_MONTH, domain.AI_TOKEN_CREDITS_PER_MONTH);
});

test("every literal 'Sidekick credits: Starter .., Pro ..' sentence of the landing dictionaries says the same figures", () => {
  const files = [
    join(WEB, "src/constants/marketing/content/ar/ai.constant.ts"),
    join(WEB, "src/constants/marketing/content/ru/ai.constant.ts"),
    ...readdirSync(join(WEB, "public/i18n"))
      .filter((n) => n.endsWith(".json"))
      .map((n) => join(WEB, "public/i18n", n)),
  ];
  const re =
    /Sidekick credits: Starter ([\d,]+), Pro ([\d,]+), Business ([\d,]+) and Enterprise ([\d,]+)/g;
  let found = 0;
  for (const file of files) {
    for (const m of read(file).matchAll(re)) {
      found += 1;
      PLANS.forEach((id, i) =>
        assert.equal(num(m[i + 1]), DECIDED[id], `${file}: ${id} credits in "${m[0]}"`),
      );
    }
  }
  assert.ok(found >= 2, `only ${found} sentences found: the pattern no longer reads the files`);
});

test("the AI service's guides and the credits ADR state the decided plan figures, not the old proposal's", () => {
  const docs = [
    "services/platform/ai/AGENTS.md",
    "services/platform/ai/README.md",
    "apps/academorix/docs/src/internal/adr/0038-ai-credits-ledger.md",
  ];
  const re =
    /trial 300, Starter 500, Pro 1,000, Business ([\d,]+), Enterprise ([\d,]+)|Starter 500, Pro 1,000, Business ([\d,]+), Enterprise ([\d,]+)/;
  for (const path of docs) {
    const m = flat(read(join(REPO, path))).match(re);
    assert.ok(m, `${path} does not state the per-plan Sidekick credits`);
    const [business, enterprise] = m[1] ? [m[1], m[2]] : [m[3], m[4]];
    assert.equal(num(business), DECIDED.business, `${path}: Business`);
    assert.equal(num(enterprise), DECIDED.enterprise, `${path}: Enterprise`);
  }
});

test("a subscription pinned before price-book version 4 keeps its own figures (history is not rewritten)", () => {
  assert.equal(domain.aiTokenCreditAllowance("business", "active", 3), 3_000);
  assert.equal(domain.aiTokenCreditAllowance("enterprise", "active", 3), 10_000);
  assert.equal(domain.aiTokenCreditAllowance("business", "active", 4), DECIDED.business);
});

/* ---------------------------------------------------------------------------------- Planner */

test("the Planner is included with no price on every plan, the same in the three places", () => {
  // Plan settings defaults: the add-on table, the catalogue's included list.
  const planner = domain.ADD_ONS.planner;
  assert.ok(planner, "the add-on table has no planner");
  for (const id of PLANS) {
    assert.deepEqual(planner.perPlan[id], { kind: "included" }, `${id}: add-on table`);
    assert.ok(domain.includedAddOns(id).includes("planner"), `${id}: included list`);
    assert.ok(domain.PLAN_CATALOGUE[id].includedAddOns.includes("planner"), `${id}: catalogue`);
  }
  // Pricing page: no price line, no price key, and it is not a shelf of the add-on store.
  for (const id of PLANS) assert.equal(addOnPriceLine("planner", id), null, `${id}: price line`);
  const keys = [...Object.keys(codePlanValues()), ...Object.keys(codePriceTable())];
  assert.deepEqual(
    keys.filter((k) => /planner/i.test(k)),
    [],
    "a price or plan-value key exists for the Planner",
  );
  assert.ok(!STORE_ADD_ON_IDS.includes("planner"), "the Planner is sold as a store add-on");
  // Pricing sheet: it says the Planner is part of every plan, and puts no amount beside it.
  const sheet = read(
    join(REPO, "apps/academorix/docs/src/internal/product/sales/pricing-sheet.md"),
  );
  const mentions = sheet.split("\n").filter((l) => /planner/i.test(l));
  assert.ok(mentions.length > 0, "the pricing sheet does not mention the Planner");
  const every = sheet.match(/## In every plan\s+([\s\S]*?)\n## /);
  assert.ok(
    every && /planner/i.test(every[1]),
    "the pricing sheet's 'In every plan' omits the Planner",
  );
  for (const line of mentions)
    assert.doesNotMatch(
      line,
      /\b(?:AED|SAR|USD|QAR|KWD|BHD|OMR)\b/,
      `a price beside the Planner: ${line}`,
    );
});
