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
 * `slug` is its page (`ADDON_OF`), whose `name` / `feature` / `label` is its name (English, Arabic
 * or Russian), or whose `href` leads to its page; a node about one of its providers on the
 * integrations pages (`slug` / `provider` / an `/integrations/<slug>` link of Meta or TikTok, which
 * the integrations directory prices by the add-on); the whole document of its own page
 * (`/pricing/add-ons/<slug>`) or of one of its providers' pages (`/integrations/meta`). Inside such
 * a node, a node that names another add-on or another provider (a related card) belongs to that one.
 *
 * Free text too (r3): any string of any node that names an add-on off sale (its id, its page slug,
 * its name in English, Arabic or Russian, or one of its providers' names beside an advertising word)
 * is read for "is Live", an amount, "Book a demo", "free to connect", "every plan" and buy, add,
 * switch-on or trial wording, wherever it stands (an FAQ answer, a lede, a caption, a body). A
 * comparison cell that says yes (`"yes"`, `true`, "Included") counts as included and fails.
 *
 * Also checked: every price token of such an add-on resolves to "Not on sale yet", whatever the
 * price table or the public catalogue carries (`prices/book.ts`, `prices/resolve.ts`), so a Studio
 * copy of a document that still carries the token prints no price either.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { ADDON_OF, titleFor } = await import(`${C}/docs/land/addons-prices.constant.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { codePriceTable, overlayCatalogue, NOT_ON_SALE_TEXT, isOffSaleKey } =
  await import("../../src/constants/marketing/prices/book.constant.ts");
const { resolvePrices, resolveText } =
  await import("../../src/constants/marketing/prices/resolve.constant.ts");
const { PRICE_CURRENCIES } =
  await import("../../src/constants/marketing/prices/currency.constant.ts");
const { DEMO_HREF, START_TRIAL_HREF } =
  await import("../../src/functions/marketing/site.function.ts");
const { OG_FRAME_WORDS } = await import("../../src/functions/marketing/og/words.function.ts");
const { ogAddOnFrame } = await import("../../src/functions/marketing/og/addon-frame.function.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");

const TABLE = codePriceTable(new Date());

/** The add-ons not on sale: Coming (soon, after launch) or never shown (unlisted). */
const OFF_SALE = Object.entries(ADD_ONS)
  .filter(([, d]) => d.launchState !== "live")
  .map(([id]) => id);
const LIVE_IDS = Object.keys(ADD_ONS).filter((id) => !OFF_SALE.includes(id));

/** price book id → its page slug, and the names it goes by on the site (lower case, en/ar/ru). */
const SLUG = new Map(Object.entries(ADDON_OF).map(([slug, id]) => [id, slug]));
const NAMES = new Map();
for (const [id, d] of Object.entries(ADD_ONS)) {
  const slug = SLUG.get(id);
  const english = [d.name, ...(slug ? [titleFor(slug)] : [])];
  for (const en of english)
    for (const name of [en, AR.strings[en], RU.strings[en]])
      if (typeof name === "string") NAMES.set(name.trim().toLowerCase(), id);
}

/** Not about any add-on: a provider that is no add-on's, or the integrations' shared words. */
const NONE = "-";
/**
 * The add-on behind a whole integrations category, whatever a provider's own price says: every ads
 * and social provider is a connection of the Ads connector, so a provider priced "free" there by
 * mistake (r2's D1) is still swept as the Ads connector's.
 */
const CATEGORY_ADD_ON = { ads: "ads_connector" };
/** Integrations provider slug → the add-on behind it (its category's, or its price's), or NONE. */
const PROVIDER = new Map(
  INTEGRATION_DIRECTORY.map((e) => [
    e.slug,
    CATEGORY_ADD_ON[e.category] ?? (e.price.kind === "addOn" ? e.price.addOn : NONE),
  ]),
);
/** The providers' names of each add-on (Meta and TikTok of the Ads connector). */
const PROVIDER_NAMES = new Map();
for (const e of INTEGRATION_DIRECTORY) {
  const id = PROVIDER.get(e.slug);
  if (id !== NONE) PROVIDER_NAMES.set(id, [...(PROVIDER_NAMES.get(id) ?? []), e.name]);
}
/** The words that put a provider's name in an add-on's sentence (an ad, ads, advertising). */
const AD_WORD = /\bads?\b|\badvertis/i;

/* ------------------------------------------------------------------------- what a node is about */

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const known = (id) => (typeof id === "string" && Object.hasOwn(ADD_ONS, id) ? id : null);
const PAGE_HREF = /^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/pricing\/add-ons\/([a-z-]+)\/?(?:#.*)?$/;
const PROVIDER_HREF = /^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/integrations\/([a-z0-9-]+)\/?(?:#.*)?$/;

/** The add-on a node is about, NONE (about something else), or null (the enclosing node's). */
function subjectOf(node) {
  // The integrations' shared words (every card's line): each entry is about its own provider.
  if (node._type === "integrationsWords") return NONE;
  const byId = known(node.id) ?? known(node.addOn);
  if (byId) return byId;
  if (typeof node.slug === "string" && ADDON_OF[node.slug]) return ADDON_OF[node.slug];
  for (const key of ["name", "feature", "label"]) {
    const v = node[key];
    if (typeof v === "string" && NAMES.has(v.trim().toLowerCase()))
      return NAMES.get(v.trim().toLowerCase());
  }
  const href = typeof node.href === "string" ? PAGE_HREF.exec(node.href)?.[1] : undefined;
  if (href && ADDON_OF[href]) return ADDON_OF[href];
  for (const key of ["slug", "provider"]) {
    const v = node[key];
    if (typeof v === "string" && PROVIDER.has(v)) return PROVIDER.get(v);
  }
  const provider = typeof node.href === "string" ? PROVIDER_HREF.exec(node.href)?.[1] : undefined;
  return provider && PROVIDER.has(provider) ? PROVIDER.get(provider) : null;
}

/** The add-on whose own page (or whose provider's page) a document is, or null. */
function pageOf(doc) {
  if (typeof doc.path !== "string") return null;
  const slug = PAGE_HREF.exec(doc.path)?.[1];
  if (slug && ADDON_OF[slug]) return ADDON_OF[slug];
  const provider = PROVIDER_HREF.exec(doc.path)?.[1];
  const id = provider ? PROVIDER.get(provider) : undefined;
  return id && OFF_SALE.includes(id) ? id : null;
}

/** The add-on off sale a free text names (see the header), or null. */
function namedIn(text) {
  const t = text.toLowerCase();
  for (const id of OFF_SALE) {
    const slug = SLUG.get(id);
    if (t.includes(id) || (slug && t.includes(slug))) return id;
    for (const [name, of] of NAMES) if (of === id && t.includes(name)) return id;
    if (AD_WORD.test(text))
      for (const name of PROVIDER_NAMES.get(id) ?? [])
        if (new RegExp(`\\b${name}\\b`).test(text)) return id;
  }
  return null;
}

/* ----------------------------------------------------------------------------- what must not be */

/** A currency amount ("AED 199.00", "SAR 56") or a bare two-decimal amount ("169.00"). */
const AMOUNT = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩]/;
const BARE = /(?<![\d.,:{])\d{1,3}(?:,\d{3})*\.\d{2}(?![\d%])/;
/** Words that sell it, invite a demo of it, say it is Live or free, or count it in a plan. */
const SELLS = [
  [/\bBook a demo\b/i, "Book a demo"],
  [/\bis Live\b|^Live$/, "Live"],
  [/^Included\b/, "an Included cell"],
  [/\bfree to connect\b/i, "free to connect"],
  [/\bevery plan\b/i, "every plan"],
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

/** A cell that counts the add-on in a plan: "yes", true or "Included" (a comparison or table cell). */
const isIncluded = (c) =>
  c === true || (typeof c === "string" && /^(yes|true|included)$/i.test(c.trim()));

/** What is wrong with one free text that names an off-sale add-on (or is about one). */
function textFaultsOf(v, where) {
  const out = [];
  if (/\{\{(price|amount):/.test(v)) out.push(`${where}: a price token left: ${v}`);
  if (AMOUNT.test(v) || BARE.test(v)) out.push(`${where}: a price: ${v}`);
  for (const [re, what] of SELLS) if (re.test(v)) out.push(`${where}: ${what}: ${v.slice(0, 90)}`);
  return out;
}

/** Only the amounts (a translated draft: the words are checked in English). */
function amountTextFaultsOf(v, where) {
  return AMOUNT.test(v) || BARE.test(v) || /\{\{(price|amount):/.test(v)
    ? [`${where}: a price: ${v}`]
    : [];
}

/** The free texts of one node: its own strings and the strings of its arrays (chips, cells, lists). */
function textsOf(node, where) {
  const out = [];
  for (const [key, v] of Object.entries(node)) {
    if (SKIP.has(key) || key === "href") continue;
    if (typeof v === "string") out.push([v, `${where}.${key}`]);
    if (Array.isArray(v))
      v.forEach((c, i) => typeof c === "string" && out.push([c, `${where}.${key}[${i}]`]));
  }
  return out;
}

/** What is wrong with one node of an off-sale add-on (its own fields; children are walked). */
function faultsOf(node, where) {
  const out = [];
  const st = node.status;
  if (typeof st === "string" && LIVE_STATUS.has(st)) out.push(`${where}: status "${st}"`);
  if (isObj(st) && typeof st.kind === "string" && st.kind !== "coming")
    out.push(`${where}: status kind "${st.kind}"`);
  // A pricing card (it has its own id or slug) without a chip reads Live. A provider page's facts
  // panel has neither: its summary card draws the directory's own status chip.
  if (
    Array.isArray(node.facts) &&
    st === undefined &&
    (node.id !== undefined || node.slug !== undefined)
  )
    out.push(`${where}: a card with no Coming chip`);
  if (node.kind === "price" || node.kind === "included")
    out.push(`${where}: a cell of kind "${node.kind}"`);
  if (node.href === DEMO_HREF || node.href === START_TRIAL_HREF)
    out.push(`${where}: a link to ${node.href}`);
  if (node.action !== undefined) out.push(`${where}: an action (${JSON.stringify(node.action)})`);
  // A cell: its own kind, or its text or value, says yes (a title or a mark that says "yes" is words).
  if (node.kind === "yes" || isIncluded(node.text) || isIncluded(node.value))
    out.push(`${where}: an included cell (${JSON.stringify(node)})`);
  for (const [key, v] of Object.entries(node))
    if (Array.isArray(v) && !SKIP.has(key))
      v.forEach((c, i) => {
        if (isIncluded(c))
          out.push(`${where}.${key}[${i}]: an included cell (${JSON.stringify(c)})`);
      });
  if (typeof node.href === "string") out.push(...textFaultsOf(node.href, `${where}.href`));
  for (const [v, at] of textsOf(node, where)) out.push(...textFaultsOf(v, at));
  return [...new Set(out)];
}

/** Only the amounts (a translated draft: the words are checked in English). */
function amountFaultsOf(node, where) {
  return textsOf(node, where).flatMap(([v, at]) => amountTextFaultsOf(v, at));
}

/**
 * Walks a value; `owner` is the add-on the enclosing node is about. Returns the faults of the
 * off-sale add-ons and counts every node seen for each (`seen`). A node about something else still
 * has its free text read (`text`) wherever that text names an add-on off sale.
 */
function sweep(value, where, owner, seen, check = faultsOf, text = textFaultsOf) {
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
    } else
      for (const [s, sat] of textsOf(v, at)) {
        const named = namedIn(s);
        if (!named) continue;
        seen.set(named, (seen.get(named) ?? 0) + 1);
        faults.push(...text(s, `${sat} (names ${named})`));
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
          amountTextFaultsOf,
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

/** The faults of a probe page, swept as the landing documents are (resolved, with its own page). */
const probe = (doc) => sweep(resolved(doc), `${doc._type}:${doc.slug}`, pageOf(doc), new Map());
const assertCaught = (faults, wants, label) => {
  for (const want of wants)
    assert.ok(
      faults.some((f) => f.includes(want)),
      `${label}: missed "${want}" in:\n  ${faults.join("\n  ")}`,
    );
};

test("SURFACE SWEEP r3 probe p1: a comparison row that says yes (the guard of pricing.ts removed) fails", () => {
  // Without the guard in `addOnCell`, Pro and Business print price tokens (the resolver turns them into
  // "Not on sale yet") and Enterprise prints `true`, drawn as "yes": included on a plan.
  for (const yes of ["yes", true, "Included"]) {
    const page = {
      _type: "page",
      slug: "probe-p1",
      sections: [
        {
          _type: "pricingComparison",
          groups: [
            {
              rows: [
                {
                  feature: "Ads connector",
                  values: [
                    "Needs Pro",
                    { text: "{{price:addon.ads_connector.pro}}" },
                    { text: "{{price:addon.ads_connector.business}}" },
                    yes,
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    assertCaught(probe(page), ["an included cell"], `p1 ${String(yes)}`);
  }
});

test("SURFACE SWEEP r3 probe p2: a free-text FAQ that calls it Live, prices it or offers a demo fails", () => {
  for (const a of [
    "The Ads connector is Live at AED 169.00 a month on Pro. Book a demo.",
    "The Ads connector is Live on Pro. Book a demo.",
  ]) {
    const page = {
      _type: "page",
      slug: "probe-p2",
      sections: [{ _type: "faq", items: [{ q: "Can we run ads from the console?", a }] }],
    };
    const faults = probe(page);
    assertCaught(faults, ["Live", "Book a demo"], `p2 "${a}"`);
    if (a.includes("AED")) assertCaught(faults, ["a price"], `p2 "${a}"`);
  }
  // The same in a caption, a lede and a body; and other wording that sells it.
  for (const [key, text] of [
    ["caption", "The Ads connector is free to connect."],
    ["lede", "Switch on the Ads connector on every plan."],
    ["body", "Start your 14-day free trial of ads_connector today."],
    ["note", "Meta ads are added to your plan from Pro."],
  ]) {
    const faults = probe({ _type: "page", slug: "probe-p2b", sections: [{ [key]: text }] });
    assert.ok(faults.length > 0, `missed ${key}: ${text}`);
  }
  // In an Arabic draft, the amount beside its Arabic name fails as well.
  const ar = {
    _type: "page",
    slug: "probe-p2-ar",
    sections: [{ items: [{ a: "موصّل الإعلانات متاح بسعر AED 169.00 شهرياً." }] }],
  };
  const arFaults = sweep(ar, "ar", null, new Map(), amountFaultsOf, amountTextFaultsOf);
  assertCaught(arFaults, ["a price"], "p2 ar");
  // A text about something else, or about an add-on on sale, is left alone.
  for (const text of [
    "White label is Live at AED 199.00 a month. Book a demo.",
    "Message families on your own WhatsApp account, billed by Meta. Every plan.",
  ])
    assert.deepEqual(probe({ _type: "page", slug: "ok", sections: [{ body: text }] }), [], text);
});

test("SURFACE SWEEP r3 probe D1: the Meta and TikTok cards and pages sold as free on every plan fail", () => {
  const words = {
    _type: "integrationsWords",
    _key: "words",
    live: "Live",
    entries: [
      {
        slug: "meta",
        blurb: "Facebook and Instagram from your console.",
        price: "Free · every plan",
      },
      { slug: "stripe", blurb: "Take card payments.", price: "Free · every plan" },
    ],
  };
  const directory = {
    _type: "page",
    slug: "integrations",
    path: "/integrations",
    sections: [words],
  };
  assertCaught(probe(directory), ["entries[0].price: every plan"], "D1 card");
  assert.ok(!probe(directory).some((f) => f.includes("entries[1]")), "Stripe's card is free");
  const page = {
    _type: "page",
    slug: "integration-tiktok",
    path: "/integrations/tiktok",
    sections: [
      words,
      {
        _type: "integrationHero",
        provider: "tiktok",
        chips: ["Ads and social", "Every plan"],
        primary: { label: "Book a demo", href: DEMO_HREF },
        secondary: { label: "Start 14-day free trial", href: START_TRIAL_HREF },
      },
      {
        _type: "integrationBody",
        provider: "tiktok",
        faq: { items: [{ q: "Does it cost anything?", a: "No. It is free to connect." }] },
        side: { price: "Free · every plan", facts: [{ label: "Plans", value: "Every plan" }] },
      },
      { _type: "integrationsClose", primary: { label: "Book a demo", href: DEMO_HREF } },
    ],
  };
  const faults = probe(page);
  assertCaught(
    faults,
    [
      "chips[1]: every plan",
      "a link to /demo",
      "Book a demo",
      "a trial action",
      "free to connect",
      "side.price: every plan",
      "sections[3].primary",
    ],
    "D1 page",
  );
  // The live Stripe page of the same shapes is left alone (its card is free on every plan).
  const stripe = JSON.parse(
    JSON.stringify({ ...page, sections: page.sections.slice(1) })
      .replaceAll("tiktok", "stripe")
      .replaceAll("Ads and social", "Payments"),
  );
  assert.deepEqual(probe(stripe), []);
});

test("SURFACE SWEEP: the integrations directory and the Meta and TikTok pages are walked", () => {
  const seen = new Map();
  for (const path of ["/integrations", "/integrations/meta", "/integrations/tiktok"]) {
    const doc = ALL_DOCS.find((d) => d.path === path);
    assert.ok(doc, path);
    const before = seen.get("ads_connector") ?? 0;
    assert.deepEqual(sweep(resolved(doc), path, pageOf(doc), seen), [], path);
    assert.ok((seen.get("ads_connector") ?? 0) > before, `${path}: the Ads connector was not met`);
  }
  assert.equal(pageOf({ path: "/integrations/meta" }), "ads_connector");
  // The directory itself prices every ads and social provider by the Ads connector, never "free".
  const ads = INTEGRATION_DIRECTORY.filter((e) => e.category === "ads");
  assert.deepEqual(
    ads.map((e) => e.slug),
    ["meta", "tiktok"],
  );
  for (const e of ads) assert.deepEqual(e.price, { kind: "addOn", addOn: "ads_connector" }, e.slug);
  assert.equal(pageOf({ path: "/integrations/stripe" }), null);
  // No provider slug is also an add-on page slug (the two lookups never collide).
  for (const slug of PROVIDER.keys()) assert.equal(ADDON_OF[slug], undefined, slug);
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
