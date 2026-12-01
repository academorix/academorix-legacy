import { describe, expect, it } from "vitest";

import { ACADEMY_PLAN_IDS } from "../../billing/academy-plans";
import {
  ADD_ON_BILLING_READY,
  ADD_ON_DATA_ACCESS,
  ADD_ON_PILOT_SWITCH,
  APPS_STORE_IN_PRODUCTION,
  addOnPilotSwitch,
  appsStoreOpen,
  ADD_ON_STATUS_SLUG,
  STORE_DATA_KINDS,
  addOnDataAccess,
  addOnOfStoreAppId,
  addOnStatusChipKey,
  addOnStoreStatus,
  firstInvoiceDate,
  firstPartialMonthMinor,
  installDecision,
  installOffer,
  storeAppIdOfAddOn,
  storeConnectionTarget,
  storeShowsInstall,
  type InstallOffer,
} from "../app-install";
import {
  NOT_CONFIGURED_ADD_ONS,
  PRODUCTION_ADD_ON_CONFIG,
  PROVIDER_ENVS,
  WHATSAPP_PHONE_NUMBER_ID,
  addOnEnvConfig,
  isAddOnNotConfigured,
  notConfiguredAddOns,
  providerEnvOf,
} from "../add-on-availability";
import { ADD_ONS, type AddOnId } from "../../billing/pricing-catalogue";

const IDS = Object.keys(ADD_ONS).filter((k): k is AddOnId => k in ADD_ONS);
/** Production's configuration: what these status tests read unless they name another. */
const PROD = PRODUCTION_ADD_ON_CONFIG;
const STAGING = addOnEnvConfig("staging");
const price = (amountMinor: number, billing: "plan_interval" | "year" = "plan_interval") =>
  ({
    kind: "price",
    currency: "AED",
    amountMinor,
    perUnitMinor: null,
    includedUnits: null,
    billing,
    setupMinor: null,
  }) as const;

describe("the deep link carries only the store app id", () => {
  it("every add-on goes to its address and back", () => {
    for (const id of IDS) expect(addOnOfStoreAppId(storeAppIdOfAddOn(id))).toBe(id);
    expect(storeAppIdOfAddOn("own_domain")).toBe("own-domain");
  });

  it("anything that is not exactly an add-on's id is no add-on", () => {
    for (const raw of [
      "",
      null,
      undefined,
      "own_domain",
      "Own-Domain",
      "own-domain?tenant=ten_1",
      "own-domain/price/1",
      "own--domain",
      "-own-domain",
      "stripe",
      "x".repeat(49),
      "own-domain ",
    ])
      expect(addOnOfStoreAppId(raw)).toBeNull();
  });

  it("a connection opens its console connector, or its own page, by the store id alone (r5)", () => {
    // the connectors the console names its own way
    expect(storeConnectionTarget("google-calendar")).toEqual({ kind: "connector", id: "calendar" });
    expect(storeConnectionTarget("zapier")).toEqual({ kind: "connector", id: "webhooks" });
    expect(storeConnectionTarget("webhooks-api")).toEqual({ kind: "connector", id: "webhooks" });
    for (const id of ["quickbooks", "xero", "odoo"])
      expect(storeConnectionTarget(id)).toEqual({ kind: "connector", id: "accounting" });
    // UAE PASS is linked by each member on their own security page
    expect(storeConnectionTarget("uae-pass")).toEqual({ kind: "page", path: "/me/security" });
    // every other id is the connector of the same id; the console checks it is one of its own
    for (const id of ["stripe", "unifonic", "twilio", "footbar", "resend", "zoom"])
      expect(storeConnectionTarget(id)).toEqual({ kind: "connector", id });
    // nothing on the object's prototype is a target
    for (const id of ["constructor", "toString", "__proto__"])
      expect(storeConnectionTarget(id)).toEqual({ kind: "connector", id });
  });
});

describe("the status comes from the one status source", () => {
  it("an add-on with a landing page follows its Ops chip, else the owner's Live list", () => {
    expect(addOnStatusChipKey("own_domain")).toBe("/pricing/add-ons/own-domain");
    expect(addOnStatusChipKey("branded_app")).toBe("/pricing/add-ons/store-app");
    expect(addOnStoreStatus("live_streaming", "coming", true, PROD)).toBe("coming");
    expect(addOnStoreStatus("live_streaming", "beta_invite", true, PROD)).toBe("beta");
    expect(addOnStoreStatus("live_streaming", "live", true, PROD)).toBe("live");
    expect(addOnStoreStatus("live_streaming", null, true, PROD)).toBe("live");
    expect(addOnStoreStatus("live_streaming", "something else", true, PROD)).toBe("live");
  });

  it("an add-on production is not configured for is Coming whatever the chip or switch (ACA-2971)", () => {
    expect(NOT_CONFIGURED_ADD_ONS).toEqual(["whatsapp_number"]);
    expect(ADD_ONS.whatsapp_number.launchState).toBe("live");
    for (const chip of [null, "live", "beta_invite", "coming"])
      for (const switchOn of [true, false])
        expect(addOnStoreStatus("whatsapp_number", chip, switchOn, PROD)).toBe("coming");
    expect(isAddOnNotConfigured("whatsapp_number")).toBe(true);
    expect(isAddOnNotConfigured("own_domain")).toBe(false);
    expect(isAddOnNotConfigured(null)).toBe(false);
  });

  it("each environment reads its own configuration: staging installs Own WhatsApp number, production shows Coming (ACA-2971 lt5)", () => {
    // Staging has Meta's test number, production none (the values env-config.ts selects).
    expect(WHATSAPP_PHONE_NUMBER_ID.staging).not.toBe("");
    expect(WHATSAPP_PHONE_NUMBER_ID.production).toBe("");
    expect(notConfiguredAddOns(STAGING)).toEqual([]);
    expect(notConfiguredAddOns(PROD)).toEqual(["whatsapp_number"]);
    expect(isAddOnNotConfigured("whatsapp_number", STAGING)).toBe(false);
    expect(isAddOnNotConfigured("whatsapp_number", PROD)).toBe(true);
    // Staging: Live and installable like any live add-on; production: Coming whatever the chip.
    expect(addOnStoreStatus("whatsapp_number", null, true, STAGING)).toBe("live");
    expect(addOnStoreStatus("whatsapp_number", "beta_invite", true, STAGING)).toBe("beta");
    expect(addOnStoreStatus("whatsapp_number", null, true, PROD)).toBe("coming");
    expect(addOnStoreStatus("whatsapp_number", "live", true, PROD)).toBe("coming");
    // The landing reads production's list whatever the environment: the default is production's.
    expect(NOT_CONFIGURED_ADD_ONS).toEqual(notConfiguredAddOns(PROD));
    expect(isAddOnNotConfigured("whatsapp_number")).toBe(true);
  });

  it("an app environment reads its provider environment's values: production's, else staging's", () => {
    expect(providerEnvOf("production")).toBe("production");
    expect(providerEnvOf("staging")).toBe("staging");
    expect(providerEnvOf("development")).toBe("staging");
    expect([...PROVIDER_ENVS]).toEqual(["staging", "production"]);
    for (const env of PROVIDER_ENVS)
      expect(addOnEnvConfig(env).whatsapp.phoneNumberId).toBe(WHATSAPP_PHONE_NUMBER_ID[env]);
    // A configured production would put it back: the rules read the value, not an env name.
    expect(notConfiguredAddOns({ whatsapp: { phoneNumberId: "123456789" } })).toEqual([]);
  });

  it("an add-on without a page reads the price book's launch state and ignores any chip", () => {
    expect(ADD_ON_STATUS_SLUG.wearables).toBeNull();
    expect(addOnStatusChipKey("wearables")).toBeNull();
    const state = ADD_ONS.wearables.launchState;
    const want = state === "live" ? "live" : state === "unlisted" ? null : ("coming" as const);
    expect(addOnStoreStatus("wearables", "coming", true, PROD)).toBe(want);
  });

  it("its pilot switch off makes it Coming, whatever the chip; on, the landing answer stands", () => {
    for (const chip of [null, "live", "beta_invite", "coming"]) {
      expect(addOnStoreStatus("live_streaming", chip, false, PROD), String(chip)).toBe("coming");
      expect(addOnStoreStatus("payroll", chip, false, PROD), String(chip)).toBe("coming");
    }
    expect(addOnStoreStatus("wearables", null, false, PROD)).toBe("coming");
    expect(addOnStoreStatus("live_streaming", "live", true, PROD)).toBe("live");
    // An unlisted add-on stays unlisted: a switch never lists it.
    const unlisted = IDS.filter((id) => addOnStoreStatus(id, null, true, PROD) === null);
    expect(unlisted.map((id) => addOnStoreStatus(id, null, false, PROD))).toEqual(
      unlisted.map(() => null),
    );
  });

  it("the held apps of ruling 3 each name their switch; an add-on with none has none", () => {
    expect(addOnPilotSwitch("payroll")).toBe("apps.payrollWps.live");
    expect(addOnPilotSwitch("live_streaming")).toBe("apps.liveStreaming.live");
    expect(addOnPilotSwitch("branded_app")).toBe("apps.brandedStoreApp.live");
    expect(addOnPilotSwitch("ads_connector")).toBe("apps.adsConnector.live");
    expect(addOnPilotSwitch("wearables")).toBe("wearables");
    expect(addOnPilotSwitch("own_domain")).toBeNull();
    for (const id of Object.keys(ADD_ON_PILOT_SWITCH))
      expect(
        IDS.some((known) => known === id),
        id,
      ).toBe(true);
  });
});

describe("the offer comes from the price book only", () => {
  it("Own domain is AED 29.00 a month on Pro and included on Business", () => {
    expect(installOffer("own_domain", "pro")).toEqual({
      kind: "price",
      currency: "AED",
      amountMinor: ADD_ONS.own_domain.perPlan.pro.kind === "price" ? 2_900 : -1,
      perUnitMinor: null,
      includedUnits: null,
      billing: "plan_interval",
      setupMinor: null,
    });
    expect(installOffer("own_domain", "business")).toEqual({ kind: "included" });
  });

  it("a contract price is unpriced and a plan below the minimum is not sold", () => {
    expect(installOffer("sms_sender_ae", "pro")).toEqual({ kind: "unpriced" });
    expect(installOffer("white_label", "starter")).toEqual({
      kind: "not_sold",
      minimumPlan: "pro",
    });
  });

  it("every price offer is whole minor units with something to charge", () => {
    const broken = IDS.flatMap((id) =>
      ACADEMY_PLAN_IDS.flatMap((plan) => {
        const o = installOffer(id, plan);
        if (o.kind !== "price") return [];
        const whole =
          Number.isSafeInteger(o.amountMinor) &&
          o.amountMinor >= 0 &&
          (o.perUnitMinor === null || Number.isSafeInteger(o.perUnitMinor));
        const charges = o.amountMinor > 0 || (o.perUnitMinor ?? 0) > 0;
        return whole && charges ? [] : [`${id} on ${plan}`];
      }),
    );
    expect(broken).toEqual([]);
  });

  it("an add-on billed only by use carries its unit price and no first partial month", () => {
    const o = installOffer("wearables", "pro");
    expect(o.kind).toBe("price");
    if (o.kind !== "price") return;
    expect(o.amountMinor).toBe(0);
    expect(o.perUnitMinor).toBeGreaterThan(0);
    expect(firstPartialMonthMinor(o, new Date("2026-11-29T08:00:00Z"))).toBeNull();
  });

  it("payroll carries its flat price, the employees it includes and the price of each one more", () => {
    const o = installOffer("payroll", "pro");
    expect(o).toMatchObject({
      kind: "price",
      amountMinor: 5_900,
      includedUnits: 5,
      perUnitMinor: 900,
    });
  });
});

describe("the first partial month", () => {
  it("is the days left, today included, over the month's days, rounded half up", () => {
    // 1 Nov: the whole month.
    expect(firstPartialMonthMinor(price(2_900), new Date("2026-11-01T08:00:00Z"))).toBe(2_900);
    // 29 Nov: 2 of 30 days → 193.33 → 193.
    expect(firstPartialMonthMinor(price(2_900), new Date("2026-11-29T08:00:00Z"))).toBe(193);
    // 30 Nov: 1 of 30 days → 96.67 → 97.
    expect(firstPartialMonthMinor(price(2_900), new Date("2026-11-30T23:00:00Z"))).toBe(97);
    // 16 Feb 2027: 13 of 28 days → 1346.43 → 1346.
    expect(firstPartialMonthMinor(price(2_900), new Date("2027-02-16T00:00:00Z"))).toBe(1_346);
  });

  it("a yearly price and anything that is not a price have none", () => {
    const now = new Date("2026-11-29T08:00:00Z");
    expect(firstPartialMonthMinor(price(74_900, "year"), now)).toBeNull();
    const none: InstallOffer[] = [{ kind: "included" }, { kind: "unpriced" }];
    for (const o of none) expect(firstPartialMonthMinor(o, now)).toBeNull();
  });

  it("lands on the invoice of the 1st of the next month", () => {
    expect(firstInvoiceDate(new Date("2026-11-29T08:00:00Z"))).toBe("2026-12-01");
    expect(firstInvoiceDate(new Date("2026-12-31T23:59:00Z"))).toBe("2027-01-01");
  });
});

describe("the decision", () => {
  const base = {
    status: "live" as const,
    offer: price(2_900),
    running: false,
    canManage: true,
    isStaff: true,
    billingReady: true,
  };

  it("an owner installs, staff who may not manage billing request, anyone else is refused", () => {
    expect(installDecision(base)).toEqual({ kind: "install" });
    expect(installDecision({ ...base, canManage: false })).toEqual({ kind: "request" });
    expect(installDecision({ ...base, canManage: false, isStaff: false })).toEqual({
      kind: "refused",
      why: "not_staff",
    });
  });

  it("a Coming, unlisted, running, included, unsold or unpriced app is refused, even for an owner", () => {
    expect(installDecision({ ...base, status: "coming" })).toEqual({
      kind: "refused",
      why: "coming",
    });
    expect(installDecision({ ...base, status: null })).toEqual({
      kind: "refused",
      why: "unlisted",
    });
    expect(installDecision({ ...base, running: true })).toEqual({
      kind: "refused",
      why: "running",
    });
    expect(installDecision({ ...base, offer: { kind: "included" } })).toEqual({
      kind: "refused",
      why: "included",
    });
    expect(installDecision({ ...base, offer: { kind: "unpriced" } })).toEqual({
      kind: "refused",
      why: "unpriced",
    });
    expect(
      installDecision({ ...base, offer: { kind: "not_sold", minimumPlan: "business" } }),
    ).toEqual({ kind: "refused", why: "not_sold" });
  });

  it("while add-on billing is not ready nobody adds or asks for a paid app (ACA-2606 D1)", () => {
    const held = { ...base, billingReady: false };
    expect(installDecision(held)).toEqual({ kind: "refused", why: "billing_pending" });
    expect(installDecision({ ...held, canManage: false })).toEqual({
      kind: "refused",
      why: "billing_pending",
    });
    // The other refusals still say what they always said.
    expect(installDecision({ ...held, canManage: false, isStaff: false })).toEqual({
      kind: "refused",
      why: "not_staff",
    });
    expect(installDecision({ ...held, status: "coming" })).toEqual({
      kind: "refused",
      why: "coming",
    });
    expect(installDecision({ ...held, offer: { kind: "included" } })).toEqual({
      kind: "refused",
      why: "included",
    });
    // Nothing charges a console install yet, so the switch stays off until the charge lands.
    expect(ADD_ON_BILLING_READY).toBe(false);
  });

  it("the store shows Install only on a Live or Beta app with a price, once billing is ready", () => {
    expect(storeShowsInstall("live", price(2_900), true)).toBe(true);
    expect(storeShowsInstall("beta", price(2_900), true)).toBe(true);
    expect(storeShowsInstall("coming", price(2_900), true)).toBe(false);
    expect(storeShowsInstall(null, price(2_900), true)).toBe(false);
    expect(storeShowsInstall("live", { kind: "unpriced" }, true)).toBe(false);
    expect(storeShowsInstall("live", { kind: "included" }, true)).toBe(false);
  });

  it("while paid apps can't be charged the store shows no Install, as the drawer refuses (r3)", () => {
    const statuses: Parameters<typeof storeShowsInstall>[0][] = ["live", "beta", "coming", null];
    for (const status of statuses) {
      expect(storeShowsInstall(status, price(2_900), false)).toBe(false);
      expect(storeShowsInstall(status, price(2_900, "year"), false)).toBe(false);
    }
    // The default reads the one switch the console's drawer reads: off today, so no Install.
    expect(storeShowsInstall("live", price(2_900))).toBe(ADD_ON_BILLING_READY);
    expect(storeShowsInstall("live", price(2_900))).toBe(false);
    // Whenever the store would offer an Install, the drawer would not refuse it as billing_pending.
    for (const billingReady of [true, false]) {
      const shown = storeShowsInstall("live", price(2_900), billingReady);
      const decision = installDecision({
        status: "live",
        offer: price(2_900),
        running: false,
        canManage: true,
        isStaff: true,
        billingReady,
      });
      expect(shown).toBe(decision.kind === "install");
    }
  });
});

describe("what it reads and changes", () => {
  it("every disclosure names known kinds and never shares card numbers or passwords twice", () => {
    const known = new Set<string>(STORE_DATA_KINDS);
    for (const [id, access] of Object.entries(ADD_ON_DATA_ACCESS)) {
      for (const k of [...access.reads, ...access.changes, ...access.never])
        expect(known.has(k), `${id}: ${k}`).toBe(true);
      expect(access.reads.length + access.changes.length, id).toBeGreaterThan(0);
    }
    expect(new Set(STORE_DATA_KINDS).size).toBe(STORE_DATA_KINDS.length);
  });

  it("an add-on the store does not list has no disclosure", () => {
    expect(addOnDataAccess("basic_look")).toBeNull();
    expect(addOnDataAccess("own_domain")?.changes).toEqual(["academy_address"]);
  });
});

describe("the production switch", () => {
  it("is off: production is closed, every other environment is open", () => {
    expect(APPS_STORE_IN_PRODUCTION).toBe(false);
    expect(appsStoreOpen(true)).toBe(false);
    expect(appsStoreOpen(false)).toBe(true);
  });

  it("opening it opens production too", () => {
    expect(appsStoreOpen(true, true)).toBe(true);
    expect(appsStoreOpen(false, true)).toBe(true);
  });
});
