/**
 * The store's Install (ACA-2606, board AppsStore F4): the link opens the console's app drawer with
 * the app's id and nothing else, only a priced Live or Beta add-on shows one, and the status the
 * console's server reads (`addOnStoreStatus` in `@academorix/domain`) is the one the store and the
 * landing's Coming badges show (`addOnStatus`), for every add-on and every Ops chip value.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { storeInstallHref } = await import("../lib/apps-store/install.ts");
const { addOnStatus, addOnKey, pricedOn, storeShelves } =
  await import("../lib/marketing/content/apps-store.ts");
const { ADDON_OF, ADDON_SLUGS, addOnChipKey } =
  await import("../lib/marketing/content/docs/land/addons-prices.ts");
const {
  APPS_STORE_IN_PRODUCTION: DOMAIN_IN_PRODUCTION,
  ADD_ON_STATUS_SLUG,
  ADD_ON_DATA_ACCESS,
  addOnOfStoreAppId,
  addOnStatusChipKey,
  addOnStoreStatus,
  installOffer,
  storeShowsInstall,
} = await import("../../../packages/academorix/domain/src/app-install.ts");
const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const { ACADEMY_PLAN_IDS } =
  await import("../../../packages/academorix/domain/src/academy-plans.ts");
const { STORE_APP_SOURCES } = await import("../lib/apps-store/catalogue-source.ts");
const { APPS_STORE_IN_PRODUCTION } = await import("../lib/apps-store/hosts.mjs");

const IDS = Object.keys(ADD_ONS);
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
      assert.doesNotMatch(href, /tenant|price|plan|perm|amount|ten_/i, id);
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

  it("for every add-on and every Ops chip, the server's status is the store's", () => {
    for (const id of IDS)
      for (const chip of [null, "live", "beta_invite", "coming"]) {
        const key = addOnStatusChipKey(id);
        const record = key && chip ? new Map([[key, chip]]) : new Map();
        assert.equal(
          addOnStoreStatus(id, chip),
          addOnStatus(id, record, { env: "development" }),
          `${id} with ${chip}`,
        );
      }
  });
});

describe("only a priced Live or Beta add-on shows an Install", () => {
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
        assert.equal(storeShowsInstall(addOn.status, installOffer(addOn.id, plan)), true);
    for (const entry of shelves.coming)
      if (entry.kind === "addOn")
        for (const plan of ACADEMY_PLAN_IDS)
          assert.equal(storeShowsInstall(entry.status, installOffer(entry.id, plan)), false);
  });

  it("an unpriced add-on (contract or price on request) shows none", () => {
    assert.equal(storeShowsInstall("live", installOffer("sms_sender_ae", "pro")), false);
    assert.equal(storeShowsInstall("live", installOffer("own_domain", "business")), false);
    assert.equal(storeShowsInstall("live", installOffer("own_domain", "pro")), true);
  });

  it("the home draws the Install through the shared rule and the id-only link", () => {
    const home = readFileSync(
      new URL("../components/land/sections/apps-store/home.tsx", import.meta.url),
      "utf8",
    );
    assert.match(home, /storeShowsInstall\(addOn\.status, installOffer\(addOn\.id, plan\)\)/);
    assert.match(home, /storeInstallHref\(addOnKey\(addOn\.id\)\)/);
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
