/**
 * The Apps store's category page (ACA-2604; board AppsStoreCategory): which apps a category lists,
 * the works-with filter (the partners the listed apps work with, plus our own account), the price
 * filter and the sort read for the chosen plan, prices from the price book only, status from the one
 * status source for the environment the page is served in (an app its pilot switch holds back is
 * Coming there, listed but never priced), the banner's facts, "Also useful", the header's search,
 * the page document's words for every one of the seven shared categories, and its Russian and
 * Arabic words where the store says a shared word differently ("Paid", the breadcrumb's name). No
 * ranking: A to Z or free first only.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const category = await import("../../src/functions/apps-store/category.function.ts");
const {
  NO_FILTER,
  OUR_ACCOUNT,
  alsoUseful,
  categoryApps,
  categoryItem,
  categoryServices,
  matchesFilter,
  priceMix,
  sortItems,
  storeListed,
  storeListedApps,
  storeFactSourceIn,
  storePriceKind,
  worksWithOptions,
} = category;
const { storeAvailabilityIn, storePageApps } =
  await import("../../src/functions/apps-store/catalogue.function.ts");
const { storeAppStatus } = await import("../../src/functions/apps-store/store-status.function.ts");
const { storeOrigin, storeUrl } = await import("../../src/functions/apps-store/hosts.function.mjs");
const { addOnChipKey } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const { pilotFlagOn, pilotSwitchOf, priceLineText, slugOfAddOn, storeCategoryCounts, storeFact } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/apps-store.constant.ts");
const { codePriceTable } = await import("../../src/constants/marketing/prices/book.constant.ts");
const { priceText } = await import("../../src/constants/marketing/prices/money.constant.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/academy-plans.ts");
const { APP_STORE_CATEGORIES, APP_STORE_CATEGORY_IDS, appStoreCategoryBySlug } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-store.ts");

const { translate } = await import("../../src/constants/marketing/content/translate.constant.ts");
const { toDictionary } =
  await import("../../src/constants/marketing/content/dictionaries.constant.ts");
const ruDict = await import("../../src/constants/marketing/content/ru/index.ts");
const arDict = await import("../../src/constants/marketing/content/ar/index.ts");

const home = DOCS[0].sections.find((s) => s._type === "appsStoreHome");
const ctx = { currency: "AED", table: codePriceTable(new Date("2026-12-01T00:00:00Z")) };

/**
 * The page's own build: the apps with the record, listed for an environment (development, where
 * every pilot switch of the store is on, unless a test names another), each with its status there.
 */
function build(record = null, env = "development") {
  const apps = storePageApps(record);
  const statusOf = (id) => {
    const app = apps.find((a) => a.id === id);
    return app ? storeAvailabilityIn(app, env).status : null;
  };
  const listed = storeListedApps(apps, env);
  return { apps, listed, statusOf };
}
/** What a fact reads from a catalogue app in an environment. */
const sourceOf = (app, env = "development") => storeFactSourceIn(app, env);
const named = (a) => a.entry.name.en;
const itemsOf = (apps) => apps.map((a) => categoryItem(a, named(a)));

describe("the category pages are the shared list's", () => {
  it("one page per category of @academorix/domain, at its slug; Sessions and events stays", () => {
    assert.deepEqual(
      APP_STORE_CATEGORIES.map((c) => c.id),
      [...APP_STORE_CATEGORY_IDS],
    );
    assert.equal(appStoreCategoryBySlug("reach-families")?.id, "reach");
    assert.equal(appStoreCategoryBySlug("sessions-and-events")?.id, "pitch");
    assert.equal(appStoreCategoryBySlug("on-the-pitch"), null);
    const src = readFileSync(
      join(WEB, "src/app/[locale]/(apps-store)/store/category/[slug]/page.tsx"),
      "utf8",
    );
    assert.match(src, /APP_STORE_CATEGORIES\.map\(\(c\) => \(\{ slug: c\.slug \}\)\)/);
    assert.match(src, /appStoreCategoryBySlug\(slug\)/);
    assert.match(src, /storeOpen\(process\.env\.NEXT_PUBLIC_APP_ENV\)/);
    assert.ok(
      existsSync(
        join(WEB, "src/app/[locale]/(apps-store)/store/category/[slug]/opengraph-image.tsx"),
      ),
    );
  });

  it("the address is the store host's own /category/<slug>, /store/category/<slug> elsewhere", () => {
    const origin = storeOrigin("https://apps.academorix.com");
    assert.equal(
      storeUrl("/category/reach-families", "", origin),
      "https://apps.academorix.com/category/reach-families",
    );
    assert.equal(
      storeUrl("/category/reach-families", "/ar", origin),
      "https://apps.academorix.com/ar/category/reach-families",
    );
    assert.equal(storeUrl("/category/reach-families", "", null), "/store/category/reach-families");
  });

  it("the page document has every category's words, rules, also-useful apps and stages", () => {
    const { listed } = build();
    const ids = new Set(storePageApps(null).map((a) => a.id));
    assert.deepEqual(
      home.categories.items.map((c) => c.category),
      [...APP_STORE_CATEGORY_IDS],
    );
    for (const c of home.categories.items) {
      assert.ok(c.name && c.lede && c.alsoTitle && c.rulesTitle, c.category);
      assert.equal(c.rules.length, 3, c.category);
      for (const r of c.rules) {
        assert.ok(["shield", "lock", "log", "eye", "key"].includes(r.icon), r.icon);
        assert.ok(r.title && r.body, c.category);
      }
      assert.ok(c.also.length > 0 && c.also.length <= 4, c.category);
      // every "Also useful" id is a listed app of another category: content never names a stale app
      const also = alsoUseful(c.also, listed, c.category);
      assert.deepEqual(
        also.map((a) => a.entry.id),
        c.also,
        c.category,
      );
      for (const s of c.stages ?? []) {
        assert.ok(ids.has(s.app), s.app);
        assert.equal(storePageApps(null).find((a) => a.id === s.app).category, c.category, s.app);
      }
    }
  });

  it("the page's words carry their tokens and promise no ranking", () => {
    const p = home.categoryPage;
    assert.match(p.facts.apps, /\{count\}/);
    assert.match(p.facts.services, /\{count\}/);
    assert.match(p.facts.service, /\{name\}/);
    assert.match(p.filter.shown, /\{count\}/);
    assert.ok(home.search.placeholderShort);
    const words = JSON.stringify([p, home.categories.items]).toLowerCase();
    for (const bad of ["popular", "most used", "top rated", "rating", "best seller", "installs"])
      assert.ok(!words.includes(bad), bad);
    assert.deepEqual(Object.keys(p.filter.sorts), ["az", "free"]);
  });
});

describe("which apps a category lists", () => {
  it("a Coming app is listed (with no price on any plan); a contract-only add-on is not", () => {
    const apps = storePageApps(null);
    const app = (id) => sourceOf(apps.find((a) => a.id === id));
    assert.equal(app("whatsapp").availability.status, "coming");
    assert.equal(storeListed(app("whatsapp")), true);
    for (const plan of ACADEMY_PLAN_IDS)
      assert.equal(storePriceKind(app("whatsapp"), plan), "none");
    // every plan leaves the own SMS sender to a contract: no amount anywhere, so it is not listed
    assert.equal(storeListed(app("sms-sender-ae")), false);
    assert.equal(storeListed(app("sms-sender-sa")), false);
    // included on Business: listed, and free there
    assert.equal(storeListed(app("developer-api")), true);
    assert.equal(storePriceKind(app("developer-api"), "business"), "free");
    assert.equal(storePriceKind(app("developer-api"), "starter"), "none");
  });

  it("Reach families lists its catalogue apps, contract-only add-ons left out", () => {
    const { listed } = build();
    const reach = categoryApps(listed, "reach").map((a) => a.entry.id);
    const want = storePageApps(null)
      .filter((a) => a.category === "reach" && !a.id.startsWith("sms-sender"))
      .map((a) => a.id);
    assert.deepEqual(reach, want);
    assert.ok(reach.includes("resend") && reach.includes("whatsapp-number"));
  });

  it("the home's category counts are the numbers the category pages list", () => {
    const { listed } = build();
    const counts = storeCategoryCounts(listed.map((a) => a.entry));
    for (const id of APP_STORE_CATEGORY_IDS)
      assert.equal(counts[id], categoryApps(listed, id).length, id);
    assert.equal(
      Object.values(counts).reduce((a, b) => a + b, 0),
      listed.length,
    );
  });
});

describe("status comes from the one status source", () => {
  it("each listed app carries the status the landing's Coming badges use, in every environment", () => {
    for (const env of ["development", "staging", "production"]) {
      const { listed } = build(null, env);
      for (const a of listed) {
        assert.equal(a.status, storeAppStatus(a.entry.ref, env), `${a.entry.id} ${env}`);
        assert.equal(a.source.availability, storeAvailabilityIn(a.entry, env));
      }
    }
  });

  it("an app its pilot switch holds back is Coming there: listed, never priced (CTO ruling 3)", () => {
    const { listed } = build(null, "production");
    let held = 0;
    for (const a of listed) {
      const key = pilotSwitchOf(a.entry.ref);
      if (key === null || pilotFlagOn(key, "production")) continue;
      held += 1;
      assert.equal(a.status, "coming", a.entry.id);
      const item = categoryItem(a, named(a));
      for (const plan of ACADEMY_PLAN_IDS) assert.equal(item.price[plan], "none", a.entry.id);
    }
    assert.ok(held > 0, "production holds some app back while its switch is off");
    // Payments, the Ads connector and Live streaming show Coming while their switches are off
    for (const id of ["stripe", "ads-connector", "live-streaming", "wearables", "payroll"]) {
      const app = listed.find((a) => a.entry.id === id);
      assert.ok(app, id);
      assert.equal(app.status, "coming", id);
    }
  });

  it("an Ops record that says Coming makes the app Coming on the page, with no price", () => {
    const slug = slugOfAddOn("whatsapp_number");
    assert.ok(slug);
    const record = new Map([[addOnChipKey(slug), "coming"]]);
    const { listed } = build(record);
    const app = categoryApps(listed, "reach").find((a) => a.entry.id === "whatsapp-number");
    assert.ok(app);
    assert.equal(app.status, "coming");
    const item = categoryItem(app, named(app));
    for (const plan of ACADEMY_PLAN_IDS) assert.equal(item.price[plan], "none", plan);
    for (const plan of ACADEMY_PLAN_IDS) assert.equal(storeFact(app.source, plan), null);
  });
});

describe("prices come from the price book, for the chosen plan", () => {
  it("an app is paid on a plan exactly when the price book sells it there at a price", () => {
    const { listed } = build();
    for (const a of listed) {
      const item = categoryItem(a, named(a));
      for (const plan of ACADEMY_PLAN_IDS) {
        const fact = storeFact(a.source, plan);
        assert.equal(item.price[plan] === "paid", fact?.kind === "price", `${a.entry.id} ${plan}`);
        if (a.entry.ref.kind === "addOn" && item.price[plan] === "paid")
          assert.equal(ADD_ONS[a.entry.ref.id].perPlan[plan].kind, "price", a.entry.id);
      }
    }
  });

  it("writes the price in AED with two decimals through the one money function", () => {
    const apps = storePageApps(null);
    // Own email sender: priced on Pro, included on Business. (Own WhatsApp number, the example
    // before, is Coming with no price in the store while production has no WhatsApp number,
    // ACA-2971.)
    const sender = apps.find((a) => a.id === "email-sender");
    const fact = storeFact(sourceOf(sender), "pro");
    assert.equal(fact.kind, "price");
    const text = priceLineText(home.priceLines[fact.parts.line], fact.parts, ctx);
    const book = ADD_ONS.email_sender.perPlan.pro;
    assert.equal(book.kind, "price");
    assert.ok(text.includes(priceText(book.amount.AED, "AED")), text);
    assert.match(text, /AED\s\d{1,3}(,\d{3})*\.\d{2}/);
    // included on Business: free there, never an amount
    assert.equal(ADD_ONS.email_sender.perPlan.business.kind, "included");
    assert.equal(
      categoryItem({ entry: sender, status: "live", source: sourceOf(sender) }, "x").price.business,
      "free",
    );
    // Own WhatsApp number: Coming in production (no WhatsApp number there), so no price on any
    // plan; priced from the price book where the environment has one (staging, development: their
    // own configuration, ACA-2971 lt5).
    const wa = apps.find((a) => a.id === "whatsapp-number");
    for (const plan of ACADEMY_PLAN_IDS)
      assert.equal(storeFact(sourceOf(wa, "production"), plan), null, plan);
    for (const env of ["staging", "development"]) {
      const envFact = storeFact(sourceOf(wa, env), "starter");
      assert.equal(envFact?.kind, "price", env);
      assert.equal(envFact.parts.price, "addon.whatsapp_number.starter", env);
    }
  });

  it("the plan can be changed at every width: below lg the filter row carries the picker", () => {
    const dir = join(WEB, "src/components/land/sections/apps-store");
    const chrome = readFileSync(join(dir, "chrome.tsx"), "utf8");
    const page = readFileSync(join(dir, "category.tsx"), "utf8");
    const browse = readFileSync(join(dir, "category-client.tsx"), "utf8");
    // the header's picker hides below lg ...
    assert.match(chrome, /<StorePlanPicker className="max-lg:hidden"/);
    // ... so the page hands the filter row the same picker, shown only there
    assert.match(
      page,
      /planPicker=\{\s*<StorePlanPicker className="lg:hidden" label=\{section\.bar\.plan\} plans=\{kit\.plans\} \/>/,
    );
    assert.match(browse, /<span aria-hidden="true" className="as-ct-grow" \/>\s*\{planPicker\}/);
  });
});

describe("the works-with filter", () => {
  const { listed } = build();
  const reach = categoryApps(listed, "reach");
  const options = worksWithOptions(reach);
  const items = itemsOf(reach);

  it("is our own account first, then every partner of the listed apps in the catalogue's order", () => {
    assert.equal(options[0].key, OUR_ACCOUNT);
    const partners = [];
    for (const a of reach)
      for (const p of a.entry.worksWith) if (!partners.includes(p.key)) partners.push(p.key);
    assert.deepEqual(
      options.slice(1).map((o) => o.key),
      partners,
    );
    for (const key of ["unifonic", "twilio", "resend", "whatsapp"])
      assert.ok(partners.includes(key), key);
    // partner names are the catalogue's product names
    for (const o of options.slice(1)) {
      const p = reach.flatMap((a) => a.entry.worksWith).find((w) => w.key === o.key);
      assert.equal(o.name, p.name);
    }
  });

  it("each choice shows exactly the apps it powers, and never nothing", () => {
    for (const o of options) {
      assert.ok(o.apps.length > 0, o.key);
      const shown = items.filter((i) => matchesFilter(i, { partner: o.key, price: "any" }, "pro"));
      assert.deepEqual(
        shown.map((i) => i.id),
        [...o.apps],
        o.key,
      );
    }
  });

  it("our own account is the apps we run ourselves (add-ons), a partner's the apps that name it", () => {
    const ours = items.filter((i) =>
      matchesFilter(i, { partner: OUR_ACCOUNT, price: "any" }, "pro"),
    );
    for (const i of ours)
      assert.ok(reach.find((a) => a.entry.id === i.id).entry.ref.kind === "addOn");
    const twilio = items.filter((i) =>
      matchesFilter(i, { partner: "twilio", price: "any" }, "pro"),
    );
    assert.deepEqual(
      twilio.map((i) => i.id),
      ["twilio"],
    );
  });

  it("All and Any show every listed app", () => {
    assert.equal(items.filter((i) => matchesFilter(i, NO_FILTER, "starter")).length, items.length);
  });

  it("the price filter reads the chosen plan: free, paid, and a Coming app under neither", () => {
    for (const plan of ACADEMY_PLAN_IDS) {
      const free = items.filter((i) => matchesFilter(i, { partner: "all", price: "free" }, plan));
      const paid = items.filter((i) => matchesFilter(i, { partner: "all", price: "paid" }, plan));
      for (const i of free) assert.equal(i.price[plan], "free");
      for (const i of paid) assert.equal(i.price[plan], "paid");
      // Coming apps (the WhatsApp connection) are under neither.
      for (const id of ["whatsapp"])
        assert.ok(!free.some((i) => i.id === id) && !paid.some((i) => i.id === id), id);
    }
    // Own WhatsApp number is Coming in production (no WhatsApp number there, ACA-2971 lt5): under
    // neither there, whatever the plan.
    const prod = itemsOf(categoryApps(build(null, "production").listed, "reach"));
    for (const plan of ACADEMY_PLAN_IDS)
      for (const price of ["free", "paid"])
        assert.ok(
          !prod
            .filter((i) => matchesFilter(i, { partner: "all", price }, plan))
            .some((i) => i.id === "whatsapp-number"),
          `${plan} ${price}`,
        );
    // Paid on Pro, included on Business: Own email sender (Your brand).
    const brand = itemsOf(categoryApps(listed, "brand"));
    const proPaid = brand.filter((i) => matchesFilter(i, { partner: "all", price: "paid" }, "pro"));
    assert.ok(proPaid.some((i) => i.id === "email-sender"));
    const bizPaid = brand.filter((i) =>
      matchesFilter(i, { partner: "all", price: "paid" }, "business"),
    );
    assert.ok(!bizPaid.some((i) => i.id === "email-sender"), "included on Business");
  });
});

describe("the order and the banner", () => {
  const { listed } = build();
  const reach = categoryApps(listed, "reach");
  const items = itemsOf(reach);

  it("sorts A to Z in the page's language, or free first, then paid, then no price", () => {
    const az = sortItems(items, "az", "pro", "en").map((i) => i.name);
    assert.deepEqual(
      az,
      [...az].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })),
    );
    const rank = { free: 0, paid: 1, none: 2 };
    const free = sortItems(items, "free", "pro", "en");
    for (let i = 1; i < free.length; i++)
      assert.ok(rank[free[i - 1].price.pro] <= rank[free[i].price.pro]);
    // the same input in another order gives the same order: nothing but the name and price decides
    assert.deepEqual(
      sortItems([...items].reverse(), "az", "pro", "ar").map((i) => i.id),
      sortItems(items, "az", "pro", "ar").map((i) => i.id),
    );
  });

  it("the banner's facts: the apps listed, the services by name, the price mix per plan", () => {
    const services = categoryServices(worksWithOptions(reach));
    assert.ok(!services.includes(""));
    assert.ok(services.includes("Twilio") && services.includes("Resend"));
    // In production every reach app with a price is free on Pro while Own WhatsApp number is
    // Coming there (ACA-2971); where it is Live (development, staging) it is paid on Pro.
    const prodReach = itemsOf(categoryApps(build(null, "production").listed, "reach"));
    assert.equal(priceMix(prodReach, "pro"), "free");
    assert.equal(priceMix(items, "pro"), "mixed");
    assert.equal(priceMix([], "pro"), null);
    const onlyFree = items.filter((i) => i.price.pro === "free");
    assert.equal(priceMix(onlyFree, "pro"), "free");
    const sender = itemsOf(categoryApps(listed, "brand")).find((i) => i.id === "email-sender");
    assert.equal(priceMix([...onlyFree, sender], "pro"), "mixed");
  });
});

describe("each category's rules are facts the catalogue's disclosures keep", () => {
  const apps = storePageApps(null);
  const built = (id) => apps.filter((a) => a.category === id && a.access !== "notBuilt");
  const never = (a, kind) => a.access.never.includes(kind);

  it("Your brand: none can read a card number or a password", () => {
    for (const a of built("brand"))
      assert.ok(never(a, "card_numbers") && never(a, "passwords"), a.id);
  });
  it("For developers: none can read a card number or a password", () => {
    for (const a of built("developers"))
      assert.ok(never(a, "card_numbers") && never(a, "passwords"), a.id);
  });
  it("Sessions and events: none can read medical records", () => {
    for (const a of built("pitch")) assert.ok(never(a, "medical"), a.id);
  });
  it("Room and support: none can read a password; UAE PASS never the Emirates ID number", () => {
    for (const a of built("room")) assert.ok(never(a, "passwords"), a.id);
    assert.ok(
      never(
        apps.find((a) => a.id === "uae-pass"),
        "national_id_number",
      ),
    );
  });
  it("Grow your academy: the ads connector never touches a child's data, a name or an address", () => {
    const ads = apps.find((a) => a.id === "ads-connector");
    for (const kind of ["children_data", "names", "home_addresses"])
      assert.ok(never(ads, kind), kind);
    assert.ok(ads.access.reads.includes("hashed_contacts"));
  });
});

describe("the page draws the board from the store's one kit and frame", () => {
  const dir = join(WEB, "src/components/land/sections/apps-store");
  const page = readFileSync(join(dir, "category.tsx"), "utf8");
  const kit = readFileSync(join(dir, "kit.tsx"), "utf8");
  const parts = readFileSync(join(dir, "parts.tsx"), "utf8");

  it("reads the environment the page is served in, as the home does", () => {
    assert.match(page, /const env = storeEnv\(\{/);
    assert.match(page, /ACADEMORIX_APP_ENV: process\.env\.ACADEMORIX_APP_ENV/);
    assert.match(page, /NEXT_PUBLIC_APP_ENV: process\.env\.NEXT_PUBLIC_APP_ENV/);
    assert.match(
      page,
      /makeStoreKit\(\{ section, apps: pageApps, env, ctx, locale(, appHref)? \}\)/,
    );
    assert.match(page, /const listed = storeListedApps\(pageApps, env\);/);
    // the kit's facts read one availability, so a Coming app never shows a price
    assert.match(kit, /availability: storeAvailabilityIn\(app, env\)/);
    assert.match(kit, /const fact = storeFact\(factSource\(app\), plan\);/);
  });

  it("the cards are the home's store app card; the status chip is an icon and a word", () => {
    assert.match(page, /\{kit\.card\(a\.entry, a\.status\)\}/);
    assert.match(kit, /status=\{status === "live" \? undefined : statusOf\(status\)\}/);
    assert.match(
      kit,
      /<Status kind=\{STATUS_KIND\[status\]\}>\{section\.statusWords\[status\]\}<\/Status>/,
    );
    const code = page.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /rating|popular|installs/i);
  });

  it("the banner carries the category's own illustration (Reach families: notifications)", () => {
    assert.match(parts, /reach: "notifications",/);
    assert.match(page, /<CategoryArt name=\{CATEGORY_ILLUSTRATION\[category\]\} \/>/);
    assert.match(page, /<Title as="h1" id="category-heading" size="h1">/);
  });

  it("the rules panel, the lime slab and the footer close the page", () => {
    assert.match(page, /<StoreRule body=\{r\.body\} icon=\{r\.icon\} title=\{r\.title\} \/>/);
    assert.match(page, /<StoreRequestSlab section=\{section\} \/>/);
    assert.match(
      page,
      /<StoreFooter categoryHref=\{categoryHref\} locale=\{locale\} section=\{section\} \/>/,
    );
    const chrome = readFileSync(join(dir, "chrome.tsx"), "utf8");
    assert.match(chrome, /kind="lk-cta"/);
  });

  it("the home's category cards link to these pages, at the shared list's slugs", () => {
    const homeCode = readFileSync(join(dir, "home.tsx"), "utf8");
    assert.match(homeCode, /href=\{categoryHref\(c\.category\)\}/);
    assert.match(homeCode, /const categoryHref = storeCategoryHref\(prefix, origin\);/);
    assert.match(page, /const categoryHref = storeCategoryHref\(prefix, origin\);/);
    const chrome = readFileSync(join(dir, "chrome.tsx"), "utf8");
    assert.match(chrome, /appStoreCategoryById\(category\)\?\.slug/);
    assert.match(chrome, /storeUrl\(slug \? `\/category\/\$\{slug\}` : "\/", prefix, origin\)/);
  });

  it("the header's search finds every app the page lists, even one no shelf of the home holds", () => {
    const { listed } = build();
    assert.ok(
      listed.some((a) => a.entry.id === "webhooks-api"),
      "a listed app off the shelves",
    );
    assert.match(kit, /for \(const app of listed\) \{/);
    assert.match(kit, /if \(onShelf\.has\(app\.id\) \|\| status === null\) continue;/);
  });
});

describe("the page's Russian and Arabic words where the store says a shared word differently", () => {
  /** The category page's words in a dictionary, as the store page is drafted with it. */
  const wordsIn = (dict) => {
    const { value, missing } = translate(DOCS[0], dict);
    const section = value.sections.find((s) => s._type === "appsStoreHome");
    return {
      page: section.categoryPage,
      missing: missing.filter((m) => /categoryPage/.test(m.path)),
    };
  };
  /** The dictionary the site serves: the asset file, read the way the loader reads it. */
  const served = (code) =>
    toDictionary(JSON.parse(readFileSync(join(WEB, "public/i18n", `${code}.json`), "utf8")));

  it("Russian: paid apps are «Платные» and the breadcrumb is «Навигационная цепочка»", () => {
    for (const dict of [ruDict.RU, served("ru")]) {
      const { page, missing } = wordsIn(dict);
      assert.equal(page.facts.paid, "Платные");
      assert.equal(page.filter.paid, "Платные");
      assert.equal(page.facts.mixed, "Бесплатные и платные");
      assert.equal(page.crumbs, "Навигационная цепочка");
      assert.deepEqual(missing, []);
    }
  });

  it("Russian: the price filter and chip pair «Бесплатные» with «Платные»; one app's price stays «Бесплатно»", () => {
    for (const dict of [ruDict.RU, served("ru")]) {
      const { page } = wordsIn(dict);
      assert.equal(page.filter.free, "Бесплатные");
      assert.equal(page.facts.free, "Бесплатные");
      const { value } = translate(DOCS[0], dict);
      const store = value.sections.find((s) => s._type === "appsStoreHome");
      assert.equal(store.hero.panel.free, "Бесплатно");
    }
  });

  it("Russian: no «Хлебные крошки» is left, and «Оплатили» only as the platform fees board's column", () => {
    for (const dict of [ruDict.RU, served("ru")]) {
      const { platformBento, ...otherScoped } = dict.scoped ?? {};
      const words = [
        ...Object.values(dict.strings),
        ...Object.values(otherScoped).flatMap((w) => Object.values(w)),
      ];
      // "Paid" alone is «Оплачено» in the shared words; only the board's own words (and its label,
      // which names the column) say «Оплатили».
      assert.deepEqual(
        words.filter((w) => /Хлебные крошки/.test(w) || w === "Оплатили"),
        [],
      );
      assert.deepEqual(platformBento, { Paid: "Оплатили" });
    }
  });

  it("Arabic: paid apps are «مدفوع», beside «مجاني»", () => {
    for (const dict of [arDict.AR, served("ar")]) {
      const { page, missing } = wordsIn(dict);
      assert.equal(page.facts.paid, "مدفوع");
      assert.equal(page.filter.paid, "مدفوع");
      assert.equal(page.filter.free, "مجاني");
      assert.equal(page.crumbs, "مسار التنقل");
      assert.deepEqual(missing, []);
    }
  });

  it("the rest of the site keeps the shared words: «Оплачено», «Навигационная цепочка», «Бесплатно»", () => {
    const elsewhere = {
      _type: "invoiceTable",
      status: "Paid",
      crumbs: "Breadcrumb",
      price: "Free",
    };
    for (const dict of [ruDict.RU, served("ru")])
      assert.deepEqual(translate(elsewhere, dict).value, {
        _type: "invoiceTable",
        status: "Оплачено",
        crumbs: "Навигационная цепочка",
        price: "Бесплатно",
      });
    assert.equal(translate(elsewhere, arDict.AR).value.status, "المدفوع");
  });

  it("the store's own words agree across the dictionary parts", () => {
    for (const mod of [ruDict, arDict])
      assert.deepEqual(
        mod.conflictingEntries().filter((e) => e.startsWith("appsStoreHome")),
        [],
      );
  });
});
