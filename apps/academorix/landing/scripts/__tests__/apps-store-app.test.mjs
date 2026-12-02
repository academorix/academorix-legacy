/**
 * The Apps store's app page (ACA-2605; board AppsStoreApp, example Own domain), an install and
 * money touch point (HIGH). Threat model, and the test that holds each line:
 *
 *   T1  a price the store invents or computes (a partial month, a total, a guess for a contract):
 *       every amount on the page is the price book's key for the plan, drawn by the one money
 *       function; a contract is words, never an amount; no date or proration code in the page;
 *   T2  a hand-off that carries more than the app id (a tenant, a price, a plan, a query string):
 *       the Add button's address is exactly `<console>/apps/<id>`, built by `storeInstallHref`;
 *   T3  a Coming app that can be bought: no price card, no price by plan, no button on any plan,
 *       whether the Ops record or the app's pilot switch where the page is served makes it Coming
 *       (Live streaming, the Branded app and the Ads connector in production; Payroll is live
 *       there since the CTO's ruling of 2 Dec 2026, FIG-88);
 *   T4  an add-on no plan prices (a contract on every plan): no page, no card, no related card;
 *   T5  a button where nothing can be handed off: a Coming app and a build with no console origin
 *       draw no button (r5: a connection, a plan that includes the app or needs a higher one, and an
 *       app with nothing to set up hand off like any other; the console says what the plan gives);
 *   T6  tenant data on a public page: the page reads no session and no tenant (source check);
 *   T7  an offer the console refuses (r3, CTO ruling 30 Nov): while paid apps can't be charged
 *       (`ADD_ON_BILLING_READY` off, the drawer answers `billing_pending`) no plan has an Add and the
 *       card carries no invoice line; a plan that would have one says paid apps are coming and asks
 *       instead (the request dialog with the app's name), in both states of the switch;
 *   T8  a page with no action, or two (r5, CTO ruling 30 Nov): over the whole catalogue, in every
 *       environment and both states of the switch, every plan of every app page offers exactly one
 *       primary action, the right one for its type and billing state: Ask for it on a priced plan
 *       while paid apps can't be charged, Add to your academy everywhere else, free connections
 *       included; a Coming app has no card and offers neither.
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

const {
  RELATED_MAX,
  appInstallHref,
  appShots,
  captureUrl,
  displayAmount,
  generatedShots,
  permissionWord,
  planRows,
  priceCardPlan,
  primaryActionOf,
  relatedApps,
  storeAppName,
  storeAppPage,
} = await import("../../src/functions/apps-store/app-page.function.ts");
const { storePageApps } = await import("../../src/functions/apps-store/catalogue.function.ts");
const { storeFactSourceIn, storeListedApps } =
  await import("../../src/functions/apps-store/category.function.ts");
const { addOnChipKey } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const { slugOfAddOn } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/apps-store.constant.ts");
const { codePriceTable } = await import("../../src/constants/marketing/prices/book.constant.ts");
const { priceText } = await import("../../src/constants/marketing/prices/money.constant.ts");
const { resolveText } = await import("../../src/constants/marketing/prices/resolve.constant.ts");
const { price } = await import("../../src/constants/marketing/prices/tokens.constant.ts");
const { PHOTOS } = await import("../../src/functions/marketing/photos.function.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/academy-plans.ts");
const { ADD_ON_BILLING_READY } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-install.ts");
const { STRINGS: AR } =
  await import("../../src/constants/marketing/content/ar/land/apps-store.constant.ts");
const { STRINGS: RU } =
  await import("../../src/constants/marketing/content/ru/land/apps-store.constant.ts");
const catalogueFile = (
  await import("../../src/functions/apps-store/catalogue.generated.json", {
    with: { type: "json" },
  })
).default;

const home = DOCS[0].sections.find((s) => s._type === "appsStoreHome");
const ctx = { currency: "AED", table: codePriceTable(new Date("2026-12-01T00:00:00Z")) };
const CONSOLE = "https://console.academorix.com";
/** Where the store is open with every pilot switch at its catalogue default. */
const STAGING = "staging";
const ENVS = ["development", "staging", "production"];

/**
 * The page's own build where it is served, with an Ops record when given; `billingReady` is the
 * switch the console's drawer reads (`ADD_ON_BILLING_READY`) when left out.
 */
function page(id, record = null, env = STAGING, billingReady = undefined) {
  return storeAppPage({
    apps: storePageApps(record),
    id,
    env,
    consoleOrigin: CONSOLE,
    billingReady,
  });
}

/** The apps the store lists where it is served. */
const listedIn = (env = STAGING, record = null) => storeListedApps(storePageApps(record), env);

/** An app of the catalogue, by id. */
const appOf = (id) => storePageApps(null).find((a) => a.id === id);

/** An Ops record that says Coming for one add-on with a landing page. */
function comingRecord(addOnId) {
  return new Map([[addOnChipKey(slugOfAddOn(addOnId)), "coming"]]);
}

describe("the app page's route and words", () => {
  it("/app/<id> on the store host, 404 outside the store's words, closed in production", () => {
    const dir = join(WEB, "src/app/[locale]/(apps-store)/store/app/[id]");
    const src = readFileSync(join(dir, "page.tsx"), "utf8");
    assert.match(src, /storeOpen\(process\.env\.NEXT_PUBLIC_APP_ENV\)/);
    assert.match(src, /appPage\.items\.find\(\(i\) => i\.app === id\)/);
    assert.match(src, /notFound\(\)/);
    assert.ok(existsSync(join(dir, "opengraph-image.tsx")));
  });

  it("every app with words is a catalogue app the store lists; Own domain is the board's example", () => {
    const ids = home.appPage.items.map((i) => i.app);
    assert.ok(ids.includes("own-domain"));
    for (const env of ENVS) for (const id of ids) assert.ok(page(id, null, env), `${id} ${env}`);
  });

  it("the route's name for an app is the catalogue's, per language; an unknown id has none", () => {
    assert.equal(storeAppName("own-domain", "en"), appOf("own-domain").name.en);
    assert.equal(storeAppName("own-domain", "ar"), appOf("own-domain").name.ar);
    assert.equal(storeAppName("own-domain", "ru"), appOf("own-domain").name.en);
    assert.equal(storeAppName("zoom", "en"), null);
  });

  it("an app's words fill every part, with a named adult on the poster and no ranking word", () => {
    for (const w of home.appPage.items) {
      assert.ok(w.lede && w.removed, w.app);
      assert.equal(w.facts.length, 2, w.app);
      assert.equal(w.does.length, 3, w.app);
      assert.ok(w.questions.length > 0, w.app);
      if (w.poster) {
        const meta = PHOTOS[w.poster.photo];
        assert.ok(meta?.person, `${w.app}: the poster is a named adult of the photo library`);
      }
    }
    const words = JSON.stringify(home.appPage).toLowerCase();
    for (const bad of [
      "popular",
      "most used",
      "top rated",
      "rating",
      "best seller",
      "installs",
      "stars",
    ])
      assert.ok(!words.includes(bad), bad);
  });

  it("the shared words carry their tokens, every place a processor can be and every permission", () => {
    const p = home.appPage;
    for (const [line, pattern] of Object.entries(p.price.per)) {
      assert.match(pattern, /\{plan\}/, line);
      assert.doesNotMatch(pattern, /\{price\}/, `${line}: the amount is drawn on its own`);
    }
    assert.match(p.price.addNamed, /\{name\}/);
    assert.match(p.price.askNamed, /\{name\}/);
    assert.match(p.price.includedOn, /\{plans\}/);
    assert.match(p.gallery.position, /\{index\}.*\{count\}/);
    assert.deepEqual(Object.keys(p.processing.where).sort(), [
      "academy",
      "cell",
      "device",
      "eu",
      "global",
      "saudi",
      "uae",
      "unconfirmed",
      "us",
    ]);
    for (const app of storePageApps(null)) {
      const word = permissionWord(app.requirements.permission);
      assert.ok(word, `${app.id}: ${app.requirements.permission} has its words`);
      assert.ok(p.before[word]);
    }
  });
});

describe("T1: prices are the price book's, displayed and never computed", () => {
  it("Own domain on each plan: the price book's amount, or the plan's fact", () => {
    const m = page("own-domain");
    assert.equal(m.app.status, "live");
    for (const plan of ACADEMY_PLAN_IDS) {
      const line = m.priceCard.plans.find((p) => p.plan === plan);
      const on = ADD_ONS.own_domain.perPlan[plan];
      if (on.kind === "price") {
        assert.equal(line.price.amount, `addon.own_domain.${plan}`);
        assert.equal(resolveText(price(line.price.amount), ctx), priceText(on.amount.AED, "AED"));
        // the code and the figure never part at a line end (a no-break space)
        assert.equal(resolveText(price(line.price.amount), ctx), "AED\u00a029.00");
      } else {
        assert.equal(line.price, null, plan);
        // r5: a plan that includes it still hands off; the console says it is part of the plan
        assert.equal(line.install, `${CONSOLE}/apps/own-domain`, plan);
        assert.equal(line.fact?.kind, "includedOn", plan);
      }
    }
    assert.deepEqual(m.priceCard.includedOn, ["business", "enterprise"]);
  });

  it("every amount on a price card is the price book's, AED with two decimals, in every environment", () => {
    let amounts = 0;
    for (const env of ENVS)
      for (const app of listedIn(env)) {
        const m = page(app.entry.id, null, env);
        if (app.status === "coming") {
          assert.equal(m.priceCard, null, `${app.entry.id} ${env}`);
          continue;
        }
        for (const line of m.priceCard.plans) {
          if (!line.price) continue;
          // The key names the price book's add-on, the plan and whether it is the unit price.
          const key = /^addon\.([a-z_]+)\.([a-z]+)(\.unit)?$/.exec(line.price.amount);
          assert.ok(key, `${app.entry.id}: ${line.price.amount} is a price-book key`);
          const [, addOn, plan, unit] = key;
          assert.equal(plan, line.plan, `${app.entry.id}: the key is the plan's own`);
          const on = ADD_ONS[addOn].perPlan[plan];
          assert.equal(on.kind, "price", `${app.entry.id} ${line.plan}`);
          const minor = unit ? on.perUnit.AED : on.amount.AED;
          const shown = resolveText(price(line.price.amount), ctx);
          assert.equal(shown, priceText(minor, "AED"), `${app.entry.id} ${line.plan} ${env}`);
          assert.match(shown, /^AED\u00a0[\d,]+\.\d{2}$/, `${app.entry.id} ${line.plan}`);
          amounts += 1;
        }
      }
    assert.ok(amounts > 0);
  });

  it("price by plan is each plan's offer: a price line, included, or a contract with no amount", () => {
    for (const app of listedIn()) {
      if (app.status === "coming") {
        assert.equal(planRows(app.source), null, app.entry.id);
        continue;
      }
      for (const row of planRows(app.source)) {
        const offer = app.source.availability.offers.find((o) => o.plan === row.plan);
        if (!offer) assert.equal(row.kind, "notSold", `${app.entry.id} ${row.plan}`);
        else if (offer.offer === "price") {
          assert.equal(row.kind, "price");
          assert.equal(row.parts.line, offer.line);
          assert.equal(row.parts.price, offer.price?.key);
        } else assert.equal(row.kind, offer.offer, `${app.entry.id} ${row.plan}`);
      }
    }
  });

  it("the amount in the display face is the flat price, else the unit price, never a sum", () => {
    assert.equal(displayAmount({ line: "month", price: "a" }), "a");
    assert.equal(displayAmount({ line: "check", unit: "u" }), "u");
    assert.equal(displayAmount({ line: "monthSetup", price: "a", setup: "s" }), "a");
    assert.equal(displayAmount({ line: "month" }), null);
  });

  it("no date, proration or partial-month arithmetic in the page or its facts", () => {
    for (const file of [
      "src/functions/apps-store/app-page.function.ts",
      "src/components/land/sections/apps-store/app-page.tsx",
      "src/components/land/sections/apps-store/app-gallery.tsx",
    ]) {
      const src = readFileSync(join(WEB, file), "utf8");
      assert.doesNotMatch(src, /new Date|Date\.now|daysIn|prorat/i, file);
      assert.doesNotMatch(src, /firstPartialMonth|firstInvoiceDate|amountMinor\s*\*/, file);
    }
  });
});

describe("T2: the hand-off carries the app id only", () => {
  it("Add to your academy opens <console>/apps/own-domain, nothing more", () => {
    const m = page("own-domain", null, STAGING, true);
    const hrefs = m.priceCard.plans.map((p) => p.install).filter(Boolean);
    assert.ok(hrefs.length > 0);
    for (const href of hrefs) {
      assert.equal(href, `${CONSOLE}/apps/own-domain`);
      const url = new URL(href);
      assert.equal(url.search, "");
      assert.equal(url.hash, "");
    }
  });

  it("the page draws the button from the model's address and never builds one itself", () => {
    const src = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-page.tsx"),
      "utf8",
    );
    assert.match(src, /href=\{install\}/);
    assert.match(src, /addButton\(line\.install, true\)/);
    assert.match(src, /line\.install \? addButton\(line\.install, false\) : null/);
    assert.doesNotMatch(src, /\/apps\/\$\{/);
  });
});

describe("T3: a Coming app gets no install card and no price", () => {
  it("Own domain turned Coming by the Ops record: no price card, no price by plan, no button", () => {
    const m = page("own-domain", comingRecord("own_domain"));
    assert.equal(m.app.status, "coming");
    assert.equal(m.priceCard, null);
    assert.equal(m.planRows, null);
    for (const plan of ACADEMY_PLAN_IDS)
      assert.equal(appInstallHref(m.app.entry, m.app.source, plan, CONSOLE), null, plan);
  });

  it("every Coming app of the catalogue in every environment, whatever its offers", () => {
    for (const env of ENVS) {
      const coming = listedIn(env).filter((a) => a.status === "coming");
      assert.ok(coming.length > 0, env);
      for (const a of coming) {
        for (const plan of ACADEMY_PLAN_IDS) {
          const line = priceCardPlan(a.entry, a.source, plan, CONSOLE);
          assert.equal(line.price, null, `${a.entry.id} ${plan} ${env}`);
          assert.equal(line.install, null, `${a.entry.id} ${plan} ${env}`);
          assert.equal(line.ask, false, `${a.entry.id} ${plan} ${env}`);
          assert.equal(line.fact, null, `${a.entry.id} ${plan} ${env}`);
          const ready = priceCardPlan(a.entry, a.source, plan, CONSOLE, true);
          assert.equal(ready.install, null, `${a.entry.id} ${plan} ${env}`);
          assert.equal(ready.ask, false, `${a.entry.id} ${plan} ${env}`);
        }
        const m = page(a.entry.id, null, env);
        assert.equal(m.priceCard, null, `${a.entry.id} ${env}`);
        assert.equal(m.planRows, null, `${a.entry.id} ${env}`);
      }
    }
  });

  it("an app its pilot switch holds back in production is Coming there: no card, no price", () => {
    for (const id of ["live-streaming", "branded-app"]) {
      const prod = page(id, null, "production");
      assert.equal(prod.app.status, "coming", id);
      assert.equal(prod.priceCard, null, id);
      assert.equal(prod.planRows, null, id);
      const staged = page(id, null, STAGING);
      assert.notEqual(staged.app.status, "coming", `${id}: its switch is on in staging`);
      assert.ok(staged.planRows, id);
    }
    // Payroll and WPS: its switch is on in production too (CTO ruling 2 Dec 2026, FIG-88).
    const payroll = page("payroll", null, "production");
    assert.notEqual(payroll.app.status, "coming");
    assert.ok(payroll.planRows);
    // The Ads connector is off sale (CTO 28 Nov): Coming in every environment, switch or not.
    for (const env of ["production", STAGING]) {
      const ads = page("ads-connector", null, env);
      assert.equal(ads.app.status, "coming", `ads-connector ${env}`);
      assert.equal(ads.priceCard, null, `ads-connector ${env}`);
    }
  });

  it("the page draws the status chip in the card's place and no plan rows for a Coming app", () => {
    const src = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-page.tsx"),
      "utf8",
    );
    assert.match(src, /as-ap-card-coming">\{kit\.statusOf\(status\)\}/);
    assert.match(src, /model\.planRows \?/);
  });
});

describe("T4: an add-on no plan prices has no page", () => {
  it("the own SMS sender add-ons (a contract on every plan) answer no page and no related card", () => {
    for (const id of ["sms-sender-ae", "sms-sender-sa"]) {
      for (const env of ENVS) {
        const at = appOf(id).availability[env];
        assert.ok(at.status === "coming" || at.offers.every((o) => o.offer === "contract"), id);
        assert.equal(page(id, null, env), null, `${id} ${env}`);
      }
    }
    const listed = listedIn();
    for (const a of listed) {
      const related = relatedApps(listed, a.entry.category, a.entry.id).map((r) => r.entry.id);
      assert.ok(!related.includes("sms-sender-ae") && !related.includes("sms-sender-sa"));
    }
  });

  it("an id the catalogue does not know has no page", () => {
    assert.equal(page("zoom"), null);
    assert.equal(page("own-domain/../stripe"), null);
  });
});

describe("T5: a button only where something can be handed off", () => {
  it("a Coming app and a build with no console draw none; a connection and every plan hand off", () => {
    const stripe = appOf("stripe");
    const stripeSource = storeFactSourceIn(stripe, STAGING);
    for (const plan of ACADEMY_PLAN_IDS)
      for (const ready of [true, false]) {
        // a free connection gains the hand-off on every plan (r5), whatever the billing switch
        const line = priceCardPlan(stripe, stripeSource, plan, CONSOLE, ready);
        assert.equal(line.install, `${CONSOLE}/apps/stripe`, `${plan} ${ready}`);
        assert.equal(line.ask, false, `${plan} ${ready}`);
        assert.equal(appInstallHref(stripe, stripeSource, plan, "", ready), null, plan);
      }
    const own = appOf("own-domain");
    const ownSource = storeFactSourceIn(own, STAGING);
    assert.equal(
      appInstallHref(own, ownSource, "business", CONSOLE, true),
      `${CONSOLE}/apps/own-domain`,
    );
    assert.equal(
      appInstallHref(own, ownSource, "pro", CONSOLE, true),
      `${CONSOLE}/apps/own-domain`,
    );
    assert.equal(appInstallHref(own, ownSource, "pro", "", true), null);
    // a plan the app needs a higher plan for hands off too: the drawer says which plan it needs
    const branded = appOf("branded-app");
    const source = storeFactSourceIn(branded, STAGING);
    for (const plan of ACADEMY_PLAN_IDS)
      if (ADD_ONS.branded_app.perPlan[plan].kind === "not_sold") {
        const line = priceCardPlan(branded, source, plan, CONSOLE);
        assert.equal(line.install, `${CONSOLE}/apps/branded-app`, plan);
        assert.equal(line.ask, false, plan);
        assert.equal(line.fact?.kind, "needs", plan);
      }
  });

  it("an app with nothing to set up (install false) still hands off once, or asks on a priced plan", () => {
    const own = appOf("own-domain");
    const at = own.availability[STAGING];
    assert.equal(at.status, "live");
    const held = { ...storeFactSourceIn(own, STAGING), availability: { ...at, install: false } };
    for (const plan of ACADEMY_PLAN_IDS) {
      const priced = ADD_ONS.own_domain.perPlan[plan].kind === "price";
      assert.equal(appInstallHref(own, held, plan, CONSOLE, true), `${CONSOLE}/apps/own-domain`);
      const off = priceCardPlan(own, held, plan, CONSOLE, false);
      assert.equal(primaryActionOf(off), priced ? "ask" : "add", plan);
    }
  });

  it("on a priced plan with billing ready, the hand-off is where the domain shows an Install", async () => {
    const { installOffer, storeShowsInstall } =
      await import("../../../../../packages/academorix/domain/src/core/site/app-install.ts");
    for (const env of ENVS)
      for (const a of listedIn(env)) {
        if (a.entry.ref.kind !== "addOn") continue;
        for (const plan of ACADEMY_PLAN_IDS) {
          const line = priceCardPlan(a.entry, a.source, plan, CONSOLE, true);
          if (line.price === null) continue;
          assert.equal(line.install, `${CONSOLE}/apps/${a.entry.id}`, a.entry.id);
          assert.ok(
            storeShowsInstall(a.status, installOffer(a.entry.ref.id, plan), true),
            `${a.entry.id} ${plan}`,
          );
        }
      }
  });
});

describe("T7: the store never offers what the console refuses (ADD_ON_BILLING_READY)", () => {
  it("the switch is off and the page follows it when no state is given", () => {
    assert.equal(ADD_ON_BILLING_READY, false);
    assert.deepEqual(page("own-domain"), page("own-domain", null, STAGING, ADD_ON_BILLING_READY));
  });

  it("off: Own domain keeps its amount, asks on a priced plan with no Add and no invoice line", () => {
    const m = page("own-domain", null, STAGING, false);
    assert.equal(m.priceCard.invoice, false);
    let asks = 0;
    for (const line of m.priceCard.plans) {
      if (ADD_ONS.own_domain.perPlan[line.plan].kind === "price") {
        assert.equal(line.price.amount, `addon.own_domain.${line.plan}`, line.plan);
        assert.equal(line.install, null, line.plan);
        assert.equal(line.ask, true, line.plan);
        asks += 1;
      } else {
        // a plan that includes it keeps its fact and hands off (r5): nothing to ask for
        assert.equal(line.ask, false, line.plan);
        assert.equal(line.install, `${CONSOLE}/apps/own-domain`, line.plan);
        assert.equal(line.fact?.kind, "includedOn", line.plan);
      }
    }
    assert.ok(asks > 0);
    assert.deepEqual(m.priceCard.includedOn, ["business", "enterprise"]);
  });

  it("on: Own domain's priced plans hand off to the console, with the invoice line and no Ask", () => {
    const m = page("own-domain", null, STAGING, true);
    assert.equal(m.priceCard.invoice, true);
    for (const line of m.priceCard.plans) {
      assert.equal(line.ask, false, line.plan);
      assert.equal(line.install, `${CONSOLE}/apps/own-domain`, line.plan);
    }
  });

  it("in every environment, off asks exactly where on would hand off, and never adds", () => {
    let asks = 0;
    for (const env of ENVS)
      for (const a of listedIn(env)) {
        const off = page(a.entry.id, null, env, false);
        const on = page(a.entry.id, null, env, true);
        if (off.priceCard === null) {
          assert.equal(on.priceCard, null, `${a.entry.id} ${env}`);
          continue;
        }
        assert.equal(off.priceCard.invoice, false, `${a.entry.id} ${env}`);
        assert.equal(
          on.priceCard.invoice,
          on.priceCard.plans.some((p) => p.price !== null),
          `${a.entry.id} ${env}`,
        );
        off.priceCard.plans.forEach((line, i) => {
          const ready = on.priceCard.plans[i];
          const where = `${a.entry.id} ${line.plan} ${env}`;
          assert.equal(ready.ask, false, where);
          assert.equal(ready.install, `${CONSOLE}/apps/${a.entry.id}`, where);
          // off asks exactly on a priced plan, and hands off everywhere else
          assert.equal(line.ask, line.price !== null, where);
          assert.equal(line.install, line.ask ? null : ready.install, where);
          // the amount and the facts are the same in both states
          assert.deepEqual(line.price, ready.price, where);
          assert.deepEqual(line.fact, ready.fact, where);
          if (line.ask) asks += 1;
        });
        assert.deepEqual(off.planRows, on.planRows, `${a.entry.id} ${env}`);
      }
    assert.ok(asks > 0);
  });

  it("the page draws the coming line and Ask for it in the button's place, and the invoice by the switch", () => {
    const src = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-page.tsx"),
      "utf8",
    );
    assert.match(src, /line\.install \? \(\s*addButton\(line\.install, true\)/);
    assert.match(src, /\) : line\.ask \? \(/);
    assert.match(src, /<span>\{page\.price\.soon\}<\/span>/);
    assert.match(src, /<StoreAskButton[\s\S]*?named=\{fill\(page\.price\.askNamed, \{ name \}\)\}/);
    assert.match(src, /tool=\{name\}/);
    assert.match(src, /const priced = card \? card\.invoice : false;/);
    assert.match(src, /if \(priced\) before\.push\(\{ key: "invoice"/);
    const dialog = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/request-dialog.tsx"),
      "utf8",
    );
    const ask = /export function StoreAskButton[\s\S]*?\n}\n/.exec(dialog)?.[0] ?? "";
    assert.match(ask, /onPress=\{\(\) => openStoreRequest\(tool, "store"\)\}/);
    assert.match(ask, /aria-label=\{named\}/);
    assert.match(ask, /variant="primary"/);
    assert.doesNotMatch(ask, /href|console|price|plan=/);
  });

  it("the coming line and Ask for it read in en, ar and ru, with the name kept", () => {
    const p = home.appPage.price;
    assert.match(p.soon, /coming/);
    assert.equal(p.ask, "Ask for it");
    assert.equal(p.askNamed, "Ask for {name}");
    for (const [lang, dict] of [
      ["ar", AR],
      ["ru", RU],
    ]) {
      assert.ok(dict[p.soon], `${lang}: ${p.soon}`);
      assert.ok(dict[p.ask], `${lang}: ${p.ask}`);
      assert.match(dict[p.askNamed] ?? "", /\{name\}/, lang);
    }
  });
});

describe("T8: exactly one primary action on every app page (r5, CTO ruling 30 Nov)", () => {
  it("over the whole catalogue, every plan of every page offers one action, the right one", () => {
    const seen = { ask: 0, add: 0, freeConnection: 0, included: 0, needs: 0, coming: 0 };
    for (const env of ENVS)
      for (const a of listedIn(env))
        for (const ready of [false, true]) {
          const m = page(a.entry.id, null, env, ready);
          const where = `${a.entry.id} ${env} billing ${ready ? "ready" : "off"}`;
          if (a.status === "coming") {
            // no card, no price and nothing to add or ask for: the status chip stands there
            assert.equal(m.priceCard, null, where);
            for (const plan of ACADEMY_PLAN_IDS)
              assert.equal(
                primaryActionOf(priceCardPlan(a.entry, a.source, plan, CONSOLE, ready)),
                null,
                `${where} ${plan}`,
              );
            seen.coming += 1;
            continue;
          }
          assert.equal(m.priceCard.plans.length, ACADEMY_PLAN_IDS.length, where);
          for (const line of m.priceCard.plans) {
            const at = `${where} ${line.plan}`;
            // never both, never neither
            assert.ok(!(line.ask && line.install !== null), at);
            const action = primaryActionOf(line);
            const paidNow = line.price !== null && !ready;
            assert.equal(action, paidNow ? "ask" : "add", at);
            if (action === "add") {
              // the hand-off is the app id only, the same on every plan
              assert.equal(line.install, `${CONSOLE}/apps/${a.entry.id}`, at);
              seen.add += 1;
            } else seen.ask += 1;
            const offer = a.source.availability.offers.find((o) => o.plan === line.plan);
            if (a.entry.ref.kind === "connection" && offer?.offer === "free") {
              assert.equal(action, "add", `${at}: a free connection adds`);
              seen.freeConnection += 1;
            }
            if (offer?.offer === "included") {
              assert.equal(action, "add", `${at}: an included plan adds`);
              seen.included += 1;
            }
            if (line.fact?.kind === "needs") {
              assert.equal(action, "add", `${at}: the drawer says which plan it needs`);
              seen.needs += 1;
            }
          }
        }
    for (const [kind, n] of Object.entries(seen)) assert.ok(n > 0, `the catalogue has ${kind}`);
  });

  it("a paid add-on asks while billing is off and adds once it is on, on every priced plan", () => {
    const off = page("own-domain", null, STAGING, false);
    const on = page("own-domain", null, STAGING, true);
    for (const [i, line] of off.priceCard.plans.entries()) {
      if (line.price === null) continue;
      assert.equal(primaryActionOf(line), "ask", line.plan);
      assert.equal(primaryActionOf(on.priceCard.plans[i]), "add", line.plan);
    }
  });

  it("free connections gain Add to your academy, handing off to the console", () => {
    for (const id of ["stripe", "unifonic", "twilio", "google-calendar", "zapier"]) {
      const m = page(id, null, STAGING);
      assert.ok(m.priceCard, id);
      for (const line of m.priceCard.plans) {
        assert.equal(line.fact?.kind, "free", `${id} ${line.plan}`);
        assert.equal(primaryActionOf(line), "add", `${id} ${line.plan}`);
        assert.equal(line.install, `${CONSOLE}/apps/${id}`, `${id} ${line.plan}`);
      }
    }
  });

  it("the primary of a line is read from its two fields, and none only without a hand-off", () => {
    assert.equal(primaryActionOf({ install: null, ask: true }), "ask");
    assert.equal(primaryActionOf({ install: `${CONSOLE}/apps/stripe`, ask: false }), "add");
    assert.equal(primaryActionOf({ install: null, ask: false }), null);
  });

  it("the card draws one Add or one Ask per plan, from one button of each", () => {
    const src = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-page.tsx"),
      "utf8",
    );
    // one Cta in the file (the hand-off), one Ask button, both inside the price card
    assert.equal(src.match(/<Cta\b/g)?.length, 1);
    assert.equal(src.match(/<StoreAskButton\b/g)?.length, 1);
    // a priced plan draws Add, else Ask, else nothing; a plan with no price draws Add or nothing
    assert.match(
      src,
      /line\.install \? \(\s*addButton\(line\.install, true\)\s*\) : line\.ask \? \(/,
    );
    assert.match(src, /\{line\.install \? addButton\(line\.install, false\) : null\}/);
    // under the button on a plan with no price: what the console shows, not who pays
    assert.match(src, /\{priced \? page\.price\.who : page\.price\.setUp\}/);
  });

  it("the set-up line reads in en, ar and ru", () => {
    const p = home.appPage.price;
    assert.equal(p.setUp, "It shows what your plan gives you and how to set it up.");
    for (const [lang, dict] of [
      ["ar", AR],
      ["ru", RU],
    ])
      assert.ok(dict[p.setUp], `${lang}: ${p.setUp}`);
  });
});

describe("T6: a public page with no session or tenant", () => {
  it("the page and its facts read no session, tenant or cookie", () => {
    for (const file of [
      "src/functions/apps-store/app-page.function.ts",
      "src/components/land/sections/apps-store/app-page.tsx",
      "src/app/[locale]/(apps-store)/store/app/[id]/page.tsx",
    ]) {
      const src = readFileSync(join(WEB, file), "utf8");
      assert.doesNotMatch(src, /cookies\(|headers\(|getSession|useTenant|tenantId|X-Tenant/, file);
    }
  });
});

describe("related apps and the gallery", () => {
  it("related apps are the category's other listed apps, in the store's order, three at most", () => {
    const m = page("own-domain");
    assert.ok(m.related.length <= RELATED_MAX);
    for (const r of m.related) {
      assert.equal(r.entry.category, "brand");
      assert.notEqual(r.entry.id, "own-domain");
    }
  });

  it("the screenshots are the catalogue's, per language and theme, only once captured", () => {
    const shot = (captured) => ({
      id: "store-domains",
      caption: { en: "Domains.", ar: "النطاقات." },
      alt: { en: "The domains page.", ar: "صفحة النطاقات." },
      captures: ["en", "ar"].flatMap((lang) =>
        ["light", "dark"].map((mode) => ({
          lang,
          mode,
          file: `apps/academorix/docs/public/shots/${lang}/${mode}/store-domains.png`,
          captured: captured.includes(`${lang}/${mode}`),
        })),
      ),
    });
    const help = "https://help.academorix.com";
    assert.deepEqual(appShots([shot([])], "en", help), []);
    const en = appShots([shot(["en/light", "en/dark", "ar/light"])], "en", help);
    assert.equal(en[0].light, `${help}/shots/en/light/store-domains.png`);
    assert.equal(en[0].dark, `${help}/shots/en/dark/store-domains.png`);
    assert.equal(en[0].caption, "Domains.");
    const ar = appShots([shot(["en/light", "ar/light"])], "ar", help);
    assert.equal(ar[0].light, `${help}/shots/ar/light/store-domains.png`);
    assert.equal(ar[0].dark, ar[0].light, "a mode not captured yet borrows the other");
    assert.equal(ar[0].alt, "صفحة النطاقات.");
    assert.equal(appShots([shot(["en/light"])], "ru", help)[0].caption, "Domains.");
    assert.equal(captureUrl("apps/academorix/landing/public/x.png", help), null);
    assert.equal(captureUrl("apps/academorix/docs/public/shots/en/light/../../x.png", help), null);
  });

  it("Own domain's screenshots come from the generated catalogue, four captures each", () => {
    const shots = generatedShots(catalogueFile.entries, "own-domain");
    assert.deepEqual(
      shots.map((s) => s.id),
      ["store-domains"],
    );
    assert.equal(shots[0].captures.length, 4);
    assert.deepEqual(generatedShots(catalogueFile.entries, "nope"), []);
  });

  it("a poster plays only with a video file, and the gallery's buttons are named", () => {
    const src = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-page.tsx"),
      "utf8",
    );
    assert.match(src, /poster\.video \?/);
    const gal = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/app-gallery.tsx"),
      "utf8",
    );
    assert.match(gal, /aria-label=\{previous\}/);
    assert.match(gal, /aria-label=\{next\}/);
    assert.match(gal, /prefers-reduced-motion: reduce/);
  });
});

describe("store cards link to the app page", () => {
  it("only an app with words has a page; a card with an Install links its name, never nests links", async () => {
    const { appPageHref } = await import("../../src/functions/apps-store/app-page.function.ts");
    const href = appPageHref(home.appPage.items, "", "https://apps.academorix.com");
    assert.equal(href("own-domain"), "https://apps.academorix.com/app/own-domain");
    assert.equal(href("stripe"), null);
    assert.equal(
      appPageHref(home.appPage.items, "/ar", null)("own-domain"),
      "/ar/store/app/own-domain",
    );
    const parts = readFileSync(
      join(WEB, "src/components/land/sections/apps-store/parts.tsx"),
      "utf8",
    );
    assert.match(parts, /const whole = href !== undefined && !foot;/);
    assert.match(parts, /as-card-name-link/);
  });
});
