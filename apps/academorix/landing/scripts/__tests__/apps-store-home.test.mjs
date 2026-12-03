/**
 * The Apps store home (ACA-2603): its shelves are built on facts from the catalogue (free to
 * connect, add-ons on the invoice priced for a plan, coming), every status is the catalogue's
 * (or the Ops record's) answer and never a word written per app, no rating, "popular" label or
 * install count exists anywhere in the model or the page, the page document carries words for
 * exactly the seven shared categories (the Studio's list too), and the ink band holds the search
 * (its matching is tested in `apps-store-search.test.mjs`).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const {
  APPS_STORE_PRICE_LINES,
  STORE_ADD_ON_IDS,
  addOnKey,
  addOnLandingStatus,
  storeAddOnConfig,
  addOnPriceLine,
  addOnStatus,
  priceLineText,
  pricedOn,
  slugOfAddOn,
  storeEnv,
  storeShelves,
} = await import("../../src/constants/marketing/content/apps-store.constant.ts");
const appsStore = await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { storeAvailabilityIn, storePageApps } =
  await import("../../src/functions/apps-store/catalogue.function.ts");
const { PHOTOS } = await import("../../src/functions/marketing/photos.function.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/academy-plans.ts");
const { APP_STORE_CATEGORY_IDS, STORE_CATEGORY_OF_ADD_ON } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-store.ts");
const { addOnChipKey, statusOf } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/apps-store.constant.ts");
const { codePriceTable } = await import("../../src/constants/marketing/prices/book.constant.ts");
const { fillSearchLine } = await import("../../src/functions/apps-store/search.function.ts");

const doc = DOCS[0];
const home = doc.sections.find((s) => s._type === "appsStoreHome");
const ctx = { currency: "AED", table: codePriceTable(new Date("2026-12-01T00:00:00Z")) };
/** Development: every pilot switch of the store is on, so the landing's answer stands alone. */
const DEV = { env: "development" };
const PROD = { env: "production" };
const STORE_ENVS = ["development", "staging", "production"];
/** Every app as the store's pages build it, each with its availability per environment. */
const pageApps = storePageApps(null);
/** An app's status where the store is read (the one status source, pilot switches included). */
const statusIn = (id, env) => {
  const app = pageApps.find((a) => a.id === id);
  return app ? storeAvailabilityIn(app, env).status : null;
};
/** What a card's fact reads from an app where the store is read. */
const factSource = (app, env = "development") => ({
  availability: storeAvailabilityIn(app, env),
  requirements: app.requirements,
});

describe("the shelves are built on the catalogue's facts", () => {
  const shelves = storeShelves(null, DEV);

  it("free on every plan: every Live connection that is free to connect or included, and nothing else", () => {
    const want = INTEGRATION_DIRECTORY.filter(
      (e) => e.status === "live" && (e.price.kind === "free" || e.price.kind === "included"),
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
      // The store reads its own environment's configuration (ACA-2971 lt5): Own WhatsApp number is
      // Coming on the landing (production's) and Live in development (staging's values).
      assert.equal(
        addOnStatus(id, null, DEV),
        addOnLandingStatus(id, null, storeAddOnConfig(DEV.env)),
        `${id} development`,
      );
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
    const slug = slugOfAddOn("live_streaming");
    assert.ok(slug);
    const record = new Map([[addOnChipKey(slug), "live"]]);
    assert.equal(addOnStatus("live_streaming", record, PROD), "coming");
    assert.ok(on(storeShelves(record, PROD).coming, "addOn", "live_streaming"));
  });

  it("Payroll and WPS is no longer held: its switch is on in production (CTO ruling 2 Dec 2026, FIG-88)", () => {
    assert.ok(on(shelves.addOns, "addOn", "payroll"));
    assert.ok(!on(shelves.coming, "addOn", "payroll"));
    assert.ok(pricedOn(shelves.addOns, "pro").some((p) => p.addOn.id === "payroll"));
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
      join(WEB, "src", "components", "land", "sections", "apps-store", "home.tsx"),
      "utf8",
    );
    // read once, for the shelves and for every card, spotlight and sample row alike (the store's
    // kit, ACA-2604, draws the cards and facts with the page's environment)
    const kit = readFileSync(
      join(WEB, "src", "components", "land", "sections", "apps-store", "kit.tsx"),
      "utf8",
    );
    assert.match(code, /const env = storeEnv\(\{/);
    assert.match(code, /storeShelves\(record, \{ env \}\)/);
    assert.match(code, /makeStoreKit\(\{ section, apps, env, ctx, locale(, appHref)? \}\)/);
    assert.match(kit, /availability: storeAvailabilityIn\(app, env\)/);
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
      join(WEB, "src", "constants", "marketing", "content", "apps-store.constant.ts"),
      join(WEB, "src", "functions", "apps-store", "hosts.function.mjs"),
      join(
        WEB,
        "src",
        "constants",
        "marketing",
        "content",
        "schema",
        "land",
        "apps-store.constant.ts",
      ),
      ...readdirSync(join(WEB, "src", "components", "land", "sections", "apps-store")).map((f) =>
        join(WEB, "src", "components", "land", "sections", "apps-store", f),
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

  it("is served at /store, kept out of search until the store opens, and asks through the request dialog", () => {
    assert.equal(doc.path, "/store");
    assert.equal(doc.seo.noIndex, true);
    // ACA-2607: the request opens the dialog (#request), no longer a mail to hello@.
    assert.equal(home.request.action.href, "#request");
    assert.equal(home.bar.signIn.href, "console:/sign-in");
    assert.equal(home.bar.bookDemo.href, "/demo");
  });
});

describe("the visual wave: the home's facts (ACA-2603 a5, boards AppsStoreHome v94)", () => {
  const { storeFact, pricedOnSomePlan, storeCategoryCounts, storeSpotlights, storeSampleRows } =
    appsStore;

  it("the free shelf holds every Live connection that is free or that every plan includes", () => {
    const shelves = storeShelves(null, DEV);
    const want = INTEGRATION_DIRECTORY.filter(
      (e) => e.status === "live" && (e.price.kind === "free" || e.price.kind === "included"),
    ).map((e) => e.slug);
    assert.deepEqual(
      shelves.free.map((e) => e.id),
      want,
    );
    assert.ok(want.includes("resend") && want.includes("uae-pass"));
  });

  it("a card's fact is the catalogue's: price line, free, included, the plan it needs", () => {
    const apps = storePageApps(null);
    const app = (id) => apps.find((a) => a.id === id);
    const ownDomain = storeFact(factSource(app("own-domain")), "pro");
    assert.equal(ownDomain.kind, "price");
    assert.equal(ownDomain.parts.line, "month");
    assert.equal(ownDomain.parts.price, "addon.own_domain.pro");
    assert.deepEqual(storeFact(factSource(app("own-domain")), "business"), {
      kind: "includedOn",
      plan: "business",
    });
    assert.deepEqual(storeFact(factSource(app("stripe")), "pro"), { kind: "free" });
    assert.deepEqual(storeFact(factSource(app("resend")), "starter"), { kind: "included" });
    assert.deepEqual(storeFact(factSource(app("white-label")), "starter"), {
      kind: "needs",
      plan: "pro",
    });
    // an amount agreed in a contract is never shown, nor guessed
    assert.equal(storeFact(factSource(app("sms-sender-ae")), "pro"), null);
  });

  it("a Coming app never states a price, on any plan, wherever it is Coming", () => {
    let coming = 0;
    for (const env of STORE_ENVS)
      for (const a of pageApps) {
        if (storeAvailabilityIn(a, env).status !== "coming") continue;
        coming += 1;
        for (const plan of ACADEMY_PLAN_IDS)
          assert.equal(storeFact(factSource(a, env), plan), null, `${env} ${a.id} ${plan}`);
      }
    assert.ok(coming > 0, "the catalogue has Coming apps to check");
    const held = { availability: { status: "coming" }, requirements: { minimumPlan: "pro" } };
    assert.equal(storeFact(held, "starter"), null, "not even the plan it needs");
  });

  it("an app its pilot switch holds back in production states no price there", () => {
    for (const a of pageApps) {
      if (a.pilotFlag === null || statusIn(a.id, "production") !== "coming") continue;
      for (const plan of ACADEMY_PLAN_IDS)
        assert.equal(storeFact(factSource(a, "production"), plan), null, `${a.id} ${plan}`);
    }
  });

  it("the add-on shelf holds only add-ons some plan sells at a price", () => {
    const shelf = pricedOnSomePlan(storeShelves(null, DEV).addOns);
    for (const a of shelf)
      assert.ok(
        ACADEMY_PLAN_IDS.some((p) => addOnPriceLine(a.id, p) !== null),
        a.id,
      );
    assert.ok(!shelf.some((a) => a.id === "sms_sender_ae" || a.id === "sms_sender_sa"));
  });

  it("category counts are apps the catalogue files there, summing to every app", () => {
    const apps = storePageApps(null);
    const counts = storeCategoryCounts(apps);
    assert.deepEqual(Object.keys(counts), [...APP_STORE_CATEGORY_IDS]);
    assert.equal(
      Object.values(counts).reduce((a, b) => a + b, 0),
      apps.length,
    );
  });

  it("spotlights: Live apps and named adults only; the document's two qualify", () => {
    const live = (id) => (id === "coming-app" ? "coming" : "live");
    const adult = (photo) => photo === "img-035";
    assert.deepEqual(
      storeSpotlights(
        [
          { app: "own-domain", photo: "img-035" },
          { app: "coming-app", photo: "img-035" },
          { app: "own-domain", photo: "img-001" },
        ],
        live,
        adult,
      ),
      [{ app: "own-domain", photo: "img-035" }],
    );
    assert.equal(home.spotlight.items.length, 2);
    for (const spot of home.spotlight.items) {
      for (const env of STORE_ENVS)
        assert.equal(statusIn(spot.app, env), "live", `${env} ${spot.app}`);
      assert.ok(PHOTOS[spot.photo]?.person, `${spot.photo} names an adult`);
      assert.ok(!PHOTOS[spot.photo].roles.includes("athlete"), spot.photo);
    }
    assert.deepEqual(
      home.spotlight.items.map((s) => s.app),
      ["own-domain", "sms-sender-ae"],
    );
  });

  it("the hero's sample rows name Live apps of the catalogue; the picture is a library scene", () => {
    const rows = storeSampleRows(home.hero.panel.rows, (id) => statusIn(id, "development"));
    assert.equal(rows.length, home.hero.panel.rows.length);
    assert.ok(rows.some((r) => r.state === "added"));
    assert.equal(
      storeSampleRows([{ app: "wearables" }], () => "coming").length,
      0,
      "a Coming app never sits in the sample",
    );
    assert.equal(PHOTOS[home.hero.photo].kind, "scene");
    for (const host of JSON.stringify(home).match(/[a-z]+\.elitesports\.[a-z]+/g) ?? [])
      assert.match(host, /\.example$/, "sample addresses are .example, never a real domain");
  });

  it("every new word has its tokens; no app list, status or price lives in content", () => {
    assert.ok(home.hero.toast.line.includes("{name}") && home.hero.toast.line.includes("{price}"));
    assert.ok(home.categories.count.includes("{count}"));
    assert.ok(home.cards.includedOn.includes("{plan}") && home.cards.needs.includes("{plan}"));
    assert.ok(home.partners.all.label.includes("{count}"));
    assert.ok(home.footer.copyright.includes("{year}"));
    assert.equal(home.bar.bookDemo.href, "/demo");
    assert.equal(
      home.categories.items.find((c) => c.category === "pitch").name,
      "Sessions and events",
    );
  });

  it("the Studio's category list is the shared one of @academorix/domain", () => {
    const studio = readFileSync(
      join(
        WEB,
        "..",
        "cms",
        "src",
        "constants",
        "schema-types",
        "sections",
        "land",
        "apps-store.ts",
      ),
      "utf8",
    );
    const list = studio.match(/export const APPS_STORE_CATEGORY_KEYS = \[([^\]]*)\]/);
    assert.ok(list, "the Studio names its category list");
    assert.deepEqual(
      [...list[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]),
      [...APP_STORE_CATEGORY_IDS],
    );
    assert.match(studio, /str\("category", \{ required: true, list: CATEGORIES \}\)/);
    const schema = readFileSync(
      join(
        WEB,
        "src",
        "constants",
        "marketing",
        "content",
        "schema",
        "land",
        "apps-store.constant.ts",
      ),
      "utf8",
    );
    // the content type is the shared list itself, never a copy
    assert.match(schema, /export type AppsStoreCategoryKey = AppStoreCategoryId;/);
  });

  it("the page draws the board: tiles, plan choice, C1 motion, store patterns, no stand-ins", () => {
    const dir = join(WEB, "src", "components", "land", "sections", "apps-store");
    // the home, the store's kit (cards, tiles, facts) and its frame (header, slab, footer; ACA-2604)
    const src = ["home.tsx", "kit.tsx", "chrome.tsx"]
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    assert.match(src, /<StorePlan initial=\{FIRST_PLAN\}>/);
    assert.match(src, /<StorePlanPicker[^>]*label=\{section\.bar\.plan\}/);
    assert.match(src, /<Stagger as="ul"/, "cards rise into place (C1)");
    assert.match(readFileSync(join(dir, "parts.tsx"), "utf8"), /<Roll value=\{text\} \/>/);
    assert.match(src, /<AppTile name=\{app\.icon\.name\}/);
    assert.match(src, /storeSpotlights\(section\.spotlight\.items, appStatus, adultPhoto\)/);
    assert.match(src, /kind="lk-cta"/);
    assert.doesNotMatch(src, /_blob|PENDING-/);
    const css = readFileSync(join(WEB, "src", "styles", "land", "apps-store.css"), "utf8");
    for (const plan of ACADEMY_PLAN_IDS)
      assert.ok(
        css.includes(`:root[data-store-plan="${plan}"] [data-plan]:not([data-plan="${plan}"])`),
        plan,
      );
    // without script the first choice shows, and it is the page's first plan
    assert.ok(css.includes(':root:not([data-store-plan]) [data-plan]:not([data-plan="pro"])'));
    assert.match(src, /const FIRST_PLAN: AcademyPlanId = "pro";/);
    // the choice lives on the root, never on a box around the sections (they keep their panels)
    const plan = readFileSync(join(dir, "plan.tsx"), "utf8");
    assert.match(plan, /document\.documentElement/);
    assert.doesNotMatch(plan, /<div[^>]*data-store-plan/);
    assert.match(css, /border-radius: var\(--radius-app-tile\)/);
    assert.match(
      readFileSync(join(WEB, "src", "styles", "globals.css"), "utf8"),
      /@import "\.\/land\/apps-store\.css";/,
    );
    for (const f of ["apps-3d-a-light.png", "apps-3d-a-dark.png"])
      assert.ok(existsSync(join(WEB, "public", "brand", "apps-store", f)), f);
    // never ship the pictures the lead removed (children's faces, the replaced desk photo)
    for (const stem of ["apps-scene-156", "apps-scene-157", "apps-staff-yusuf-desk"])
      assert.ok(!existsSync(join(WEB, "public", "brand", "apps-store", `${stem}.webp`)), stem);
  });

  it("the store header keeps Sign in and Book a demo at every width, phone included", () => {
    const dir = join(WEB, "src", "components", "land", "sections", "apps-store");
    // the store's one header (ACA-2604: shared by the home and the category pages)
    const src = readFileSync(join(dir, "chrome.tsx"), "utf8");
    assert.match(readFileSync(join(dir, "home.tsx"), "utf8"), /<StoreHeader\b/);
    assert.match(readFileSync(join(dir, "category.tsx"), "utf8"), /<StoreHeader\b/);
    for (const track of ["cta.store.signIn", "cta.store.bookDemo"]) {
      const tag = src.match(
        new RegExp(`<Cta\\b[^>]*track="${track.replaceAll(".", "\\.")}"[^>]*>`),
      );
      assert.ok(tag, track);
      assert.doesNotMatch(tag[0], /hidden/, `${track} is never hidden by width`);
    }
    // the actions wrap to their own row on a phone rather than hiding or scrolling sideways
    assert.match(src, /<span className="as-bar-actions ms-auto flex items-center gap-2">/);
    const css = readFileSync(join(WEB, "src", "styles", "land", "apps-store.css"), "utf8");
    assert.match(
      css,
      /@media \(max-width: 639px\) \{\s*\.as-bar \{\s*flex-wrap: wrap;[^}]*\}\s*\.as-bar-actions \{\s*flex-wrap: wrap;/,
    );
  });

  it("keeps Sign in and Book a demo in the store's header (CTO ruling 5)", () => {
    assert.equal(home.bar.signIn.label, "Sign in");
    assert.equal(home.bar.bookDemo.label, "Book a demo");
    assert.equal(home.bar.bookDemo.href, "/demo");
    // the store's one header (./chrome.tsx, ACA-2604), drawn by the home
    const code = readFileSync(
      join(WEB, "src", "components", "land", "sections", "apps-store", "chrome.tsx"),
      "utf8",
    );
    for (const action of ["signIn", "bookDemo"])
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

describe("the ink band holds the search, over the shelves' apps", () => {
  it("says what it searched, and keeps every other brace", () => {
    assert.equal(
      fillSearchLine(home.search.results, { query: "Zoom", count: "0" }),
      "Results for Zoom",
    );
    assert.equal(fillSearchLine("{count} {price}", { query: "x", count: "3" }), "3 {price}");
  });

  it("the home draws the search inside the night band, from the shelves' apps, without prices", () => {
    const dir = join(WEB, "src", "components", "land", "sections", "apps-store");
    const homeCode = readFileSync(join(dir, "home.tsx"), "utf8");
    const band = homeCode.match(/<Section[^>]*tone="night"[^>]*>([\s\S]*?)<\/Section>/);
    assert.ok(band, "the title's section is on the night tone");
    assert.match(band[1], /<StoreSearch\b/);
    // the store's kit builds the search's apps for every store page (ACA-2604)
    const kitCode = readFileSync(join(dir, "kit.tsx"), "utf8");
    const searchable = kitCode.match(/const searchable[\s\S]*?\n\n/);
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
    assert.match(search, /searchStore\(index, applied\)/);
    assert.doesNotMatch(search, /price/i);
  });
});
