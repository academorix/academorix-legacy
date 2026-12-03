/**
 * The Apps store catalogue (ACA-2603, wave a2): the generator builds one entry per app from the rows
 * people wrote and the product's own catalogues, both written files are current, the one status
 * source (pilot switch, then the landing's answer) decides every status in every environment, and
 * every check of `src/functions/apps-store/catalogue-check.function.ts` fails on the problem it names: a literal
 * status, a price not in the price book, a Coming app with a price or an install card, a canvas blob
 * id, a missing Arabic word, the icon family, both themes' screenshots, category, permission,
 * disclosure, processors and their country, coverage, no ranking; release items gate opening in
 * production.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const {
  generate,
  loadInputs,
  render,
  renderReview,
  reviewRows,
  upToDate,
  REVIEW_OUT,
  SOURCE_FILE,
} = await import("../gen-apps-store-catalogue.mjs");
const {
  availabilityOf,
  buildStoreCatalogue,
  buildStoreEntry,
  processingCountry,
  shotFile,
  shotKey,
  storeAppId,
  storeInstallable,
  storeOfferOn,
  storePriceText,
} = await import("../../src/functions/apps-store/catalogue.function.ts");
const {
  blobProblems,
  literalStatusProblems,
  storeCatalogueProblems,
  storeEntryProblems,
  storeReleaseItems,
  storeSourceProblems,
  textProblems,
} = await import("../../src/functions/apps-store/catalogue-check.function.ts");
const { STORE_APP_SOURCES, BILLING_PERMISSION } =
  await import("../../src/functions/apps-store/catalogue-source.function.ts");
const { DATA_KINDS, DISCONNECT_KINDS, STORE_APP_ICON_NAMES, STORE_ENVS } =
  await import("../../src/functions/apps-store/catalogue-model.function.ts");
const { landingStatus, pilotFlagOn, storeAppStatus } =
  await import("../../src/functions/apps-store/store-status.function.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const { PROVIDER_MARKS } = await import("../../src/components/land/kit/provider-marks.ts");
const { APP_ICONS, APP_ICON_NAMES } =
  await import("../../../../../packages/academorix/brand/src/core/app-icons.ts");
const {
  STORE_ADD_ON_IDS,
  addOnLandingStatus,
  addOnStatus,
  connectionStatus,
  slugOfAddOn,
  storeShelves,
} = await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { addOnChipKey } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/academy-plans.ts");
const { APP_STORE_CATEGORY_IDS, STORE_CATEGORY_OF_ADD_ON, storeCategoryOfIntegration } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-store.ts");
const { processorEntry } =
  await import("../../../../../packages/academorix/domain/src/core/platform/processors.ts");
const { FLAG_CATALOGUE, MODULE_FLAGS } =
  await import("../../../../../packages/academorix/api/src/core/flags.ts");
const { FLAG_META } = await import("../../../../../packages/academorix/api/src/core/flags.meta.ts");

const inputs = await loadInputs();
const { build, refs } = inputs;
const generated = await generate(inputs);
const entries = generated.entries;
const byId = new Map(entries.map((e) => [e.id, e]));
const entry = (id) => {
  const e = byId.get(id);
  assert.ok(e, `no entry ${id}`);
  return e;
};
/** A deep copy of an entry, changed by `edit`, and its problems. */
const problemsAfter = (id, edit, over = {}) => {
  const copy = structuredClone(entry(id));
  edit(copy);
  return storeEntryProblems(copy, { ...refs, ...over });
};
const source = (id) => {
  const s = STORE_APP_SOURCES.find((x) => storeAppId(x.ref) === id);
  assert.ok(s, `no row ${id}`);
  return s;
};
const buildWith = (id, edit, over = {}) => {
  const copy = structuredClone(source(id));
  edit(copy);
  return buildStoreEntry(copy, { ...build, ...over });
};
const has = (problems, fragment) =>
  assert.ok(
    problems.some((p) => p.includes(fragment)),
    `expected a problem with "${fragment}", got:\n${problems.join("\n")}`,
  );
const live = (e, env) => {
  const a = e.availability[env];
  assert.notEqual(a.status, "coming", `${e.id} is Coming in ${env}`);
  return a;
};

/** The five pilot switches of the store (ACA-2603, CTO ruling 3). */
const STORE_SWITCHES = [
  "apps.payments.live",
  "apps.adsConnector.live",
  "apps.liveStreaming.live",
  "apps.payrollWps.live",
  "apps.brandedStoreApp.live",
];

describe("the generator", () => {
  it("builds the catalogue with no problem", () => {
    assert.deepEqual(generated.problems, []);
  });

  it("both written files are current (compared as data)", () => {
    assert.equal(upToDate(generated.text), true);
    assert.equal(upToDate(generated.reviewText, REVIEW_OUT), true);
  });

  it("renders deterministically, with the generated comment first", () => {
    const again = render(entries);
    assert.equal(again, generated.text);
    const parsed = JSON.parse(again);
    assert.equal(Object.keys(parsed)[0], "$comment");
    assert.match(
      parsed.$comment,
      /GENERATED by apps\/academorix\/landing\/scripts\/gen-apps-store-catalogue\.mjs/,
    );
  });

  it("a stale file is caught", () => {
    assert.equal(upToDate(render(entries.slice(1))), false);
    assert.equal(upToDate(renderReview([]), REVIEW_OUT), false);
  });

  it("refuses a catalogue with a problem (the build's and the checks' problems are both reported)", async () => {
    const shots = { ...build.shots };
    delete shots["store-sms"];
    const r = await generate({ ...inputs, build: { ...build, shots } });
    has(r.problems, `shot "store-sms" is not in the docs screenshot catalogue`);
    has(r.problems, "unifonic: screens: no screenshot");
  });

  it("refuses a source file that writes a literal status", async () => {
    const sourceText = `${inputs.sourceText}\nconst x = { status: "live" };\n`;
    const r = await generate({ ...inputs, sourceText });
    has(r.problems, `${SOURCE_FILE}:`);
    has(r.problems, "writes a literal status");
  });
});

describe("one entry per app, in the store's order", () => {
  it("every provider of the directory, then every add-on of the store, once each", () => {
    const want = [
      ...INTEGRATION_DIRECTORY.map((e) => e.slug),
      ...STORE_ADD_ON_IDS.map((id) => id.replaceAll("_", "-")),
    ];
    assert.deepEqual(
      entries.map((e) => e.id),
      want,
    );
    assert.deepEqual(generated.offPage, []);
  });

  it("a missing, repeated or foreign row is a problem", () => {
    const without = STORE_APP_SOURCES.filter((s) => storeAppId(s.ref) !== "stripe");
    has(
      storeSourceProblems(without),
      "stripe: a provider of the integrations directory has no row",
    );
    const noPayroll = STORE_APP_SOURCES.filter((s) => storeAppId(s.ref) !== "payroll");
    has(storeSourceProblems(noPayroll), "payroll: an add-on of the store has no row");
    has(storeSourceProblems([...STORE_APP_SOURCES, source("twilio")]), "twilio: written twice");
    const foreign = { ...source("payroll"), ref: { kind: "addOn", id: "extra_branch" } };
    has(
      storeSourceProblems([...STORE_APP_SOURCES, foreign]),
      "extra_branch: not an app of the store",
    );
  });

  it("a row for a provider outside the directory is not built", () => {
    const r = buildWith("stripe", (s) => {
      s.ref = { kind: "connection", slug: "not-a-provider" };
    });
    assert.equal(r.entry, null);
    has(r.problems, "not a provider of the integrations directory");
  });

  it("an add-on the price book sells on no plan stays off the page (not a problem)", () => {
    const def = ADD_ONS.premium_support;
    const before = def.perPlan;
    try {
      def.perPlan = Object.fromEntries(ACADEMY_PLAN_IDS.map((p) => [p, { kind: "not_sold" }]));
      const r = buildStoreEntry(source("premium-support"), build);
      assert.equal(r.entry, null);
      assert.equal(r.offPage, true);
      assert.deepEqual(r.problems, []);
      const all = buildStoreCatalogue(build);
      assert.deepEqual(all.offPage, ["premium-support"]);
      assert.ok(!all.entries.some((e) => e.id === "premium-support"));
      const problems = storeCatalogueProblems(all.entries, refs, STORE_APP_SOURCES, all.offPage);
      assert.ok(!problems.some((p) => p.includes("could not be built")), problems.join("\n"));
    } finally {
      def.perPlan = before;
    }
  });
});

describe("facts come from the product, never from the row", () => {
  it("no row writes a status, an availability, a price, a plan or an install", () => {
    for (const s of STORE_APP_SOURCES)
      for (const key of ["status", "availability", "offers", "price", "plans", "install"])
        assert.ok(!(key in s), `${storeAppId(s.ref)} writes ${key}`);
    const written = { ...source("payroll"), status: "live" };
    has(
      storeSourceProblems(STORE_APP_SOURCES.map((s) => (s === source("payroll") ? written : s))),
      `payroll: writes "status"`,
    );
  });

  it("a literal status in the source text is found, line by line; comments are not code", () => {
    assert.deepEqual(
      literalStatusProblems(readFileSync(resolve(ROOT, SOURCE_FILE), "utf8"), SOURCE_FILE),
      [],
    );
    const text = [
      "// a Coming app shows no price",
      " * status: the status source decides",
      '  { status: "live" },',
      "  coming: 'coming',",
      '  pilotFlag: "apps.payments.live",',
    ].join("\n");
    const found = literalStatusProblems(text, "x.ts");
    assert.deepEqual(
      found.map((p) => p.split(" ")[0]),
      ["x.ts:3", "x.ts:4"],
    );
  });

  it("category: the shared list in @academorix/domain", () => {
    for (const e of INTEGRATION_DIRECTORY)
      if (e.catalogueId)
        assert.equal(entry(e.slug).category, storeCategoryOfIntegration(e.catalogueId), e.slug);
    for (const id of STORE_ADD_ON_IDS)
      assert.equal(entry(id.replaceAll("_", "-")).category, STORE_CATEGORY_OF_ADD_ON[id], id);
    for (const e of entries) assert.ok(APP_STORE_CATEGORY_IDS.includes(e.category), e.id);
    has(
      buildWith("stripe", (s) => {
        s.category = "grow";
      }).problems,
      "a written category would differ",
    );
  });

  it("names: a provider by its product name (never translated), an add-on in en and ar", () => {
    for (const e of INTEGRATION_DIRECTORY) {
      assert.equal(entry(e.slug).name.en, e.name);
      assert.equal(entry(e.slug).name.ar, e.name);
    }
    has(
      buildWith("stripe", (s) => {
        s.name = { en: "Stripe", ar: "سترايب" };
      }).problems,
      "a provider is named by its product name",
    );
    has(
      buildWith("payroll", (s) => {
        delete s.name;
      }).problems,
      "an add-on needs its name in en and ar",
    );
  });

  it("processing: each processor's place and country are the processor catalogue's, never written", () => {
    for (const e of entries)
      for (const p of e.processing) {
        const row = processorEntry(p.key);
        assert.ok(row, p.key);
        assert.equal(p.where, row.where);
        assert.equal(p.location, row.location);
        assert.equal(p.country, processingCountry(row.where));
      }
    assert.equal(processingCountry("uae"), "AE");
    assert.equal(processingCountry("saudi"), "SA");
    assert.equal(processingCountry("us"), "US");
    for (const where of ["cell", "eu", "global", "device", "academy", "unconfirmed"])
      assert.equal(processingCountry(where), null, where);
    assert.equal(entry("uae-pass").processing[0].country, "AE");
    has(
      problemsAfter("unifonic", (e) => {
        e.processing[0].country = "AE";
      }),
      `"unifonic" country AE is not where it processes (saudi)`,
    );
    has(
      buildWith("stripe", (s) => {
        s.processors = ["notAProcessor"];
      }).problems,
      `processor "notAProcessor" is not in the processor catalogue`,
    );
  });

  it("partners: names from the directory, marks only from provider-marks.ts", () => {
    for (const e of entries)
      for (const p of e.worksWith)
        assert.equal(p.mark, p.key in PROVIDER_MARKS, `${e.id} ${p.key}`);
    assert.deepEqual(
      entry("ads-connector").worksWith.map((p) => [p.key, p.name, p.mark]),
      [
        ["meta", "Meta", true],
        ["google-ads", "Google Ads", false],
      ],
    );
    has(
      buildWith("stripe", (s) => {
        s.worksWith = ["stripe", "unknown-partner"];
      }).problems,
      `partner "unknown-partner" is neither a directory provider nor named`,
    );
  });
});

describe("status: the one status source, fed by the pilot switches", () => {
  it("every environment's status is the status source's answer", () => {
    for (const e of entries)
      for (const env of STORE_ENVS)
        assert.equal(e.availability[env].status, storeAppStatus(e.ref, env), `${e.id} ${env}`);
  });

  it("without a switch, the landing's own answer: the directory for a provider, the add-on page for an add-on", () => {
    for (const d of INTEGRATION_DIRECTORY) {
      const e = entry(d.slug);
      assert.equal(landingStatus(e.ref), d.status === "live" ? "live" : "coming", d.slug);
      if (e.pilotFlag === null)
        for (const env of STORE_ENVS)
          assert.equal(e.availability[env].status, landingStatus(e.ref));
    }
    for (const id of STORE_ADD_ON_IDS) {
      const e = entry(id.replaceAll("_", "-"));
      assert.equal(landingStatus(e.ref), addOnLandingStatus(id, null), id);
    }
  });

  it("the switches sit inside the one source: the store home's shelves and the catalogue agree in every environment", () => {
    for (const env of STORE_ENVS) {
      const at = { env };
      const shelves = storeShelves(null, at);
      const onShelf = new Map(
        [...shelves.free, ...shelves.addOns, ...shelves.coming].map((s) => [
          s.kind === "connection" ? s.id : s.id.replaceAll("_", "-"),
          s.status,
        ]),
      );
      for (const d of INTEGRATION_DIRECTORY)
        assert.equal(
          connectionStatus(d, at),
          entry(d.slug).availability[env].status,
          `${d.slug} ${env}`,
        );
      for (const id of STORE_ADD_ON_IDS) {
        const e = byId.get(id.replaceAll("_", "-"));
        if (!e) continue; // sold on no plan: off the page
        assert.equal(addOnStatus(id, null, at), e.availability[env].status, `${id} ${env}`);
      }
      for (const e of entries)
        if (onShelf.has(e.id))
          assert.equal(
            onShelf.get(e.id),
            e.availability[env].status,
            `${e.id} on the ${env} shelves`,
          );
    }
  });

  it("in production, Payments, the Ads connector and Live streaming are Coming while their switches are off", () => {
    for (const [id, flag] of [
      ["stripe", "apps.payments.live"],
      ["ads-connector", "apps.adsConnector.live"],
      ["live-streaming", "apps.liveStreaming.live"],
    ]) {
      const e = entry(id);
      assert.equal(e.pilotFlag, flag, id);
      assert.equal(pilotFlagOn(flag, "production"), false, flag);
      assert.deepEqual(e.availability.production, { status: "coming" }, id);
      // The Ads connector is off sale (CTO 28 Nov): Coming in staging too.
      assert.equal(
        e.availability.staging.status,
        id === "ads-connector" ? "coming" : "live",
        `${id} staging`,
      );
    }
  });

  it("they go live with the switch, and with nothing else", () => {
    const on = { "apps.payments.live": true, "apps.adsConnector.live": true };
    const r = buildStoreCatalogue({ ...build, flagOverrides: on });
    const after = new Map(r.entries.map((e) => [e.id, e]));
    assert.equal(after.get("stripe")?.availability.production.status, "live");
    // The Ads connector stays Coming while the price book has it off sale (CTO 28 Nov).
    assert.equal(after.get("ads-connector")?.availability.production.status, "coming");
    assert.equal(after.get("live-streaming")?.availability.production.status, "coming");
    // A switch is a switch: a stray value of the wrong type is ignored, never coerced.
    assert.equal(
      pilotFlagOn("apps.payments.live", "production", { "apps.payments.live": "yes" }),
      false,
    );
    // An Ops chip cannot lift an app over its switch.
    const record = new Map([[addOnChipKey("ads-connector"), "live"]]);
    assert.equal(storeAppStatus(entry("ads-connector").ref, "production", { record }), "coming");
  });

  it("Wearables, Accounting, the support desks and the Branded store app are Coming in production", () => {
    for (const id of ["wearables", "footbar", "branded-app"])
      assert.equal(entry(id).availability.production.status, "coming", id);
    // Payroll and WPS went live in production with the CTO's ruling of 2 Dec 2026 (FIG-88).
    assert.equal(entry("payroll").availability.production.status, "live");
    assert.equal(entry("wearables").pilotFlag, "wearables");
    assert.equal(MODULE_FLAGS.wearables.pilot, false);
    for (const id of ["quickbooks", "xero", "odoo", "zendesk", "freshdesk", "tawk-to"])
      for (const env of STORE_ENVS)
        assert.deepEqual(entry(id).availability[env], { status: "coming" }, `${id} ${env}`);
  });

  it("the Ops record, when given, moves an add-on with a page where its switch lets it", () => {
    const id = STORE_ADD_ON_IDS.find(
      (a) => slugOfAddOn(a) !== null && entry(a.replaceAll("_", "-")).pilotFlag === null,
    );
    assert.ok(id);
    const record = new Map([[addOnChipKey(slugOfAddOn(id)), "coming"]]);
    const r = buildStoreCatalogue({ ...build, statusRecord: record });
    const moved = r.entries.find((e) => e.id === id.replaceAll("_", "-"));
    for (const env of STORE_ENVS) assert.deepEqual(moved?.availability[env], { status: "coming" });
    has(
      storeEntryProblems(entry(id.replaceAll("_", "-")), { ...refs, statusRecord: record }),
      "the status source says coming (a written status)",
    );
  });

  it("the store's switches are flags of the catalogue: off in production (Payroll and WPS on), on in staging, in no all-on list", () => {
    const allOn = readFileSync(
      resolve(
        ROOT,
        "services/platform/config/src/database/migrations/3_owner_all_on_2026_11_28.up.sql",
      ),
      "utf8",
    );
    for (const key of STORE_SWITCHES) {
      const def = FLAG_CATALOGUE[key];
      assert.ok(def, key);
      assert.equal(def.kind, "capability");
      // Payroll and WPS is live in production since the CTO's ruling of 2 Dec 2026 (FIG-88).
      const production = key === "apps.payrollWps.live";
      assert.deepEqual(def.default, { development: true, staging: true, production }, key);
      assert.equal(def.tenantOverridable, false, key);
      assert.ok(FLAG_META[key], `${key} has its owner row`);
      assert.ok(!allOn.includes(key), `${key} is in the owner's all-on migration`);
      assert.ok(
        entries.some((e) => e.pilotFlag === key),
        `${key} switches an app`,
      );
    }
    has(
      problemsAfter("stripe", (e) => {
        e.pilotFlag = "apps.nothing.live";
      }),
      `pilotFlag "apps.nothing.live" is not a key of the flag catalogue`,
    );
  });

  it("a hand-written status in the file is a problem", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.availability.production = structuredClone(e.availability.staging);
      }),
      "availability.production says live; the status source says coming (a written status)",
    );
  });
});

describe("a Coming app never carries a price or an install card", () => {
  it("by shape: Coming is the status alone, in every environment of every entry", () => {
    for (const e of entries)
      for (const env of STORE_ENVS)
        if (e.availability[env].status === "coming")
          assert.deepEqual(Object.keys(e.availability[env]), ["status"], `${e.id} ${env}`);
    assert.deepEqual(
      availabilityOf("coming", entry("payroll").availability.staging.offers, { shots: [] }),
      {
        status: "coming",
      },
    );
    assert.equal(storeOfferOn(entry("live-streaming"), "production", "pro"), null);
    assert.equal(storeOfferOn(entry("live-streaming"), "staging", "pro")?.offer, "price");
    // Live in production since the CTO's ruling of 2 Dec 2026 (FIG-88): the same offer as staging.
    assert.equal(storeOfferOn(entry("payroll"), "production", "starter")?.offer, "price");
  });

  it("a Coming app with a price or an install card is a problem", () => {
    has(
      problemsAfter("payroll", (e) => {
        e.availability.production = { status: "coming", offers: e.availability.staging.offers };
      }),
      "availability.production: a Coming app carries no price or install card (found offers)",
    );
    has(
      problemsAfter("quickbooks", (e) => {
        e.availability.production = { status: "coming", install: true };
      }),
      "a Coming app carries no price or install card (found install)",
    );
  });

  it("the install card: sold on a plan other than by contract, and something to set up", () => {
    assert.equal(live(entry("own-domain"), "production").install, true);
    assert.equal(live(entry("resend"), "production").install, false, "behind the scenes");
    assert.equal(live(entry("uae-pass"), "production").install, false, "behind the scenes");
    assert.equal(live(entry("sms-sender-ae"), "production").install, false, "contract only");
    assert.equal(storeInstallable([{ plan: "pro", offer: "contract" }], { shots: [] }), false);
    assert.equal(
      storeInstallable([{ plan: "pro", offer: "free" }], { none: "behindTheScenes" }),
      false,
    );
    has(
      problemsAfter("sms-sender-ae", (e) => {
        e.availability.production.install = true;
      }),
      "an install card for an app sold only by contract",
    );
  });
});

describe("price lines resolve in the price book (integer minor units)", () => {
  const amountsOf = (offers) =>
    offers.flatMap((o) =>
      o.offer === "price"
        ? [o.price, o.setup, o.unit].filter(Boolean)
        : o.offer === "included" && o.unit
          ? [o.unit]
          : [],
    );
  const offersOf = (e) => {
    for (const env of STORE_ENVS)
      if (e.availability[env].status !== "coming") return e.availability[env].offers;
    return [];
  };

  it("every amount is the price table's, key and minor units, in every currency", () => {
    let seen = 0;
    for (const e of entries)
      for (const env of STORE_ENVS) {
        const a = e.availability[env];
        if (a.status === "coming") continue;
        for (const amount of amountsOf(a.offers)) {
          seen++;
          assert.deepEqual(amount.minor, refs.priceTable[amount.key], `${e.id} ${amount.key}`);
          for (const minor of Object.values(amount.minor)) assert.ok(Number.isInteger(minor));
        }
      }
    assert.ok(seen > 20);
  });

  it("an add-on's plans are the price book's (not sold → absent; contract → no amount)", () => {
    for (const id of STORE_ADD_ON_IDS) {
      const e = entry(id.replaceAll("_", "-"));
      const want = ACADEMY_PLAN_IDS.filter((p) => ADD_ONS[id].perPlan[p].kind !== "not_sold");
      assert.deepEqual(e.requirements.plans, want, id);
      assert.equal(e.requirements.minimumPlan, ADD_ONS[id].minimumPlan, id);
      for (const o of offersOf(e)) {
        const on = ADD_ONS[id].perPlan[o.plan];
        assert.equal(o.offer, on.kind === "price" ? "price" : on.kind, `${id} ${o.plan}`);
        if (o.offer === "contract") assert.deepEqual(Object.keys(o).sort(), ["offer", "plan"]);
      }
    }
  });

  it("a provider is free or included on every plan, or carries its add-on's offers", () => {
    for (const d of INTEGRATION_DIRECTORY) {
      const e = entry(d.slug);
      if (d.price.kind === "addOn")
        assert.deepEqual(offersOf(e), offersOf(entry(d.price.addOn.replaceAll("_", "-"))), d.slug);
      else {
        assert.deepEqual(e.requirements.plans, [...ACADEMY_PLAN_IDS]);
        for (const o of offersOf(e)) assert.equal(o.offer, d.price.kind);
      }
    }
  });

  it("shown with the landing's one money function: AED with two decimals for the chosen plan", () => {
    const payroll = storeOfferOn(entry("payroll"), "staging", "starter");
    assert.equal(payroll?.offer, "price");
    assert.equal(payroll.line, "employees");
    assert.equal(payroll.count, 5);
    const aed = storePriceText(payroll.price, "AED");
    assert.match(aed, /^AED\s\d[\d,]*\.\d{2}$/);
    assert.equal(
      aed.replace(/\s/, " "),
      `AED ${(ADD_ONS.payroll.perPlan.starter.amount.AED / 100).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    );
    assert.equal(storePriceText(payroll.price, "KWD"), null);
  });

  it("a drifted, fractional or unknown amount is a problem", () => {
    const first = (e) => e.availability.staging.offers.find((o) => o.price);
    has(
      problemsAfter("payroll", (e) => {
        first(e).price.minor.AED += 100;
      }),
      "AED differs from the price book",
    );
    has(
      problemsAfter("payroll", (e) => {
        first(e).price.minor.AED = 99.5;
      }),
      "AED is not integer minor units",
    );
    has(
      problemsAfter("payroll", (e) => {
        first(e).price.key = "addon.payroll.nowhere";
      }),
      `price "addon.payroll.nowhere" is not in the price book`,
    );
    has(
      problemsAfter("payroll", (e) => {
        delete first(e).price.minor.USD;
      }),
      "currencies differ from the price book",
    );
  });

  it("plans out of order, below the minimum plan or missing are problems", () => {
    has(
      problemsAfter("own-domain", (e) => {
        e.requirements.plans = ["pro", "starter"];
      }),
      "plans out of plan order",
    );
    has(
      problemsAfter("white-label", (e) => {
        e.requirements.plans = ["starter", "pro"];
      }),
      "starter is below the minimum plan pro",
    );
    has(
      problemsAfter("white-label", (e) => {
        e.requirements.plans = [];
      }),
      "no plan has it",
    );
  });
});

describe("who decides", () => {
  it("anything sold at a price or under a contract is decided by settings.billing.manage", () => {
    for (const e of entries)
      for (const env of STORE_ENVS) {
        const a = e.availability[env];
        if (
          a.status !== "coming" &&
          a.offers.some((o) => o.offer === "price" || o.offer === "contract")
        )
          assert.equal(e.requirements.permission, BILLING_PERMISSION, e.id);
      }
    has(
      problemsAfter("payroll", (e) => {
        e.requirements.permission = "payroll.view";
      }),
      `so ${BILLING_PERMISSION} decides`,
    );
  });

  it("the permission is a key of the permission catalogue", () => {
    for (const e of entries) assert.ok(refs.permissions.includes(e.requirements.permission), e.id);
    has(
      problemsAfter("stripe", (e) => {
        e.requirements.permission = "stripe.connect.anything";
      }),
      `permission "stripe.connect.anything" is not in the permission catalogue`,
    );
  });
});

describe("icon: partner marks, and the app icon family for ours", () => {
  it("the family is the board's 25 tiles, in the board's order", () => {
    assert.equal(STORE_APP_ICON_NAMES.length, 25);
    assert.deepEqual(STORE_APP_ICON_NAMES.slice(0, 3), [
      "ads-connector",
      "guided-onboarding",
      "payments",
    ]);
    assert.deepEqual(STORE_APP_ICON_NAMES.slice(-2), ["background-checks", "identity-checks"]);
    assert.equal(new Set(STORE_APP_ICON_NAMES).size, 25);
  });

  it("the catalogue names the brand's tiles: one list, each with its art", () => {
    assert.deepEqual([...STORE_APP_ICON_NAMES], [...APP_ICON_NAMES]);
    for (const name of STORE_APP_ICON_NAMES) assert.ok(name in APP_ICONS, name);
  });

  it("each of our apps wears a tile of the family; a partner its own mark or its name", () => {
    for (const id of STORE_ADD_ON_IDS) {
      const e = entry(id.replaceAll("_", "-"));
      assert.equal(e.icon.kind, "app", e.id);
      assert.ok(STORE_APP_ICON_NAMES.includes(e.icon.name), e.id);
    }
    assert.deepEqual(entry("payroll").icon, { kind: "app", name: "payroll-wps" });
    assert.deepEqual(entry("webhooks-api").icon, { kind: "app", name: "developer-api" });
    assert.deepEqual(entry("own-domain").icon, { kind: "app", name: "own-domain" });
    assert.deepEqual(entry("sms-sender-ae").icon, { kind: "app", name: "text-messages" });
    for (const d of INTEGRATION_DIRECTORY)
      if (d.slug in PROVIDER_MARKS)
        assert.deepEqual(entry(d.slug).icon, { kind: "mark", partner: d.slug });
  });

  it("a wrong icon is a problem", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.icon = { kind: "nameTile", partner: "stripe" };
      }),
      "has a mark; a name tile would hide it",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.icon = { kind: "mark", partner: "not-a-mark" };
      }),
      `no mark for "not-a-mark" in provider-marks.ts`,
    );
    has(
      problemsAfter("payroll", (e) => {
        e.icon = { kind: "app", name: "rocket" };
      }),
      `"rocket" is not a tile of the app icon family`,
    );
    has(
      problemsAfter("payroll", (e) => {
        e.icon = { kind: "pictogram", name: "payment" };
      }),
      "one of our own apps shows its tile of the app icon family",
    );
    has(
      problemsAfter("zendesk", (e) => {
        e.icon = { kind: "app", name: "support-desk" };
      }),
      "a partner's app shows its own mark or its name, never one of our tiles",
    );
  });
});

describe("words in en and ar (a missing Arabic word is a problem)", () => {
  it("the Arabic in Arabic script, the English without it, and neither missing", () => {
    has(
      problemsAfter("payroll", (e) => {
        delete e.tagline.ar;
      }),
      "tagline.ar is missing",
    );
    has(
      problemsAfter("payroll", (e) => {
        e.tagline.ar = "";
      }),
      "tagline.ar is empty",
    );
    has(
      problemsAfter("payroll", (e) => {
        e.tagline.ar = "Run pay";
      }),
      "tagline.ar is not written in Arabic",
    );
    has(
      problemsAfter("payroll", (e) => {
        e.name.ar = "Payroll";
      }),
      "name.ar is not written in Arabic",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.tagline.en = "استقبل المدفوعات";
      }),
      "tagline.en carries Arabic script",
    );
    has(
      storeSourceProblems(
        STORE_APP_SOURCES.map((s) =>
          s === source("payroll") ? { ...s, name: { en: "Payroll and WPS" } } : s,
        ),
      ),
      "payroll: name.ar is missing",
    );
    assert.deepEqual(textProblems("x", { en: "Pay", ar: "الرواتب" }, true), []);
  });

  it("every word of the closed vocabularies is in English and in Arabic script", () => {
    for (const words of [...Object.values(DATA_KINDS), ...Object.values(DISCONNECT_KINDS)]) {
      assert.ok(words.en.trim().length > 0);
      assert.match(words.ar, /[؀-ۿ]/);
    }
  });

  it("the catalogue's own words join the native-read queue, every one with its Arabic", async () => {
    const queue = JSON.parse(readFileSync(REVIEW_OUT, "utf8"));
    assert.equal(queue.source, "apps-store-catalogue");
    assert.match(queue.draft, /Modern Standard Arabic/);
    const keys = new Set(queue.rows.map((r) => r.key));
    for (const id of STORE_ADD_ON_IDS)
      assert.ok(keys.has(`app.${id.replaceAll("_", "-")}.name`), id);
    for (const e of entries) assert.ok(keys.has(`app.${e.id}.tagline`), e.id);
    for (const kind of Object.keys(DATA_KINDS)) assert.ok(keys.has(`data.${kind}`), kind);
    for (const kind of Object.keys(DISCONNECT_KINDS))
      assert.ok(keys.has(`disconnect.${kind}`), kind);
    for (const r of queue.rows) assert.match(r.ar, /[؀-ۿ]/, r.key);
    assert.deepEqual(queue.rows, await reviewRows(entries));
  });

  it("no ranking word, in either language, and no ranking field anywhere", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.tagline.en = "The most popular way to get paid.";
      }),
      "ranks the app",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.tagline.ar = "الأكثر استخدامًا لاستقبال المدفوعات.";
      }),
      "ranks the app",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.rating = 4.8;
      }),
      `field "entry.rating" would rank the app`,
    );
    has(
      problemsAfter("stripe", (e) => {
        e.requirements.installCount = 120;
      }),
      "would rank the app",
    );
  });

  it("a category outside the shared list is a problem", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.category = "popular";
      }),
      `category "popular" is not in the shared list`,
    );
  });
});

describe("no canvas blob id anywhere", () => {
  it("the generated entries and the rows hold none", () => {
    for (const e of entries) assert.deepEqual(blobProblems(e, e.id), [], e.id);
    for (const s of STORE_APP_SOURCES) assert.deepEqual(blobProblems(s, storeAppId(s.ref)), []);
  });

  it("a /_blob/ address or a bare canvas id is a problem, in an entry or a row", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.screens.shots[0].captures[0].file = "/_blob/PENDING-apps-scene-175";
      }),
      "holds a canvas blob id",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.screens.shots[0].captures[0].file = "305ca996fb2b4fb76e1d0dd2a9f3fe6d";
      }),
      "holds a canvas blob id",
    );
    has(
      storeSourceProblems(
        STORE_APP_SOURCES.map((s) =>
          s === source("own-domain")
            ? { ...s, tagline: { ...s.tagline, en: "See 3e37a3dec8df6e1a9bd32acd00180284" } }
            : s,
        ),
      ),
      "own-domain.tagline.en holds a canvas blob id",
    );
  });
});

describe("screenshots: the docs pipeline's shots, en and ar, light and dark", () => {
  it("every shot of a built entry has its four captures at the pipeline's file", () => {
    for (const e of entries) {
      if (!("shots" in e.screens)) continue;
      assert.ok(e.screens.shots.length > 0, e.id);
      for (const shot of e.screens.shots) {
        assert.equal(build.shots[shot.id].app, "console");
        assert.deepEqual(
          shot.captures.map((c) => [c.lang, c.mode, c.file]),
          [
            ["en", "light", shotFile("en", "light", shot.id)],
            ["en", "dark", shotFile("en", "dark", shot.id)],
            ["ar", "light", shotFile("ar", "light", shot.id)],
            ["ar", "dark", shotFile("ar", "dark", shot.id)],
          ],
        );
        assert.equal(shot.caption.en, build.shots[shot.id].caption.en);
        assert.equal(shot.alt.ar, build.shots[shot.id].alt.ar);
      }
    }
  });

  it("a capture counts as there only when the pipeline's manifest lists it", () => {
    const captured = { ...build.captured, [shotKey("ar", "dark", "store-sms")]: true };
    const r = buildStoreCatalogue({ ...build, captured });
    const shot = r.entries.find((e) => e.id === "unifonic").screens.shots[0];
    assert.deepEqual(
      shot.captures.map((c) => c.captured),
      [false, false, false, true],
    );
  });

  it("Live or Beta somewhere needs screenshots; Coming everywhere has none; a stated reason must fit", () => {
    for (const e of entries) {
      const everywhere = STORE_ENVS.every((env) => e.availability[env].status === "coming");
      if (everywhere) assert.deepEqual(e.screens, { none: "notBuilt" }, e.id);
      else assert.notDeepEqual(e.screens, { none: "notBuilt" }, e.id);
    }
    has(
      problemsAfter("stripe", (e) => {
        e.screens = { none: "notBuilt" };
      }),
      "it is Live or Beta somewhere, so it needs screenshots",
    );
    has(
      problemsAfter("whatsapp", (e) => {
        e.screens = structuredClone(entry("stripe").screens);
      }),
      "an app Coming everywhere has nothing to capture yet",
    );
    has(
      problemsAfter("payroll", (e) => {
        e.screens = { none: "behindTheScenes" };
      }),
      "behind the scenes only for a part of every plan",
    );
    has(
      problemsAfter("payroll", (e) => {
        e.screens = { none: "peopleService" };
      }),
      "a service of our team only for a price-book service or one-off",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.screens.shots = [];
      }),
      "screens: no screenshot",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.screens.shots[0].captures = e.screens.shots[0].captures.filter((c) => c.mode !== "dark");
      }),
      "lacks its en dark capture",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.screens.shots[0].captures[1].file = "public/brand/shot.png";
      }),
      "is not a file of the docs pipeline",
    );
  });

  it("a shot outside the docs catalogue, of another app, or without en and ar words is a problem", () => {
    has(
      buildWith("stripe", (s) => {
        s.screens = { shots: ["store-nowhere"] };
      }).problems,
      `shot "store-nowhere" is not in the docs screenshot catalogue`,
    );
    const shots = {
      ...build.shots,
      "store-payments": { ...build.shots["store-payments"], app: "mobile" },
      "store-sms": { ...build.shots["store-sms"], caption: { en: "SMS" } },
    };
    has(buildWith("stripe", () => {}, { shots }).problems, "is not a console shot");
    has(buildWith("unifonic", () => {}, { shots }).problems, "needs a caption and an alt text");
  });
});

describe("what it reads, changes and never touches, and if you disconnect", () => {
  it("every app Live or Beta somewhere discloses in the closed vocabularies; Coming everywhere may say not built", () => {
    for (const e of entries) {
      if (e.access === "notBuilt") {
        for (const env of STORE_ENVS) assert.equal(e.availability[env].status, "coming", e.id);
        continue;
      }
      for (const list of [e.access.reads, e.access.changes, e.access.never])
        for (const kind of list) assert.ok(kind in DATA_KINDS, `${e.id} ${kind}`);
      assert.ok(e.access.never.length > 0, e.id);
      assert.ok(e.access.ifDisconnected.length > 0, e.id);
      for (const kind of e.access.ifDisconnected)
        assert.ok(kind in DISCONNECT_KINDS, `${e.id} ${kind}`);
    }
    assert.deepEqual(entry("wearables").access.ifDisconnected, [
      "stops_receiving",
      "wearable_data_retention",
      "billing_stops",
    ]);
  });

  it("a broken disclosure is a problem", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.access = "notBuilt";
      }),
      "discloses what it reads, changes and never touches",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.never = [...e.access.never, "payments"];
      }),
      `"payments" is both touched and never touched`,
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.reads = [...e.access.reads, "everything"];
      }),
      `"everything" is not a data kind`,
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.never = [];
      }),
      "never is empty",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.reads = [];
        e.access.changes = [];
      }),
      "reads and changes are both empty",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.ifDisconnected = [];
      }),
      "ifDisconnected is empty",
    );
    has(
      problemsAfter("stripe", (e) => {
        e.access.ifDisconnected = ["vanishes"];
      }),
      `ifDisconnected: "vanishes" is not a disconnect kind`,
    );
  });

  it("an app Live or Beta somewhere names its processors", () => {
    has(
      problemsAfter("stripe", (e) => {
        e.processing = [];
      }),
      "processing: no processor named",
    );
  });
});

describe("release items gate opening in production", () => {
  it("missing captures (once per capture), console screens still missing and untraced providers", () => {
    const items = storeReleaseItems(entries);
    assert.ok(
      items.some((i) => /^capture en\/light\/store-sms is missing \(.*unifonic.*\)$/.test(i)),
    );
    assert.equal(items.filter((i) => i.startsWith("capture en/light/store-sms ")).length, 1);
    assert.ok(items.includes("identity-checks: the console has no screen for it yet"));
    assert.ok(
      items.includes(
        "background-checks: an outside provider is not in the processor catalogue yet",
      ),
    );
  });

  it("while the store is closed they are listed, once it opens they fail the check", () => {
    assert.deepEqual(storeCatalogueProblems(entries, refs), []);
    const open = storeCatalogueProblems(entries, { ...refs, storeInProduction: true });
    assert.ok(open.length > 0);
    for (const p of open) assert.match(p, /^open in production: /);
  });

  it("every capture there and no other item: nothing blocks", () => {
    const all = {};
    for (const shot of Object.keys(build.shots))
      for (const lang of ["en", "ar"])
        for (const mode of ["light", "dark"]) all[shotKey(lang, mode, shot)] = true;
    const ready = buildStoreCatalogue({ ...build, captured: all }).entries.filter(
      (e) => !("none" in e.screens && e.screens.none === "noConsoleScreen") && !e.untracedProvider,
    );
    assert.deepEqual(storeReleaseItems(ready), []);
  });
});
