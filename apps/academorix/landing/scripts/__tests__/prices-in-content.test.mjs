/**
 * Guardrail (landing README "Rules that are checked": "never type a price into a document"): no
 * price is typed into the landing's content. A price is a TOKEN (`{{price:addon.own_domain.starter}}`,
 * `src/constants/marketing/prices/tokens.constant.ts`) that the content loader fills from the public catalogue, with
 * the code price book as the fallback, in the visitor's price region currency.
 *
 * What this test holds:
 *   1. No literal currency amount ("AED 29.00", "USD 100") in any document the pages use, except the
 *      invented sample figures listed in `SAMPLES` below (each with its reason). A literal that is
 *      one of the price book's own amounts is NEVER allowed, listed or not.
 *   2. No literal currency amount in the sources of the components, the loader helpers and the share
 *      pictures (comments left out).
 *   3. Every token in the English documents is valid (grammar), and resolves against the code price
 *      book: a plan price in all seven currencies, every other price in at least AED (a currency the
 *      catalogue does not author prints the book's AED with its code, `resolve.ts`).
 *   4. The Arabic and Russian dictionaries and the twelve on-demand dictionaries
 *      (`public/i18n/*.json`) carry the same tokens as their English key (an entry that changes or
 *      drops a token would print another amount, or none), and no literal amount outside the samples.
 *   5. The add-on generator's report says 0 literal amounts.
 *   6. The resolver: two decimals, the visitor's currency, the AED fallback, never a guessed amount.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const P = "../../src/constants/marketing/prices";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { codePriceTable } = await import(`${P}/book.constant.ts`);
const { resolvePrices, resolveText, currencyFor } = await import(`${P}/resolve.constant.ts`);
const { PRICE_KEY, PRICE_TOKEN, tokensIn, collectTokens } = await import(`${P}/tokens.constant.ts`);
// a region's opening date is a token of its own (ACA-2318, `scripts/__tests__/region-rollout.test.mjs`)
const { resolveRollout, rolloutTokensIn } =
  await import("../../src/constants/marketing/regions/rollout.constant.ts");
// a plan value (trial days, limits, fees, founding terms) is a token too (`scripts/__tests__/plan-tokens.test.mjs`)
const { planTokensIn, resolvePlanValues } = await import(`${P}/plan-tokens.constant.ts`);
const { codePlanValues } = await import(`${P}/plan-values.constant.ts`);
const PLAN_VALUES = codePlanValues();
const { formatAmount, formatPrice } = await import(`${P}/money.constant.ts`);
const { PRICE_CURRENCIES } = await import(`${P}/currency.constant.ts`);
const { formatFeeBps } = await import(`${P}/percent.constant.ts`);

const TABLE = codePriceTable(new Date());

/* ------------------------------------------------------------------ what counts as a literal */

/** A currency code followed by digits: "AED 29.00", "SAR 7,950.00", "USD 100", "AED ٤٥٠٫٠٠" included. */
const LITERAL = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩]/;
const LITERAL_G = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩][\d,٬.٫٠-٩]*/g;
/** A bare two- or three-decimal number ("99.00") that is not part of a percentage or a longer number. */
const BARE = /(?<![\d.,:{])\d{1,3}(?:,\d{3})*\.\d{2,3}(?![\d%])/g;

const numberOf = (text) => Number(text.replace(/[^\d.]/g, "")) || 0;

/** Every amount the price book carries, per currency, as a number in major units. */
const BOOK = new Map(); // currency -> Set<number>
const BOOK_ANY = new Set();
for (const amounts of Object.values(TABLE))
  for (const [currency, minor] of Object.entries(amounts)) {
    const major = Number(formatAmount({ amountMinor: minor, currency }).replace(/,/g, ""));
    if (!(major > 0)) continue; // a zero amount ("AED 0.00") is no price
    if (!BOOK.has(currency)) BOOK.set(currency, new Set());
    BOOK.get(currency).add(major);
    BOOK_ANY.add(major);
  }

/**
 * Invented sample figures: the pictures of the product show an invented academy, its invoices and its
 * shop. They are not prices Academorix charges. A path matches `<docType>:<slug>.<path in the document>`.
 * Anything else with a currency and digits fails, and a price-book amount fails even here.
 */
const SAMPLES = [
  [
    /\.(alt|kitAlt)$/,
    "alt text of a product frame: it describes the frame's invented sample figures",
    "strict",
  ],
  [
    /^page:add-on-payroll-wps\./,
    "Payroll and WPS frames: a November pay run of an invented academy (payslips, ledger, totals)",
  ],
  [
    /^page:pricing-add-ons\.sections\[1\]\.land\.items\[\d+\]\.moment\./,
    "sample frames of the add-on cards (a payslip, a shop tile)",
  ],
  [
    /^page:home\.sections\[11\]\.(languages|demo)/,
    "the language and numerals demo: an invented family fee in Latin and Eastern Arabic digits",
  ],
  [
    /^page:white-label\.sections\[3\]\.mock/,
    "an invented academy's own website, with its own fees",
  ],
  [
    /^page:add-on-white-label\.sections\[1\]\.surfaces/,
    "an invented academy's invoice, before and after white label",
  ],
  [
    /^page:add-on-whatsapp-number\.sections\[0\]\.messages/,
    "an invented receipt in a sample message",
  ],
  [
    /^page:add-on-store-app\.sections\[0\]\.listing/,
    "an invented receipt in a sample store listing",
  ],
  [
    /^page:integration-quickbooks\.sections\[1\]\.scene/,
    "a sample family invoice and its postings in the accounting tool",
  ],
  [
    /^page:integration-stripe\.sections\[1\]\.gallery\.items/,
    "Stripe's sample screens (ACA-2280): an invented academy's pay page, its balance and payouts, and a refund over the approval default (a domain default, not a price)",
  ],
  [
    /^page:enterprise\.sections\[0\]\.rollup/,
    "a sample group roll-up (an invented organisation, two currencies)",
  ],
  [/^page:product-shop\.sections\[9\]\.rows/, "a sample basket with VAT, wallet and card lines"],
  [
    /^page:product-finance\.sections\[2\]\.figures/,
    "the expense policy defaults of the product and a sample budget line (domain defaults, not prices)",
  ],
  [
    /^page:product-finance\.sections\[5\]\.groups/,
    "the expense policy default: the amount above which an owner or admin approves",
  ],
  [
    /^page:product-payments\.sections\[(3|6)\]/,
    "the refund approval default of the product (a domain default, not a price)",
  ],
  [
    /^legal:(terms|dpa)\.sections\[1\]\.blocks\[\d+\]\.paragraphs/,
    "the liability caps of the v1.0 terms (section 16) and DPA (section 14), AED 10,000 and AED 50,000: contract amounts, not prices",
  ],
  [/^settings\.labels\.charts\./, "the labels of a sample chart"],
  [
    /^page:product-marketing\.sections\[0\]\.reach\./,
    "the Marketing hero's reach stage (ACA-2940): an invented academy's campaign and what it brought in",
  ],
];

const sampleReason = (path) => SAMPLES.find(([re]) => re.test(path))?.[1] ?? null;
/**
 * Whether a price book amount may not appear at `path`. Alt text is strict (a real price in a
 * description is a typed price). The listed sample frames hold invented figures that may equal a
 * book amount by chance (a water bottle at AED 35.00 against a usage price), so they are not.
 */
const strictAt = (path) => {
  const entry = SAMPLES.find(([re]) => re.test(path));
  return !entry || entry[2] === "strict";
};

/** Amounts in `text` that are literal: [{ text, currency, value }]. */
function literals(text) {
  return [...text.matchAll(LITERAL_G)].map((m) => {
    const written = m[0].replace(/[.,٬٫]+$/, ""); // a sentence's own comma or full stop is not the amount's
    return { text: written, currency: m[1], value: numberOf(written.slice(m[1].length)) };
  });
}

/** The literal amounts of a string a book price could be (code + digits equal to one in that currency; bare decimals). */
function bookAmountsIn(text) {
  text = text.replace(/oklch\([^)]*\)/g, "");
  const hits = [];
  for (const l of literals(text)) if (BOOK.get(l.currency)?.has(l.value)) hits.push(l.text);
  const stripped = text.replace(PRICE_TOKEN, "").replace(LITERAL_G, "");
  for (const m of stripped.matchAll(BARE)) if (BOOK_ANY.has(numberOf(m[0]))) hits.push(m[0]);
  return hits;
}

/* -------------------------------------------------------------------- the strings of the site */

function strings(value, path, into) {
  if (typeof value === "string") into.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, into));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) strings(v, path ? `${path}.${k}` : k, into);
  return into;
}

const SITE = [];
for (const docs of Object.values(LOCAL_DOCS))
  for (const doc of docs) strings(doc, `${doc._type}:${doc.slug}`, SITE);
strings(LOCAL_NAVIGATION, "navigation", SITE);
strings(LOCAL_SITE_SETTINGS, "settings", SITE);

test("no price is typed into a document: every literal amount is an invented sample, never a price book amount", () => {
  const typed = [];
  const priceBook = [];
  for (const [path, text] of SITE) {
    if (!LITERAL.test(text) && !bookAmountsIn(text).length) continue;
    const hits = strictAt(path) ? bookAmountsIn(text) : [];
    if (hits.length) priceBook.push(`${path}: ${hits.join(", ")}`);
    else if (LITERAL.test(text) && !sampleReason(path))
      typed.push(`${path}: ${text.slice(0, 100)}`);
  }
  assert.deepEqual(priceBook, [], "a price book amount is typed (use a price token)");
  assert.deepEqual(
    typed,
    [],
    "a literal amount is not an allowed sample (use a price token, or list it in SAMPLES with its reason)",
  );
});

test("every SAMPLES entry still matches something (a stale allowance hides nothing)", () => {
  for (const [re, reason] of SAMPLES)
    assert.ok(
      SITE.some(([path, text]) => re.test(path) && LITERAL.test(text)),
      `no literal amount at ${re}: remove the entry (${reason})`,
    );
});

/* ----------------------------------------------------------------------------------- sources */

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "generated" || f === "node_modules" ? [] : walk(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

test("no literal amount in the components, the loader helpers and the share pictures", () => {
  const roots = [
    "src/components/land",
    "src/functions/marketing/og",
    "src/constants/marketing/prices",
    "src/functions/website",
    "src/constants/website",
  ].map((d) => join(WEB, d));
  const files = [
    ...roots.flatMap(walk),
    ...readdirSync(join(WEB, "src/functions/marketing"))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => join(WEB, "src/functions/marketing", f)),
  ].filter((f) => !/assets\.embedded/.test(f));
  const found = [];
  for (const file of files) {
    const code = stripComments(readFileSync(file, "utf8"));
    for (const [i, line] of code.split("\n").entries())
      if (LITERAL.test(line))
        found.push(`${relative(WEB, file)}:${i + 1}: ${line.trim().slice(0, 90)}`);
  }
  assert.deepEqual(found, []);
});

/* ------------------------------------------------------------------------------------ tokens */

const ENGLISH_TOKENS = collectTokens(SITE.map(([, text]) => text));
const KEYS = [
  ...new Set(ENGLISH_TOKENS.filter((t) => t.kind !== "currency").map((t) => t.key)),
].sort();

test("the English documents carry price tokens, all of a valid grammar", () => {
  assert.ok(KEYS.length > 40, `only ${KEYS.length} price keys in the documents`);
  for (const key of KEYS) assert.ok(PRICE_KEY.test(key), `invalid price key "${key}"`);
  // A malformed token ("{{price:Own Domain}}", "{{price}}") is never left in a string.
  for (const [path, text] of SITE) {
    const open =
      (text.match(/\{\{/g) ?? []).length - rolloutTokensIn(text).length - planTokensIn(text).length;
    assert.equal(
      tokensIn(text).length,
      open,
      `${path}: a "{{" is not a token: ${text.slice(0, 90)}`,
    );
  }
});

test("every token resolves against the price book: plan prices in all seven currencies, the rest in AED at least", () => {
  for (const key of KEYS) {
    const amounts = TABLE[key];
    assert.ok(amounts, `the price book has no "${key}"`);
    assert.ok(Number.isInteger(amounts.AED) && amounts.AED >= 0, `${key} has no AED price`);
    if (key.startsWith("plan.") && key.endsWith(".month"))
      for (const currency of PRICE_CURRENCIES)
        assert.ok(Number.isInteger(amounts[currency]), `${key} has no ${currency} price`);
  }
});

test("resolving every document in every currency leaves no token, no gap and no literal price book amount", () => {
  const docs = Object.values(LOCAL_DOCS).flat();
  for (const currency of PRICE_CURRENCIES) {
    const missing = [];
    const ctx = { currency, table: TABLE, onMissing: (k) => missing.push(k) };
    const plan = { locale: "en", table: PLAN_VALUES, onMissing: (k) => missing.push(`plan:${k}`) };
    for (const doc of docs) {
      const resolved = resolveRollout(resolvePlanValues(resolvePrices(doc, ctx), plan), "en");
      for (const [path, text] of strings(resolved, `${doc._type}:${doc.slug}`, [])) {
        assert.ok(
          !text.includes("{{"),
          `${currency} ${path}: a token is left: ${text.slice(0, 90)}`,
        );
        assert.ok(!/undefined|NaN/.test(text), `${currency} ${path}: ${text.slice(0, 90)}`);
      }
    }
    assert.deepEqual(missing, [], `${currency}: tokens the price book cannot fill`);
  }
});

test("a sentence is priced in one currency: the visitor's, else the book's AED, never mixed", () => {
  const text =
    "{{price:addon.email_sender.starter}} on Starter, {{amount:addon.whatsapp_number.pro}} on Pro";
  for (const currency of ["USD", "SAR", "AED"]) {
    const out = resolveText(text, { currency, table: TABLE });
    assert.equal(out.match(/[A-Z]{3}/g)?.join(), currency);
  }
  // Qatar's riyal has no add-on price in the catalogue: the sentence reads in AED, with its code.
  const qar = resolveText(text, { currency: "QAR", table: TABLE });
  assert.ok(qar.startsWith("AED"), qar);
  assert.equal(currencyFor(["plan.pro.month"], { currency: "KWD", table: TABLE }), "KWD");
});

/* --------------------------------------------------------------------------- the resolver */

test("the resolver prints the currency's code and every decimal, from the price book", () => {
  const ctx = (currency) => ({ currency, table: TABLE });
  const aed = TABLE["addon.own_domain.starter"].AED;
  assert.equal(
    resolveText("{{price:addon.own_domain.starter}} a month", ctx("AED")),
    `${formatPrice({ amountMinor: aed, currency: "AED" })} a month`,
  );
  assert.equal(formatPrice({ amountMinor: 2900, currency: "AED" }), "AED 29.00");
  assert.equal(formatPrice({ amountMinor: 21000, currency: "KWD" }), "KWD 21.000");
  assert.equal(formatAmount({ amountMinor: 7000, currency: "USD" }), "70.00");
  // The same key in another currency is the book's amount in that currency, not a conversion.
  assert.equal(
    resolveText("{{price:plan.starter.month}}", ctx("USD")),
    formatPrice({ amountMinor: TABLE["plan.starter.month"].USD, currency: "USD" }),
  );
  assert.equal(
    resolveText("{{price:plan.starter.month}}", ctx("KWD")),
    formatPrice({ amountMinor: TABLE["plan.starter.month"].KWD, currency: "KWD" }),
  );
  assert.equal(resolveText("Prices in {{currency}}", { ...ctx("SAR") }), "Prices in SAR");
});

test("an unresolvable token prints no amount, reports it, and never guesses one", () => {
  const missing = [];
  const out = resolveText("From {{price:plan.nope.month}} a month", {
    currency: "USD",
    table: TABLE,
    onMissing: (k) => missing.push(k),
  });
  assert.deepEqual(missing, ["plan.nope.month"]);
  assert.ok(!/\d/.test(out), out);
});

test("a table caption names the currency its cells are in (per section)", () => {
  const doc = {
    _type: "page",
    slug: "x",
    sections: [
      { caption: "Prices in {{currency}}", cells: ["{{price:addon.own_domain.starter}}"] },
      { caption: "Prices in {{currency}}" },
    ],
  };
  const qar = resolvePrices(doc, { currency: "QAR", table: TABLE });
  assert.equal(qar.sections[0].caption, "Prices in AED");
  assert.match(qar.sections[0].cells[0], /^AED/);
  assert.equal(qar.sections[1].caption, "Prices in QAR");
  const usd = resolvePrices(doc, { currency: "USD", table: TABLE });
  assert.equal(usd.sections[0].caption, "Prices in USD");
});

/* ------------------------------------------------------------------------- the dictionaries */

const tokenSet = (text) =>
  tokensIn(text)
    .map((t) => t.raw)
    .sort()
    .join("|");

function checkDictionary(name, entries) {
  const bad = [];
  for (const [key, value] of entries) {
    if (tokenSet(key) !== tokenSet(value))
      bad.push(`${name}: tokens differ: ${key.slice(0, 80)} => ${value.slice(0, 80)}`);
    for (const text of [key, value]) {
      // A sample figure that equals a book amount by chance is the sample's (see `strictAt`).
      const hits = bookAmountsIn(text).filter(
        (h) => !SAMPLE_LITERALS.has(h.replace(/\u00a0/g, " ")),
      );
      if (hits.length)
        bad.push(`${name}: typed price book amount ${hits.join(", ")}: ${key.slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
}

const SAMPLE_LITERALS = new Set(
  SITE.filter(([path, text]) => LITERAL.test(text) && sampleReason(path)).flatMap(([, text]) =>
    literals(text).map((l) => l.text.replace(/ /g, " ")),
  ),
);
SAMPLE_LITERALS.add("USD 100");
// A stale key of the twelve asset dictionaries: Workforce no longer draws a kit room (owner, 16 Nov, D2:
// inventory is core). Delete this line when the translation run rebuilds public/i18n without it.
SAMPLE_LITERALS.add("AED 96.00");
// Stale keys of the twelve asset dictionaries: the Shop page's sample shelf priced its kit (AED 140.00,
// members AED 95.00, a water bottle at AED 35.00) until Shop read Coming (ACA-3144: a page of an
// add-on not on sale names no amount). The English page no longer has them, so no visitor sees them.
// Delete these lines when the translation run rebuilds public/i18n without those keys.
for (const stale of ["AED 140.00", "AED 95.00", "AED 35.00"]) SAMPLE_LITERALS.add(stale);
const literalOutsideSamples = (text) =>
  literals(text).filter((l) => !SAMPLE_LITERALS.has(l.text.replace(/ /g, " ")));

for (const [name, dict] of [
  ["ar", AR],
  ["ru", RU],
]) {
  test(`${name}: dictionary tokens match their English key, no typed price`, () => {
    checkDictionary(name, Object.entries(dict.strings));
    const stray = Object.keys(dict.strings).filter((k) => literalOutsideSamples(k).length);
    assert.deepEqual(stray, [], `${name}: a key types an amount that no document has as a sample`);
  });
}

test("the twelve on-demand dictionaries (public/i18n) carry the English tokens and type no price", () => {
  const dir = join(WEB, "public/i18n");
  assert.ok(existsSync(dir));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const { strings: dict } = JSON.parse(readFileSync(join(dir, file), "utf8"));
    checkDictionary(file, Object.entries(dict));
    const stray = Object.keys(dict).filter((k) => literalOutsideSamples(k).length);
    assert.deepEqual(stray, [], `${file}: a key types an amount that no document has as a sample`);
  }
});

/* ---------------------------------------------------------------------------- the generator */

test("the add-on generator's report records price tokens and no literal amount", () => {
  const report = JSON.parse(
    readFileSync(join(WEB, "scripts/land-addons-price-report.json"), "utf8"),
  );
  assert.equal(report.differences, 0);
  for (const [slug, page] of Object.entries(report.pages)) {
    for (const key of page.tokens) assert.ok(PRICE_KEY.test(key), `${slug}: ${key}`);
    for (const text of [page.capsule.lead, page.capsule.leadNote, ...page.capsule.lines])
      assert.ok(!LITERAL.test(text), `${slug}: literal amount in the capsule: ${text}`);
  }
});

/* ------------------------------------------------------------------------- the fee wording */

// ACA-1376 (WEB-T44, CTO decision 26 Nov): the platform fee prints one way everywhere, "1%", never
// "1.0%"; the fee value stays a setting (the plan's basis points).
test("a basis-point fee prints its shortest form: 1%, 1.5%, 0.75%, never 1.0%", () => {
  assert.equal(formatFeeBps(100), "1%");
  assert.equal(formatFeeBps(150), "1.5%");
  assert.equal(formatFeeBps(75), "0.75%");
  assert.equal(formatFeeBps(50), "0.5%");
  assert.equal(formatFeeBps(200), "2%");
});

test('no landing document prints a whole-number fee with a trailing .0 ("1.0%")', () => {
  const text = JSON.stringify([LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS]);
  const found = text.match(/(?<![\d.])\d+[.٫]0\s?%/g) ?? [];
  assert.deepEqual(found, [], "a fee is printed with a trailing .0");
});
