/**
 * The Apps store home (ACA-2603): its shelves are built on facts from the catalogue (free to
 * connect, add-ons on the invoice priced for a plan, coming), every status is the catalogue's
 * (or the Ops record's) answer and never a word written per app, no rating, "popular" label or
 * install count exists anywhere in the model or the page, the page document carries words for
 * exactly the seven shared categories (the Studio's list too), and the ink band's search finds an
 * app by the name the page shows.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const {
  APPS_STORE_PRICE_LINES,
  STORE_ADD_ON_IDS,
  addOnKey,
  addOnLandingStatus,
  addOnPriceLine,
  addOnStatus,
  priceLineText,
  pricedOn,
  slugOfAddOn,
  storeEnv,
  storeShelves,
} = await import("../lib/marketing/content/apps-store.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../components/land/sections/integrations/catalogue.ts");
const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../packages/academorix/domain/src/academy-plans.ts");
const { APP_STORE_CATEGORY_IDS, STORE_CATEGORY_OF_ADD_ON } =
  await import("../../../packages/academorix/domain/src/app-store.ts");
const { addOnChipKey, statusOf } =
  await import("../lib/marketing/content/docs/land/addons-prices.ts");
const { DOCS } = await import("../lib/marketing/content/docs/land/apps-store.ts");
const { codePriceTable } = await import("../lib/marketing/prices/book.ts");
const { fillSearchLine, findByName, foldName, requestWithName } =
  await import("../lib/apps-store/name-search.ts");

const doc = DOCS[0];
const home = doc.sections.find((s) => s._type === "appsStoreHome");
const ctx = { currency: "AED", table: codePriceTable(new Date("2026-12-01T00:00:00Z")) };
/** Development: every pilot switch of the store is on, so the landing's answer stands alone. */
const DEV = { env: "development" };
const PROD = { env: "production" };

describe("the shelves are built on the catalogue's facts", () => {
  const shelves = storeShelves(null, DEV);

  it("free to connect: every Live connection that is free to connect, and nothing else", () => {
    const want = INTEGRATION_DIRECTORY.filter(
      (e) => e.status === "live" && e.price.kind === "free",
    );
    assert.ok(want.length > 0);
    assert.deepEqual(
      shelves.free.map((e) => e.id),
      want.map((e) => e.slug),
    );
    for (const e of shelves.free) assert.equal(e.status, "live");
  });

  it("coming: every Coming connection, each with the catalogue's status", () => {
    const want = INTEGRATION_DIRECTORY.filter((e) => e.status === "coming").map((e) => e.slug);
    const got = shelves.coming.filter((e) => e.kind === "connection").map((e) => e.id);
    assert.deepEqual(got, want);
    for (const e of shelves.coming) assert.equal(e.status, "coming");
  });

  it("add-ons: only the store's add-ons (the shared category list files them), none Coming", () => {
    for (const a of shelves.addOns) {
      assert.notEqual(STORE_CATEGORY_OF_ADD_ON[a.id], null, a.id);
      assert.equal(a.category, STORE_CATEGORY_OF_ADD_ON[a.id]);
      assert.notEqual(a.status, "coming");
    }
    for (const id of ["extra_branch", "extra_academy", "extra_staff_login", "basic_look"])
      assert.ok(!shelves.addOns.some((a) => a.id === id), id);
  });

  it("an add-on's status is the landing's answer: Ops record first, then the owner's list, then the price book", () => {
    for (const id of STORE_ADD_ON_IDS) {
      const slug = slugOfAddOn(id);
      const state = ADD_ONS[id].launchState;
      const want = slug
        ? statusOf(slug, state === "live" ? "live" : "coming")
        : state === "live"
          ? "shipped"
          : "coming";
      assert.equal(addOnLandingStatus(id, null), want === "shipped" ? "live" : want, id);
      assert.equal(addOnStatus(id, null, DEV), addOnLandingStatus(id, null), `${id} development`);
    }
    // The Ops record wins: a record that says Coming moves the add-on to the Coming shelf.
    const slug = slugOfAddOn("payroll");
    assert.ok(slug);
    const record = new Map([[addOnChipKey(slug), "coming"]]);
    assert.equal(addOnStatus("payroll", record, DEV), "coming");
    const moved = storeShelves(record, DEV);
    assert.ok(!moved.addOns.some((a) => a.id === "payroll"));
    assert.ok(moved.coming.some((e) => e.kind === "addOn" && e.id === "payroll"));
    assert.equal(
      addOnStatus("payroll", new Map([[addOnChipKey(slug), "beta_invite"]]), DEV),
      "beta",
    );
  });

  it("an add-on is on a plan's shelf only when that plan sells it at a price", () => {
    for (const plan of ACADEMY_PLAN_IDS)
      for (const { addOn } of pricedOn(shelves.addOns, plan))
        assert.equal(ADD_ONS[addOn.id].perPlan[plan].kind, "price", `${addOn.id} on ${plan}`);
    // White label is not sold on Starter and included on Business.
    assert.ok(!pricedOn(shelves.addOns, "starter").some((p) => p.addOn.id === "white_label"));
    assert.ok(!pricedOn(shelves.addOns, "business").some((p) => p.addOn.id === "white_label"));
    assert.ok(pricedOn(shelves.addOns, "pro").some((p) => p.addOn.id === "white_label"));
  });
});

describe("in production, an app its pilot switch holds back is Coming on the home, never priced (ruling 3)", () => {
  /** The apps held by a switch that is off in production: [kind, id, switch]. */
  const HELD = [
    ["connection", "stripe", "apps.payments.live"],
    ["connection", "footbar", "wearables"],
    ["addOn", "payroll", "apps.payrollWps.live"],
    ["addOn", "live_streaming", "apps.liveStreaming.live"],
    ["addOn", "branded_app", "apps.brandedStoreApp.live"],
    ["addOn", "ads_connector", "apps.adsConnector.live"],
    ["addOn", "wearables", "wearables"],
  ];
  const shelves = storeShelves(null, PROD);
  const on = (list, kind, id) => list.some((e) => e.kind === kind && e.id === id);

  it("lists each on the Coming shelf as Coming, and on no other shelf", () => {
    for (const [kind, id] of HELD) {
      const e = shelves.coming.find((x) => x.kind === kind && x.id === id);
      assert.ok(e, `${id} is not on the Coming shelf`);
      assert.equal(e.status, "coming", id);
      assert.ok(!on(shelves.free, kind, id), `${id} is on the free shelf`);
      assert.ok(!on(shelves.addOns, kind, id), `${id} is on the add-on shelf`);
    }
    for (const e of [...shelves.free, ...shelves.addOns]) assert.notEqual(e.status, "coming", e.id);
  });

  it("prices none of them on any plan", () => {
    const held = new Set(HELD.filter(([kind]) => kind === "addOn").map(([, id]) => id));
    for (const plan of ACADEMY_PLAN_IDS)
      for (const { addOn } of pricedOn(shelves.addOns, plan))
        assert.ok(!held.has(addOn.id), `${addOn.id} is priced on ${plan} while Coming`);
  });

  it("an Ops chip cannot lift an app over its switch", () => {
    const slug = slugOfAddOn("payroll");
    assert.ok(slug);
    const record = new Map([[addOnChipKey(slug), "live"]]);
    assert.equal(addOnStatus("payroll", record, PROD), "coming");
    assert.ok(on(storeShelves(record, PROD).coming, "addOn", "payroll"));
  });

  it("each comes back with its switch, and with nothing else", () => {
    const opened = storeShelves(null, {
      env: "production",
      flagOverrides: { "apps.payrollWps.live": true, "apps.payments.live": true },
    });
    assert.ok(on(opened.addOns, "addOn", "payroll"));
    assert.ok(pricedOn(opened.addOns, "pro").some((p) => p.addOn.id === "payroll"));
    assert.ok(on(opened.free, "connection", "stripe"));
    assert.ok(on(opened.coming, "addOn", "live_streaming"));
    // Staging: the store's own switches are on; the Wearables module switch stays off there.
    const staging = storeShelves(null, { env: "staging" });
    assert.ok(on(staging.free, "connection", "stripe"));
    assert.ok(on(staging.coming, "addOn", "wearables"));
  });

  it("the page reads the environment it is served in, the more careful of the two variables", () => {
    assert.equal(storeEnv({}), "development");
    assert.equal(storeEnv({ ACADEMORIX_APP_ENV: "production" }), "production");
    assert.equal(storeEnv({ NEXT_PUBLIC_APP_ENV: "prod" }), "production");
    assert.equal(
      storeEnv({ ACADEMORIX_APP_ENV: "staging", NEXT_PUBLIC_APP_ENV: "production" }),
      "production",
    );
    assert.equal(
      storeEnv({ ACADEMORIX_APP_ENV: "development", NEXT_PUBLIC_APP_ENV: "staging" }),
      "staging",
    );
    const code = readFileSync(
      join(WEB, "components", "land", "sections", "apps-store", "home.tsx"),
      "utf8",
    );
    assert.match(code, /storeShelves\(record, \{\s*env: storeEnv\(\{/);
    assert.match(code, /ACADEMORIX_APP_ENV: process\.env\.ACADEMORIX_APP_ENV/);
    assert.match(code, /NEXT_PUBLIC_APP_ENV: process\.env\.NEXT_PUBLIC_APP_ENV/);
  });
});

describe("prices come from the price book, in integer minor units through the one money function", () => {
  it("every add-on of the store sold at a price on a plan has a price line", () => {
    for (const id of STORE_ADD_ON_IDS)
      for (const plan of ACADEMY_PLAN_IDS) {
        const on = ADD_ONS[id].perPlan[plan];
        const line = addOnPriceLine(id, plan);
        if (on.kind !== "price") assert.equal(line, null, `${id} on ${plan}`);
        else assert.ok(line, `${id} on ${plan} has no price line: add a pattern first`);
      }
  });

  it("picks the pattern from the price book's shape", () => {
    assert.deepEqual(addOnPriceLine("own_domain", "pro"), {
      line: "month",
      price: "addon.own_domain.pro",
    });
    assert.deepEqual(addOnPriceLine("whatsapp_number", "pro"), {
      line: "monthSetup",
      price: "addon.whatsapp_number.pro",
      setup: "addon.whatsapp_number.pro.setup",
    });
    assert.equal(addOnPriceLine("branded_app", "business")?.line, "yearSetup");
    assert.equal(addOnPriceLine("guided_onboarding", "pro")?.line, "once");
    assert.deepEqual(addOnPriceLine("payroll", "pro"), {
      line: "employees",
      price: "addon.payroll.pro",
      unit: "addon.payroll.pro.unit",
      count: ADD_ONS.payroll.perPlan.pro.includedUnits,
    });
    assert.equal(addOnPriceLine("background_checks", "pro")?.line, "check");
    assert.equal(addOnPriceLine("wearables", "pro")?.line, "athlete");
    assert.equal(addOnPriceLine("white_label", "business"), null);
    assert.equal(addOnPriceLine("sms_sender_ae", "pro"), null);
  });

  it("writes the price with its currency code and every decimal, from the price table", () => {
    const parts = addOnPriceLine("own_domain", "pro");
    const minor = ctx.table["addon.own_domain.pro"].AED;
    assert.ok(Number.isInteger(minor));
    const text = priceLineText(home.priceLines.month, parts, ctx);
    // The code and the figure never part at a line end: a no-break space between them.
    assert.equal(text, `AED\u00a0${(minor / 100).toFixed(2)} a month`);
    const payroll = priceLineText(home.priceLines.employees, addOnPriceLine("payroll", "pro"), ctx);
    assert.match(payroll, /^AED\s\d+\.\d{2} a month for \d+ employees, then AED\s\d+\.\d{2} each$/);
  });

  it("leaves a price out rather than guess it", () => {
    const missing = [];
    const text = priceLineText(
      home.priceLines.month,
      { line: "month", price: "addon.nothing.pro" },
      { ...ctx, onMissing: (k) => missing.push(k) },
    );
    assert.equal(text, "a month");
    assert.deepEqual(missing, ["addon.nothing.pro"]);
  });
});

describe("no ratings, no popularity, no install counts", () => {
  const BANNED =
    /rating|stars|popular|install(?:s|ed)?Count|installs|downloads|reviewCount|ranking/i;

  it("the model's entries carry only what the catalogue holds", () => {
    const shelves = storeShelves(null, DEV);
    for (const e of [...shelves.free, ...shelves.addOns, ...shelves.coming]) {
      const keys = Object.keys(e).sort();
      assert.deepEqual(
        keys,
        e.kind === "connection"
          ? ["id", "kind", "name", "status"]
          : ["category", "id", "kind", "status"],
      );
    }
  });

  it("no source of the store names one", () => {
    const files = [
      join(WEB, "lib", "marketing", "content", "apps-store.ts"),
      join(WEB, "lib", "apps-store", "hosts.mjs"),
      join(WEB, "lib", "marketing", "content", "schema", "land", "apps-store.ts"),
      ...readdirSync(join(WEB, "components", "land", "sections", "apps-store")).map((f) =>
        join(WEB, "components", "land", "sections", "apps-store", f),
      ),
    ];
    for (const f of files) {
      const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      assert.doesNotMatch(code, BANNED, f);
    }
  });

  it("the page's words promise none", () => {
    assert.doesNotMatch(
      JSON.stringify(doc),
      /popular|rated|rating|installs|most used|best seller/i,
    );
  });
});

describe("the page document: words only, for the shared categories", () => {
  it("names exactly the seven categories of @academorix/domain, in their order", () => {
    assert.deepEqual(
      home.categories.items.map((c) => c.category),
      [...APP_STORE_CATEGORY_IDS],
    );
    for (const c of home.categories.items) assert.ok(c.name && c.lede, c.category);
  });

  it("names every add-on of the store, once", () => {
    const keys = home.addOnNames.map((n) => n.addOn);
    assert.equal(new Set(keys).size, keys.length);
    assert.deepEqual([...keys].sort(), STORE_ADD_ON_IDS.map(addOnKey).sort());
  });

  it("has a pattern for every price line, keeping its tokens", () => {
    assert.deepEqual(Object.keys(home.priceLines).sort(), [...APPS_STORE_PRICE_LINES].sort());
    for (const [line, pattern] of Object.entries(home.priceLines))
      assert.match(
        pattern,
        line === "check" || line === "athlete" ? /\{unit\}/ : /\{price\}/,
        line,
      );
  });

  it("names the plans of the price book, in its order", () => {
    assert.deepEqual(
      home.plans.map((p) => p.plan),
      [...ACADEMY_PLAN_IDS],
    );
  });

  it("holds no status, price or app list of its own (those come from the catalogue)", () => {
    const text = JSON.stringify(home);
    assert.doesNotMatch(text, /AED\s\d|\d+\.\d{2}/);
    assert.ok(!("entries" in home) && !("apps" in home));
    assert.deepEqual(Object.keys(home.statusWords).sort(), ["beta", "coming", "live"]);
  });

  it("is served at /store, kept out of search until the store opens, and asks through hello@", () => {
    assert.equal(doc.path, "/store");
    assert.equal(doc.seo.noIndex, true);
    assert.match(home.request.action.href, /^mailto:hello@academorix\.com\?/);
    assert.equal(home.bar.signIn.href, "console:/sign-in");
    assert.equal(home.bar.startTrial.href, "console:/sign-up");
  });

  it("keeps Sign in and Book a demo in the store's header (CTO ruling 5)", () => {
    assert.equal(home.bar.signIn.label, "Sign in");
    assert.equal(home.bar.bookDemo.label, "Book a demo");
    assert.equal(home.bar.bookDemo.href, "/demo");
    const code = readFileSync(
      join(WEB, "components", "land", "sections", "apps-store", "home.tsx"),
      "utf8",
    );
    for (const action of ["signIn", "startTrial", "bookDemo"])
      assert.match(code, new RegExp(`onLanding\\(section\\.bar\\.${action}\\.href\\)`), action);
    // No action hides at a width: the header wraps instead.
    assert.doesNotMatch(code, /max-sm:hidden|hidden sm:/);
  });

  it("is sport-agnostic: the sessions category is Sessions and events (CTO ruling 2)", () => {
    const sessions = home.categories.items.find((c) => c.category === "pitch");
    assert.equal(sessions?.name, "Sessions and events");
    for (const c of home.categories.items)
      assert.doesNotMatch(`${c.name} ${c.lede}`, /pitch|football|court|field/i, c.category);
  });

  it("the Studio's category list is the shared list", () => {
    const studio = readFileSync(
      join(WEB, "..", "studio", "schemaTypes", "sections", "land", "apps-store.ts"),
      "utf8",
    );
    const list = studio.match(/const CATEGORIES = \[([^\]]*)\]/);
    assert.ok(list, "the Studio schema names its categories in one list");
    assert.deepEqual(
      [...list[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]),
      [...APP_STORE_CATEGORY_IDS],
    );
  });

  it("carries the search's words, each with the token the page fills", () => {
    const w = home.search;
    assert.ok(w.label && w.placeholder && w.empty.body && w.empty.request);
    assert.equal(w.key, "/");
    assert.match(w.results, /\{query\}/);
    assert.match(w.count, /\{count\}/);
    assert.match(w.empty.title, /\{query\}/);
    assert.match(w.empty.seeAll, /\{count\}/);
  });
});

describe("the ink band holds the search, which finds apps by the name the page shows", () => {
  const entries = [
    { key: "connection:odoo", name: "Odoo" },
    { key: "connection:meta", name: "Meta" },
    { key: "addOn:own_domain", name: "Own domain" },
    { key: "addOn:email_sender", name: "Own email sender" },
    { key: "addOn:payroll", name: "الرواتب" },
  ];

  it("folds case, accents, spaces, Arabic vowel marks and the tatweel", () => {
    assert.equal(foldName("  ODÓO  ", "en"), "odoo");
    assert.equal(foldName("Own   domain", "en"), "own domain");
    assert.equal(foldName("الرَّوَاتِب", "ar"), "الرواتب");
    assert.equal(foldName("الرواتــب", "ar"), "الرواتب");
  });

  it("finds by any part of the name, in the shelves' order, ranking nothing", () => {
    assert.deepEqual(
      findByName(entries, "own", "en").map((e) => e.key),
      ["addOn:own_domain", "addOn:email_sender"],
    );
    assert.deepEqual(
      findByName(entries, "odóo", "en").map((e) => e.key),
      ["connection:odoo"],
    );
    assert.deepEqual(
      findByName(entries, "الرَّواتب", "ar").map((e) => e.key),
      ["addOn:payroll"],
    );
    assert.deepEqual(findByName(entries, "zoom", "en"), []);
  });

  it("an empty search finds nothing: the shelves are the whole store", () => {
    assert.deepEqual(findByName(entries, "", "en"), []);
    assert.deepEqual(findByName(entries, "   ", "en"), []);
  });

  it("says what it searched, and keeps every other brace", () => {
    assert.equal(
      fillSearchLine(home.search.results, { query: "Zoom", count: "0" }),
      "Results for Zoom",
    );
    assert.equal(fillSearchLine("{count} {price}", { query: "x", count: "3" }), "3 {price}");
  });

  it("an empty result asks for the typed name through the request band's address", () => {
    const href = home.request.action.href;
    assert.equal(
      requestWithName(href, " Zoom "),
      "mailto:hello@academorix.com?subject=App%20request%3A%20Zoom",
    );
    assert.equal(requestWithName(href, ""), href);
    assert.equal(requestWithName("/contact", "Zoom"), "/contact");
    assert.equal(
      requestWithName("mailto:hello@academorix.com", "a&b"),
      "mailto:hello@academorix.com?subject=a%26b",
    );
  });

  it("the home draws the search inside the night band, from the shelves' apps, without prices", () => {
    const dir = join(WEB, "components", "land", "sections", "apps-store");
    const homeCode = readFileSync(join(dir, "home.tsx"), "utf8");
    const band = homeCode.match(/<Section[^>]*tone="night"[^>]*>([\s\S]*?)<\/Section>/);
    assert.ok(band, "the title's section is on the night tone");
    assert.match(band[1], /<StoreSearch\b/);
    const searchable = homeCode.match(/const searchable[\s\S]*?\n\n/);
    assert.ok(searchable);
    assert.match(
      searchable[0],
      /\.\.\.shelves\.free,\s*\.\.\.shelves\.addOns,\s*\.\.\.shelves\.coming/,
    );
    assert.doesNotMatch(searchable[0], /price/i);
    const search = readFileSync(join(dir, "store-search.tsx"), "utf8").replace(
      /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
      "",
    );
    assert.match(search, /role="search"/);
    assert.match(search, /<Label className="sr-only">\{words\.label\}<\/Label>/);
    assert.match(search, /aria-live="polite"/);
    assert.match(search, /findByName\(/);
    assert.doesNotMatch(search, /price/i);
  });
});
