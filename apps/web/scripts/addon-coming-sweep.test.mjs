/**
 * Guardrail (CTO 28 Nov: the Ads connector is off sale until it connects something): no landing
 * surface sells an add-on that is not on sale. For every add-on whose launch state in the price book
 * is anything but `live`, this walks every landing document (the code documents, the navigation and
 * the site settings, as resolved for a visitor, and their Arabic and Russian drafts) and the share
 * pictures' words, and fails if anything about that add-on shows Live, a price, "Book a demo" or a
 * way to buy or add it. It is the sweep the first round's checks lacked: they tested the surfaces
 * they knew about, this one finds them.
 *
 * How an add-on is found in a document: a node whose `id` or `addOn` is its price book id, whose
 * `slug` is its page (`ADDON_OF`), whose `name` / `feature` / `label` is its name, or whose `href`
 * leads to its page; the whole document of its own page (`/pricing/add-ons/<slug>`). Inside such a
 * node, a node that names another add-on (a related card) belongs to that one.
 *
 * Also checked: every price token of such an add-on resolves to "Not on sale yet", whatever the
 * price table or the public catalogue carries (`prices/book.ts`, `prices/resolve.ts`), so a Studio
 * copy of a document that still carries the token prints no price either.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const C = "../lib/marketing/content";
const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { ADDON_OF, titleFor } = await import(`${C}/docs/land/addons-prices.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { codePriceTable, overlayCatalogue, NOT_ON_SALE_TEXT, isOffSaleKey } =
  await import("../lib/marketing/prices/book.ts");
const { resolvePrices, resolveText } = await import("../lib/marketing/prices/resolve.ts");
const { PRICE_CURRENCIES } = await import("../lib/marketing/prices/currency.ts");
const { DEMO_HREF, START_TRIAL_HREF } = await import("../lib/marketing/site.ts");
const { OG_FRAME_WORDS } = await import("../lib/marketing/og/words.ts");
const { ogAddOnFrame } = await import("../lib/marketing/og/addon-frame.ts");

const TABLE = codePriceTable(new Date());

/** The add-ons not on sale: Coming (soon, after launch) or never shown (unlisted). */
const OFF_SALE = Object.entries(ADD_ONS)
  .filter(([, d]) => d.launchState !== "live")
  .map(([id]) => id);
const LIVE_IDS = Object.keys(ADD_ONS).filter((id) => !OFF_SALE.includes(id));

/** price book id → its page slug, and the names it goes by on the site (lower case). */
const SLUG = new Map(Object.entries(ADDON_OF).map(([slug, id]) => [id, slug]));
const NAMES = new Map();
for (const [id, d] of Object.entries(ADD_ONS)) {
  NAMES.set(d.name.toLowerCase(), id);
  const slug = SLUG.get(id);
  if (slug) NAMES.set(titleFor(slug).toLowerCase(), id);
}

/* ------------------------------------------------------------------------- what a node is about */

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const known = (id) => (typeof id === "string" && Object.hasOwn(ADD_ONS, id) ? id : null);
const PAGE_HREF = /^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/pricing\/add-ons\/([a-z-]+)\/?(?:#.*)?$/;

/** The add-on a node is about, or null. */
function subjectOf(node) {
  const byId = known(node.id) ?? known(node.addOn);
  if (byId) return byId;
  if (typeof node.slug === "string" && ADDON_OF[node.slug]) return ADDON_OF[node.slug];
  for (const key of ["name", "feature", "label"]) {
    const v = node[key];
    if (typeof v === "string" && NAMES.has(v.trim().toLowerCase()))
      return NAMES.get(v.trim().toLowerCase());
  }
  const href = typeof node.href === "string" ? PAGE_HREF.exec(node.href)?.[1] : undefined;
  return href && ADDON_OF[href] ? ADDON_OF[href] : null;
}

/** The add-on whose own page a document is, or null. */
function pageOf(doc) {
  const slug = typeof doc.path === "string" ? PAGE_HREF.exec(doc.path)?.[1] : undefined;
  return slug && ADDON_OF[slug] ? ADDON_OF[slug] : null;
}

/* ----------------------------------------------------------------------------- what must not be */

/** A currency amount ("AED 199.00", "SAR 56") or a bare two-decimal amount ("169.00"). */
const AMOUNT = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩]/;
const BARE = /(?<![\d.,:{])\d{1,3}(?:,\d{3})*\.\d{2}(?![\d%])/;
/** Words that sell it, invite a demo of it, or say it is Live. */
const SELLS = [
  [/\bBook a demo\b/i, "Book a demo"],
  [/\bis Live\b|^Live$/, "Live"],
  [/^Included\b/, "an Included cell"],
  [/\bAdded to your plan\b/i, "Added to your plan"],
  [/\bAdd (it )?to (your )?plan\b/i, "an add-to-plan action"],
  [/^Add it in Apps$|\bAdd the add-on\b/i, "an add step"],
  [/\bswitch(es)? on\b/i, "a switch-on step"],
  [/\bBuy\b|\bSubscribe\b/i, "a buy action"],
  [/\bStart (your )?(\d+-day )?(free )?trial\b/i, "a trial action"],
];
/** Keys that hold structure, links or ids, never words a visitor reads as an offer. */
const SKIP = new Set(["_type", "_key", "_id", "slug", "path", "id", "anchor", "src", "list"]);
const LIVE_STATUS = new Set(["shipped", "live", "beta", "beta_invite"]);

/** What is wrong with one node of an off-sale add-on (its own fields; children are walked). */
function faultsOf(node, where) {
  const out = [];
  const st = node.status;
  if (typeof st === "string" && LIVE_STATUS.has(st)) out.push(`${where}: status "${st}"`);
  if (isObj(st) && typeof st.kind === "string" && st.kind !== "coming")
    out.push(`${where}: status kind "${st.kind}"`);
  // A pricing card without a chip reads Live.
  if (Array.isArray(node.facts) && st === undefined)
    out.push(`${where}: a card with no Coming chip`);
  if (node.kind === "price" || node.kind === "included")
    out.push(`${where}: a cell of kind "${node.kind}"`);
  if (node.href === DEMO_HREF || node.href === START_TRIAL_HREF)
    out.push(`${where}: a link to ${node.href}`);
  if (node.action !== undefined) out.push(`${where}: an action (${JSON.stringify(node.action)})`);
  for (const [key, v] of Object.entries(node)) {
    if (SKIP.has(key) || typeof v !== "string") continue;
    if (/\{\{(price|amount):/.test(v)) out.push(`${where}.${key}: a price token left: ${v}`);
    if (AMOUNT.test(v) || BARE.test(v)) out.push(`${where}.${key}: a price: ${v}`);
    for (const [re, what] of SELLS)
      if (re.test(v)) out.push(`${where}.${key}: ${what}: ${v.slice(0, 90)}`);
  }
  return out;
}

/** Only the amounts (a translated draft: the words are checked in English). */
function amountFaultsOf(node, where) {
  const out = [];
  for (const [key, v] of Object.entries(node)) {
    if (SKIP.has(key) || typeof v !== "string") continue;
    if (AMOUNT.test(v) || BARE.test(v) || /\{\{(price|amount):/.test(v))
      out.push(`${where}.${key}: a price: ${v}`);
  }
  return out;
}

/**
 * Walks a value; `owner` is the add-on the enclosing node is about. Returns the faults of the
 * off-sale add-ons and counts every node seen for each (`seen`).
 */
function sweep(value, where, owner, seen, check = faultsOf) {
  const faults = [];
  const visit = (v, at, own) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => visit(x, `${at}[${i}]`, own));
      return;
    }
    if (!isObj(v)) return;
    const about = subjectOf(v) ?? own;
    if (about && OFF_SALE.includes(about)) {
      seen.set(about, (seen.get(about) ?? 0) + 1);
      if (ADD_ONS[about].launchState === "unlisted")
        faults.push(`${at}: an unlisted add-on is shown`);
      faults.push(...check(v, at));
    }
    for (const [k, x] of Object.entries(v)) visit(x, `${at}.${k}`, about);
  };
  visit(value, where, owner);
  return faults;
}

const ALL_DOCS = Object.values(LOCAL_DOCS).flat();
const resolved = (v, ctx = {}) => resolvePrices(v, { currency: "AED", table: TABLE, ...ctx });

/* ----------------------------------------------------------------------------------- the tests */

test("the price book has an add-on off sale to sweep for (the Ads connector), and add-ons on sale", () => {
  assert.ok(OFF_SALE.includes("ads_connector"), "the Ads connector is off sale (CTO 28 Nov)");
  assert.ok(LIVE_IDS.length > 10);
});

test("SURFACE SWEEP: no landing document shows an add-on off sale as Live, priced, demoed or for sale", () => {
  const seen = new Map();
  const faults = [];
  for (const doc of ALL_DOCS) {
    const where = `${doc._type}:${doc.slug}`;
    faults.push(...sweep(resolved(doc), where, pageOf(doc), seen));
  }
  faults.push(...sweep(resolved(LOCAL_NAVIGATION), "navigation", null, seen));
  faults.push(...sweep(resolved(LOCAL_SITE_SETTINGS), "siteSettings", null, seen));
  assert.deepEqual(faults, []);
  // Not vacuous: the sweep met every off-sale add-on that has a page, on its page and beyond.
  for (const id of OFF_SALE.filter((x) => SLUG.has(x)))
    assert.ok((seen.get(id) ?? 0) >= 5, `${id}: seen ${seen.get(id) ?? 0} times`);
});

test("SURFACE SWEEP: the Arabic and Russian drafts print no price of an add-on off sale", () => {
  const faults = [];
  for (const [locale, dict] of Object.entries({ ar: AR, ru: RU }))
    for (const doc of ALL_DOCS) {
      const draft = translate(doc, dict).value;
      const words = locale === "ar" ? "غير معروضة للبيع بعد" : "Пока не продаётся";
      faults.push(
        ...sweep(
          resolved(draft, { notOnSale: words }),
          `${locale}:${doc._type}:${doc.slug}`,
          pageOf(doc),
          new Map(),
          amountFaultsOf,
        ),
      );
    }
  assert.deepEqual(faults, []);
});

test("SURFACE SWEEP: the sweep catches what the first round missed (a Live row, a price, a demo, a buy step)", () => {
  const bad = {
    _type: "page",
    slug: "probe",
    sections: [
      { name: "Ads connector", status: { kind: "live", label: "Live" }, cells: [] },
      { feature: "Ads connector", values: [{ kind: "price", text: "AED 199.00" }] },
      { slug: "ads-connector", action: { label: "Book a demo", href: DEMO_HREF } },
      {
        href: "/pricing/add-ons/ads-connector",
        label: "Ads connector",
        body: "Added to your plan",
      },
      { id: "ads_connector", facts: [{ label: "Price", value: "169.00 a month" }] },
    ],
  };
  const faults = sweep(bad, "probe", null, new Map());
  for (const want of [
    'status kind "live"',
    'a cell of kind "price"',
    "a price: AED 199.00",
    "an action",
    "a link to /demo",
    "Added to your plan",
    "a card with no Coming chip",
    "a price: 169.00 a month",
  ])
    assert.ok(
      faults.some((f) => f.includes(want)),
      `missed "${want}" in:\n  ${faults.join("\n  ")}`,
    );
  // An add-on on sale with the same shapes is left alone.
  const live = JSON.parse(
    JSON.stringify(bad)
      .replaceAll("Ads connector", "White label")
      .replaceAll("ads-connector", "white-label")
      .replaceAll("ads_connector", "white_label"),
  );
  assert.deepEqual(sweep(live, "probe", null, new Map()), []);
});

test("SURFACE SWEEP: the share pictures' words never price or add an add-on off sale", () => {
  for (const id of OFF_SALE)
    for (const [locale, words] of Object.entries(OG_FRAME_WORDS)) {
      const frame = ogAddOnFrame(id, words);
      assert.equal(frame.price, null, `${id} ${locale}: a price`);
      assert.ok(frame.chip, `${id} ${locale}: no Coming chip`);
      for (const line of words.addon.lines)
        assert.ok(!frame.lines.includes(line), `${id} ${locale}: "${line}"`);
      for (const line of frame.lines)
        assert.ok(!AMOUNT.test(line) && !BARE.test(line), `${id} ${locale}: ${line}`);
    }
});

test("every {{price:addon.<off-sale>.*}} token resolves to the Coming words, never an amount", () => {
  const keys = [];
  for (const id of OFF_SALE)
    for (const plan of ["starter", "pro", "business", "enterprise"])
      for (const tail of ["", ".setup", ".unit"]) keys.push(`addon.${id}.${plan}${tail}`);
  // The table still carries the price book's amounts (the price book is unchanged): the resolver,
  // not a gap in the table, is what keeps them off the page.
  assert.ok(Object.keys(TABLE).some((k) => k.startsWith("addon.ads_connector.")));
  const catalogue = {
    plans: [],
    usage: [],
    packs: [],
    foundingOffers: [],
    addOns: [
      {
        id: "ads_connector",
        perPlan: {
          pro: { kind: "price", amount: { AED: { amountMinor: 19_900 } } },
          business: { kind: "price", amount: { AED: { amountMinor: 16_900 } } },
        },
      },
    ],
  };
  const tables = [TABLE, overlayCatalogue(TABLE, catalogue)];
  for (const key of keys) {
    assert.ok(isOffSaleKey(key), key);
    for (const table of tables)
      for (const currency of PRICE_CURRENCIES) {
        const ctx = { currency, table };
        assert.equal(resolveText(`{{price:${key}}}`, ctx), NOT_ON_SALE_TEXT, key);
        assert.equal(resolveText(`{{amount:${key}}}`, ctx), NOT_ON_SALE_TEXT, key);
        assert.equal(
          resolveText(
            `From {{price:${key}}} a month, {{amount:addon.own_domain.starter}} for a domain`,
            ctx,
          ),
          NOT_ON_SALE_TEXT,
          key,
        );
        assert.equal(
          resolveText(`{{price:${key}}} a month`, { ...ctx, notOnSale: "غير معروضة للبيع بعد" }),
          "غير معروضة للبيع بعد",
        );
      }
  }
  assert.equal(NOT_ON_SALE_TEXT, "Not on sale yet");
  // A document copy (a Studio document that still carries the token) prints no price either.
  const copy = {
    _type: "page",
    slug: "studio-copy",
    sections: [
      {
        _type: "growPrices",
        groups: [
          {
            rows: [
              { name: "Ads connector", cells: [{ text: "{{price:addon.ads_connector.pro}}" }] },
            ],
          },
        ],
      },
    ],
  };
  assert.equal(resolved(copy).sections[0].groups[0].rows[0].cells[0].text, NOT_ON_SALE_TEXT);
});

test("a price token of an add-on on sale still resolves to its amount", () => {
  for (const id of LIVE_IDS) assert.ok(!isOffSaleKey(`addon.${id}.pro`), id);
  assert.ok(!isOffSaleKey("plan.pro.month"));
  assert.ok(!isOffSaleKey("addon.no_such_add_on.pro"));
  const text = resolveText("{{price:addon.own_domain.starter}} a month", {
    currency: "AED",
    table: TABLE,
  });
  assert.notEqual(text, NOT_ON_SALE_TEXT);
  assert.ok(text.startsWith("AED") && /\d\.\d{2} a month$/.test(text), text);
});
