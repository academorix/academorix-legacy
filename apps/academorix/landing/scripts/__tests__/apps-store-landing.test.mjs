/**
 * The landing's Apps page (ACA-2608; boards AppsStoreLanding, Dark and Phone P1-P2; apps/academorix/docs/src/internal/standards/ui.md
 * "Landing Apps page"): /product/apps is one `appsLanding` section (the intro with the app shelf, three
 * cards, the works-with strip, the store band) and no price table; the shelf's amounts and total are
 * the price book's integer minor units summed in one currency and printed by the one money function;
 * a Coming app (its pilot switch off in the environment, or the status source's answer) is never drawn
 * on or priced; the cards' fragments, the strip and the counts are the catalogue's for the
 * environment; every store link follows the store's production switch (none where it is closed), in
 * the page and in the Product menu.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(join(WEB, rel), "utf8");

const {
  LANDING_SEARCH_MAX,
  landingCounts,
  landingPartners,
  landingPlanRows,
  landingSearch,
  landingShelf,
  landingStore,
  requestPrice,
  shelfAmount,
  shelfTotal,
} = await import("../../src/functions/apps-store/landing.function.ts");
const { STORE_HOME_HREF, isStoreLink, resolveStoreLink, storeHostName } =
  await import("../../src/functions/apps-store/hosts.function.mjs");
const { storePageApps } = await import("../../src/functions/apps-store/catalogue.function.ts");
const { storeFactSourceIn, storeListedApps } =
  await import("../../src/functions/apps-store/category.function.ts");
const { storeSearchIndex } = await import("../../src/functions/apps-store/search-data.function.ts");
const { PROVIDER_MARKS } = await import("../../src/components/land/kit/provider-marks.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { APP_STORE_CATEGORIES } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-store.ts");
const { codePriceTable } = await import("../../src/constants/marketing/prices/book.constant.ts");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/tours-grow.constant.ts");
const { NAVIGATION } = await import("../../src/constants/marketing/content/navigation.constant.ts");
const { withoutClosedStore } =
  await import("../../src/constants/marketing/content/nav-filter.constant.ts");
const { localizeHrefs } = await import("../../src/functions/i18n/content.function.ts");
const { PRODUCT_BAR_PAGES } = await import("../../src/functions/marketing/product-bar.function.ts");
const { PHOTOS } = await import("../../src/functions/marketing/photos.function.ts");
const AR = await import("../../src/constants/marketing/content/ar/land/tours-grow.constant.ts");
const RU = await import("../../src/constants/marketing/content/ru/land/tours-grow.constant.ts");

const doc = DOCS.find((d) => d.path === "/product/apps");
const section = doc.sections.find((s) => s._type === "appsLanding");
const apps = storePageApps(null);
/** The environment most tests read (staging and dev serve every app whose switch is on there). */
const ENV = "development";
const sourceIn = (env) => (entry) => storeFactSourceIn(entry, env);
const sourceOf = sourceIn(ENV);
const byId = new Map(apps.map((a) => [a.id, a]));
const statusOf = (id) => (byId.has(id) ? sourceOf(byId.get(id)).availability.status : null);
/** The same answers, but `target` is Coming (its switch off, or the status source says so). */
const comingFor = (target) => (entry) =>
  entry.id === target
    ? { availability: { status: "coming" }, requirements: entry.requirements }
    : sourceOf(entry);
const table = codePriceTable(new Date("2026-12-01T00:00:00Z"));
const ctx = { currency: "AED", table };

/** Every string in a value, deep. */
const strings = (v, out = []) => {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
};

describe("the page document: a short overview, words only", () => {
  it("is one appsLanding section: no price table, governance, developer cards or next cards", () => {
    assert.ok(doc, "the /product/apps document");
    assert.deepEqual(
      doc.sections.map((s) => s._type),
      ["appsLanding"],
    );
  });

  it("holds no amount, no store address and no status word: those are the catalogue's", () => {
    const all = strings(section).join("\n");
    assert.doesNotMatch(all, /\bAED\s?\d|\d+\.\d{2}\b/, "a typed amount");
    assert.doesNotMatch(all, /apps\.academorix\.com|store:\//, "a typed store address");
    assert.doesNotMatch(all, /\b(Live|Coming|Beta)\b/, "a typed status");
    assert.equal(section.hero.demo.href, "/demo");
    assert.equal(section.cards.anchor, "marketplace");
  });

  it("names catalogue apps on the shelf and in the cards, and a named adult who asks", () => {
    const ids = new Set(apps.map((a) => a.id));
    for (const a of section.shelf.apps) assert.ok(ids.has(a.app), a.app);
    assert.ok(ids.has(section.cards.price.app));
    assert.ok(ids.has(section.cards.request.app));
    assert.ok(PHOTOS[section.cards.request.photo]?.person, "the request's photo names an adult");
  });

  it("has every new string in Arabic and Russian, and the title's mark in both", () => {
    const want = [
      section.hero.title,
      section.hero.lede,
      section.hero.store,
      section.hero.notes.price,
      section.shelf.total,
      section.shelf.label,
      section.shelf.labelNone,
      section.cards.lede,
      section.cards.search.title,
      section.cards.search.body,
      section.cards.search.foot,
      section.cards.price.body,
      section.cards.request.body,
      section.cards.request.name,
      section.cards.request.asks,
      section.cards.request.who,
      section.cards.request.priceOn,
      section.cards.request.review,
      section.cards.request.decline,
      section.band.eyebrow,
      section.band.title,
      section.band.body,
      section.band.action,
    ];
    for (const s of want) {
      assert.ok(AR.STRINGS[s], `ar: ${s}`);
      assert.ok(RU.STRINGS[s], `ru: ${s}`);
    }
    assert.ok(AR.STRINGS[section.hero.title].includes(AR.MARKS[section.hero.title]));
    assert.ok(RU.STRINGS[section.hero.title].includes(RU.MARKS[section.hero.title]));
    for (const k of want)
      for (const token of k.match(/\{\{?[a-z]+\}?\}/g) ?? []) {
        assert.ok(AR.STRINGS[k].includes(token), `ar keeps ${token}: ${k}`);
        assert.ok(RU.STRINGS[k].includes(token), `ru keeps ${token}: ${k}`);
      }
  });
});

describe("the app shelf: facts from the catalogue, the total from the price book", () => {
  const tiles = landingShelf(section.shelf.apps, apps, sourceOf, section.shelf.plan);

  it("keeps the content's order and leaves out an unknown or repeated id", () => {
    const got = landingShelf(
      [{ app: "own-domain", on: true }, { app: "no-such-app" }, { app: "own-domain" }],
      apps,
      sourceOf,
      "pro",
    );
    assert.deepEqual(
      got.map((t) => t.entry.id),
      ["own-domain"],
    );
    assert.deepEqual(
      tiles.map((t) => t.entry.id),
      section.shelf.apps.map((a) => a.app).filter((id) => statusOf(id) !== null),
    );
  });

  it("sums the switched-on apps in integer minor units: the board's line is computed, never typed", () => {
    const total = shelfTotal(tiles, ctx);
    assert.ok(total);
    assert.equal(total.currency, "AED");
    const want =
      ADD_ONS.own_domain.perPlan.pro.amount.AED + ADD_ONS.email_sender.perPlan.pro.amount.AED;
    assert.equal(total.minor, want);
    assert.ok(Number.isInteger(total.minor));
    assert.deepEqual(
      total.lines.map((l) => [l.id, l.key, l.minor]),
      [
        ["own-domain", "addon.own_domain.pro", ADD_ONS.own_domain.perPlan.pro.amount.AED],
        ["email-sender", "addon.email_sender.pro", ADD_ONS.email_sender.perPlan.pro.amount.AED],
      ],
    );
    // Today's price book: AED 29.00 + AED 149.00 = AED 178.00 a month on Pro.
    assert.equal(shelfAmount(total.minor, total.currency), `AED ${(want / 100).toFixed(2)}`);
    assert.match(shelfAmount(2900, "AED"), /^AED\s29\.00$/);
  });

  it("never draws a Coming app on, never prices it, never sums it", () => {
    const got = landingShelf(
      [{ app: "own-domain", on: true }],
      apps,
      comingFor("own-domain"),
      "pro",
    );
    assert.equal(got.length, 1);
    assert.equal(got[0].status, "coming");
    assert.equal(got[0].on, false);
    assert.equal(got[0].fact, null);
    assert.equal(shelfTotal(got, ctx), null);
    // Live streaming is Coming in production while its pilot switch is off there: the same rule,
    // read from the catalogue for that environment, not from a list.
    const ls = landingShelf(
      [{ app: "live-streaming", on: true }],
      apps,
      sourceIn("production"),
      "pro",
    );
    assert.equal(ls[0].status, "coming");
    assert.equal(ls[0].on, false);
    assert.equal(ls[0].fact, null);
    assert.equal(shelfTotal(ls, ctx), null);
  });

  it("sums only a flat monthly price: free, included and off apps add nothing", () => {
    const got = landingShelf(
      [
        { app: "google-calendar", on: true },
        { app: "own-domain", on: true },
      ],
      apps,
      sourceOf,
      "business",
    );
    assert.equal(got[0].fact?.kind, "free");
    assert.notEqual(got[1].fact?.kind, "price", "Business includes Own domain");
    assert.equal(shelfTotal(got, ctx), null);
    const off = landingShelf([{ app: "own-domain" }], apps, sourceOf, "pro");
    assert.equal(shelfTotal(off, ctx), null);
  });

  it("prints every line and the total in one currency: the book's AED when the visitor's lacks one", () => {
    const partial = {
      ...table,
      "addon.email_sender.pro": { AED: table["addon.email_sender.pro"].AED },
    };
    const total = shelfTotal(tiles, { currency: "USD", table: partial });
    assert.ok(total);
    assert.equal(total.currency, "AED");
    const usd = shelfTotal(tiles, { currency: "USD", table });
    if (usd && usd.currency === "USD")
      assert.equal(
        usd.minor,
        table["addon.own_domain.pro"].USD + table["addon.email_sender.pro"].USD,
      );
  });
});

describe("the cards' fragments: the store's search, the price book, a priced request", () => {
  it("search: the store's own search, at most two results, the count of every match", () => {
    // The index the store's pages build: the apps the store lists, each under the name it shows.
    const index = storeSearchIndex(
      storeListedApps(apps, ENV).map((a) => ({ id: a.entry.id, name: a.entry.name.en })),
    );
    const found = landingSearch(index, section.cards.search.query);
    assert.ok(found.count >= 1);
    assert.ok(found.hits.length <= LANDING_SEARCH_MAX);
    assert.equal(found.hits[0].id, "odoo");
  });

  it("price by plan: each plan that has the app, never a plan that does not sell it", () => {
    const entry = apps.find((a) => a.id === "email-sender");
    const rows = landingPlanRows(sourceOf(entry));
    assert.deepEqual(
      rows.map((r) => [r.plan, r.kind]),
      [
        ["starter", "price"],
        ["pro", "price"],
        ["business", "included"],
        ["enterprise", "included"],
      ],
    );
    const wl = apps.find((a) => a.id === "white-label");
    assert.ok(!landingPlanRows(sourceOf(wl)).some((r) => r.plan === "starter"));
    assert.deepEqual(landingPlanRows(comingFor("email-sender")(entry)), []);
  });

  it("request: only a Live or Beta app priced on the plan carries a price to approve", () => {
    const entry = apps.find((a) => a.id === "email-sender");
    assert.equal(requestPrice(sourceOf(entry), "pro")?.price, "addon.email_sender.pro");
    assert.equal(requestPrice(sourceOf(entry), "business"), null);
    assert.equal(requestPrice(comingFor("email-sender")(entry), "pro"), null);
  });
});

describe("the works-with strip and the band's counts", () => {
  it("lists every Live connection with an approved mark, in the catalogue's order", () => {
    const got = landingPartners(apps, sourceOf);
    assert.ok(got.length > 0);
    const want = apps.filter(
      (a) =>
        a.ref.kind === "connection" &&
        a.icon.kind === "mark" &&
        Object.hasOwn(PROVIDER_MARKS, a.icon.partner) &&
        statusOf(a.id) === "live",
    );
    assert.deepEqual(
      got.map((a) => a.id),
      want.map((a) => a.id),
    );
    for (const a of got) assert.notEqual(statusOf(a.id), "coming");
    assert.ok(!got.some((a) => a.ref.kind === "addOn"), "our own apps are not partners");
    // In production a connection its switch holds back is Coming there, so it leaves the strip.
    const prod = sourceIn("production");
    for (const a of landingPartners(apps, prod)) assert.equal(prod(a).availability.status, "live");
  });

  it("counts the apps the store lists and the shared list's categories", () => {
    const counts = landingCounts(apps, ENV);
    assert.ok(counts.apps > 0);
    assert.equal(counts.apps, storeListedApps(apps, ENV).length);
    assert.equal(
      landingCounts(apps, "production").apps,
      storeListedApps(apps, "production").length,
    );
    assert.equal(counts.categories, APP_STORE_CATEGORIES.length);
    assert.ok(INTEGRATION_DIRECTORY.length > 0, "the strip's link counts the directory");
  });
});

describe("the store's switch: no link to an address that answers 404", () => {
  it("draws no store link in production while the store is closed", () => {
    const prod = landingStore("en", "en", {
      appEnv: "production",
      storeUrl: "https://apps.academorix.com",
    });
    assert.deepEqual(prod, { href: null, host: null });
  });

  it("links the store's own address with the language prefix where it serves", () => {
    const staging = { appEnv: "staging", storeUrl: "https://apps-staging.academorix.com" };
    assert.deepEqual(landingStore("en", "en", staging), {
      href: "https://apps-staging.academorix.com/",
      host: "apps-staging.academorix.com",
    });
    assert.equal(landingStore("ar", "en", staging).href, "https://apps-staging.academorix.com/ar");
    // dev and previews have no store host: the store is /store on the landing's host
    assert.deepEqual(landingStore("ar", "en", { appEnv: "development", storeUrl: undefined }), {
      href: "/ar/store",
      host: null,
    });
  });

  it("resolves only a store link, keeps a store page's path and drops query, fragment and //", () => {
    assert.ok(isStoreLink(STORE_HOME_HREF));
    assert.ok(!isStoreLink("/store"));
    assert.equal(resolveStoreLink("store:/", "", null, false), null);
    assert.equal(resolveStoreLink("/pricing", "", null, true), null);
    assert.equal(
      resolveStoreLink(
        "store:/category/reach-families?x=1#y",
        "/ar",
        "https://apps.academorix.com",
        true,
      ),
      "https://apps.academorix.com/ar/category/reach-families",
    );
    assert.equal(resolveStoreLink("store://evil.example", "", null, true), null);
    assert.equal(storeHostName(null), null);
  });

  it("content store links resolve per build: the store, or the landing's Apps page where it is closed", () => {
    const before = process.env.NEXT_PUBLIC_APP_ENV;
    const beforeUrl = process.env.NEXT_PUBLIC_APPS_STORE_URL;
    try {
      delete process.env.NEXT_PUBLIC_APPS_STORE_URL;
      process.env.NEXT_PUBLIC_APP_ENV = "staging";
      assert.equal(localizeHrefs({ href: "store:/" }, "ar").href, "/ar/store");
      process.env.NEXT_PUBLIC_APP_ENV = "production";
      assert.equal(localizeHrefs({ href: "store:/" }, "en").href, "/product/apps");
      assert.equal(localizeHrefs({ href: "store:/" }, "ar").href, "/ar/product/apps");
      assert.equal(localizeHrefs({ href: "/pricing" }, "ar").href, "/ar/pricing");
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = before;
      if (beforeUrl !== undefined) process.env.NEXT_PUBLIC_APPS_STORE_URL = beforeUrl;
    }
  });

  it("the Product menu carries the store link after Apps and integrations, and loses it where closed", () => {
    const product = NAVIGATION.menus.find((m) => m.key === "product");
    const items = product.groups.find((g) => g.key === "platform-and-scale").items;
    const at = items.findIndex((i) => i.href === STORE_HOME_HREF);
    assert.ok(at > 0, "the store item");
    assert.equal(items[at - 1].href, "/product/apps");
    const links = (nav) => strings(nav).filter((s) => isStoreLink(s));
    assert.ok(links(NAVIGATION).length > 0);
    assert.deepEqual(links(withoutClosedStore(NAVIGATION, false)), []);
    assert.equal(withoutClosedStore(NAVIGATION, true), NAVIGATION);
  });
});

describe("the page's code: facts only from the catalogue, the switch respected", () => {
  const src = read("src/components/land/sections/apps-store/landing.tsx");

  it("types no amount, currency, status or store address", () => {
    assert.doesNotMatch(src, /["'`]AED|\d+\.\d{2}|apps\.academorix\.com/);
    assert.doesNotMatch(src, />\s*(Live|Coming|Beta)\s*</);
    assert.doesNotMatch(src, /data-plan=/, "the store's plan picker does not run on the landing");
  });

  it("keeps every switched-on tile on a phone, so each amount of the total has its tile", () => {
    const css = read("src/styles/land/apps-store.css");
    assert.match(css, /\.al-tile:nth-child\(n \+ 5\):not\(\.is-on\)\s*\{\s*display: none;/);
    assert.doesNotMatch(css, /\.al-tile:nth-child\(n \+ 5\)\s*\{/);
  });

  it("reads the store link through the switch and the amounts through the price helpers", () => {
    assert.match(src, /landingStore\(/);
    assert.match(src, /storeEnv\(/, "the environment, read as the store reads it");
    assert.match(src, /kit\.factSource/, "one answer per app: the store kit's");
    assert.match(src, /storeHref \? \(/);
    assert.match(src, /shelfTotal\(/);
    assert.match(src, /shelfAmount\(/);
    assert.doesNotMatch(src, /Intl\.NumberFormat/);
  });

  it("is registered, mirrored in the Studio and the product bar's topics reach existing places", () => {
    assert.match(
      read("src/components/land/sections/apps-store/index.tsx"),
      /appsLanding: AppsLandingBlock/,
    );
    const studio = readFileSync(
      join(WEB, "../cms/src/constants/schema-types/sections/land/apps-store.ts"),
      "utf8",
    );
    assert.match(studio, /defineSection\(\s*"appsLanding"/);
    const bar = PRODUCT_BAR_PAGES.find((p) => p.address === "/product/apps");
    for (const t of bar.topics)
      if (t.id) assert.equal(t.id, section.cards.anchor, `topic ${t.label} lands on the page`);
      else assert.match(t.href, /^\/(pricing\/add-ons|integrations)/);
  });
});
