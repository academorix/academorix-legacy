/**
 * The store's Install (ACA-2606, board AppsStore F4): the link opens the console's app drawer with
 * the app's id and nothing else, only a priced Live or Beta add-on shows one and only while paid apps
 * can be charged (`ADD_ON_BILLING_READY`, the switch the console's drawer reads; r3), and the status the
 * console's server reads (`addOnStoreStatus` in `@academorix/domain`) is the one the store and the
 * landing's Coming badges show (`addOnStatus`), for every add-on, Ops chip value, environment and
 * pilot switch, and the server reads the very switch the catalogue names for each app.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { storeInstallHref } = await import("../../src/functions/apps-store/install.function.ts");
const {
  addOnStatus,
  addOnKey,
  pilotFlagOn,
  pilotSwitchOf,
  pricedOn,
  storeAddOnConfig,
  storeShelves,
} = await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { ADDON_OF, ADDON_SLUGS, addOnChipKey } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const {
  ADD_ON_BILLING_READY,
  APPS_STORE_IN_PRODUCTION: DOMAIN_IN_PRODUCTION,
  ADD_ON_STATUS_SLUG,
  ADD_ON_DATA_ACCESS,
  ADD_ON_PILOT_SWITCH,
  addOnOfStoreAppId,
  addOnPilotSwitch,
  addOnStatusChipKey,
  addOnStoreStatus,
  installOffer,
  storeShowsInstall,
} = await import("../../../../../packages/academorix/domain/src/core/site/app-install.ts");
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/academy-plans.ts");
const { STORE_APP_SOURCES } =
  await import("../../src/functions/apps-store/catalogue-source.function.ts");
const { APPS_STORE_IN_PRODUCTION } =
  await import("../../src/functions/apps-store/hosts.function.mjs");

const IDS = Object.keys(ADD_ONS);
const ENVS = ["development", "staging", "production"];
const CONSOLE = "https://console.academorix.com";

describe("the Install link carries the app id only", () => {
  it("opens <console>/apps/<appId>", () => {
    assert.equal(storeInstallHref("own-domain", CONSOLE), `${CONSOLE}/apps/own-domain`);
    assert.equal(storeInstallHref("own-domain", `${CONSOLE}/`), `${CONSOLE}/apps/own-domain`);
  });

  it("never carries a tenant, price, plan, permission, query or fragment", () => {
    for (const id of IDS) {
      const href = storeInstallHref(addOnKey(id), CONSOLE);
      assert.ok(href, id);
      const url = new URL(href);
      assert.equal(url.search, "", id);
      assert.equal(url.hash, "", id);
      assert.equal(url.pathname, `/apps/${addOnKey(id)}`, id);
      assert.equal(addOnOfStoreAppId(url.pathname.split("/")[2]), id);
      // `plan(?!ner)`: the Planner is an app of its own (ACA-1334), so its id may say "planner".
      assert.doesNotMatch(href, /tenant|price|plan(?!ner)|perm|amount|ten_/i, id);
    }
  });

  it("refuses an id that is not a store app id, and a build without a console", () => {
    for (const bad of [
      "own-domain?tenant=ten_1",
      "own-domain#price=1",
      "../settings",
      "Own-Domain",
      "own_domain",
      "",
      "a".repeat(49),
    ])
      assert.equal(storeInstallHref(bad, CONSOLE), null, bad);
    assert.equal(storeInstallHref("own-domain", undefined), null);
    assert.equal(storeInstallHref("own-domain", "http://console.example.com"), null);
    assert.equal(storeInstallHref("own-domain", "not a url"), null);
  });
});

describe("one status source: the console's server says what the store says", () => {
  it("the add-on pages map onto the same add-ons both ways", () => {
    for (const slug of ADDON_SLUGS) {
      const id = ADDON_OF[slug];
      if (id === null) continue;
      // sms-sender stands for the UAE sender; the Saudi one has no page of its own.
      assert.equal(ADD_ON_STATUS_SLUG[id], slug, `${slug} → ${id}`);
      assert.equal(addOnStatusChipKey(id), addOnChipKey(slug));
    }
    for (const id of IDS) {
      const slug = ADD_ON_STATUS_SLUG[id];
      if (slug !== null) assert.equal(ADDON_OF[slug], id, `${id} → ${slug}`);
    }
  });

  it("the server's pilot switch for every add-on is the one the store's catalogue names", () => {
    for (const id of IDS)
      assert.equal(addOnPilotSwitch(id), pilotSwitchOf({ kind: "addOn", id }), id);
    for (const row of STORE_APP_SOURCES)
      if (row.ref.kind === "addOn")
        assert.equal(row.pilotFlag ?? null, addOnPilotSwitch(row.ref.id), row.ref.id);
    // Every switch the server reads is one the store reads too (no server-only switch).
    for (const [id, key] of Object.entries(ADD_ON_PILOT_SWITCH))
      assert.equal(pilotSwitchOf({ kind: "addOn", id }), key, id);
  });

  it("for every add-on, Ops chip and environment, the server's status is the store's", () => {
    for (const env of ENVS)
      for (const id of IDS)
        for (const chip of [null, "live", "beta_invite", "coming"]) {
          const key = addOnStatusChipKey(id);
          const record = key && chip ? new Map([[key, chip]]) : new Map();
          const sw = addOnPilotSwitch(id);
          const switchOn = sw === null || pilotFlagOn(sw, env);
          assert.equal(
            // Each environment's own configuration on both sides (ACA-2971 lt5).
            addOnStoreStatus(id, chip, switchOn, storeAddOnConfig(env)),
            addOnStatus(id, record, { env }),
            `${id} with ${chip} in ${env}`,
          );
        }
  });

  it("a switch turned off or on by an operator moves both the same way", () => {
    for (const [id, key] of Object.entries(ADD_ON_PILOT_SWITCH))
      for (const value of [true, false]) {
        const at = { env: "production", flagOverrides: { [key]: value } };
        assert.equal(pilotFlagOn(key, "production", at.flagOverrides), value, key);
        assert.equal(
          addOnStoreStatus(id, null, value, storeAddOnConfig("production")),
          addOnStatus(id, new Map(), at),
          `${id} with ${key}=${value}`,
        );
      }
  });

  it("in production the held apps of ruling 3 are Coming on the server while their switch is off", () => {
    for (const id of ["payroll", "live_streaming", "branded_app", "ads_connector", "wearables"]) {
      const sw = addOnPilotSwitch(id);
      assert.ok(sw, id);
      assert.equal(pilotFlagOn(sw, "production"), false, sw);
      assert.equal(
        addOnStoreStatus(id, "live", false, storeAddOnConfig("production")),
        "coming",
        id,
      );
    }
  });
});

describe("only a priced Live or Beta add-on shows an Install, once billing is ready", () => {
  it("a Coming add-on (its Ops chip off) never shows one, on any plan", () => {
    const record = new Map(
      IDS.flatMap((id) => {
        const key = addOnStatusChipKey(id);
        return key ? [[key, "coming"]] : [];
      }),
    );
    const shelves = storeShelves(record, { env: "development" });
    for (const plan of ACADEMY_PLAN_IDS)
      for (const { addOn } of pricedOn(shelves.addOns, plan))
        assert.equal(storeShowsInstall(addOn.status, installOffer(addOn.id, plan), true), true);
    for (const entry of shelves.coming)
      if (entry.kind === "addOn")
        for (const plan of ACADEMY_PLAN_IDS)
          assert.equal(storeShowsInstall(entry.status, installOffer(entry.id, plan), true), false);
  });

  it("an unpriced add-on (contract or price on request) shows none", () => {
    assert.equal(storeShowsInstall("live", installOffer("sms_sender_ae", "pro"), true), false);
    assert.equal(storeShowsInstall("live", installOffer("own_domain", "business"), true), false);
    assert.equal(storeShowsInstall("live", installOffer("own_domain", "pro"), true), true);
  });

  it("while paid apps can't be charged no add-on shows an Install, on any shelf, plan or environment", () => {
    // The switch the console's drawer reads: off, it refuses every paid app as billing_pending.
    assert.equal(ADD_ON_BILLING_READY, false);
    for (const env of ENVS) {
      const shelves = storeShelves(new Map(), { env });
      for (const plan of ACADEMY_PLAN_IDS)
        for (const { addOn } of pricedOn(shelves.addOns, plan)) {
          assert.equal(storeShowsInstall(addOn.status, installOffer(addOn.id, plan), false), false);
          // the default is the switch itself, so the store follows it with no other change
          assert.equal(storeShowsInstall(addOn.status, installOffer(addOn.id, plan)), false);
        }
    }
  });

  it("the home draws the Install through the shared rule and the id-only link", () => {
    const home = readFileSync(
      new URL("../../src/components/land/sections/apps-store/home.tsx", import.meta.url),
      "utf8",
    );
    assert.match(home, /storeShowsInstall\(addOn\.status, installOffer\(addOn\.id, plan\)\)/);
    assert.match(home, /storeInstallHref\(addOnKey\(addOn\.id\)\)/);
  });

  it("a shelf card with no Install on any plan has no foot, so the whole card links to its page", () => {
    const home = readFileSync(
      new URL("../../src/components/land/sections/apps-store/home.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      home,
      /const foot = handOff\.some\(\(v\) => v\.node\) \? <PlanVariants variants=\{handOff\} \/> : undefined;/,
    );
    assert.match(home, /card\(app, addOn\.status, foot\)/);
  });
});

describe("the store page and the console drawer disclose the same access", () => {
  it("every add-on row of the catalogue reads its disclosure from the domain", () => {
    for (const row of STORE_APP_SOURCES) {
      if (row.ref.kind !== "addOn" || row.access === "notBuilt") continue;
      const { reads, changes, never } = row.access;
      assert.deepEqual({ reads, changes, never }, ADD_ON_DATA_ACCESS[row.ref.id], row.ref.id);
    }
  });
});

describe("one production switch for the store, the console drawer and the install endpoints", () => {
  it("the store's switch (hosts.mjs) equals the domain's that the console and tenancy read", () => {
    assert.equal(APPS_STORE_IN_PRODUCTION, DOMAIN_IN_PRODUCTION);
  });
});
