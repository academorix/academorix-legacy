import { describe, expect, it } from "vitest";

import {
  ADD_ON_DELIVERY,
  ADD_ON_NOT_AVAILABLE_MESSAGE,
  PROVIDER_ENVS,
  addOnAvailability,
  addOnEnvConfig,
  addOnStartBlock,
  addOnWorks,
  addOnsSoldButNotWorking,
  isAddOnComing,
  isAddOnSold,
  type AvailabilityBook,
} from "../add-on-availability";
import { INTEGRATIONS } from "../../integrations";
import { ADD_ONS, ADD_ON_IDS, type AddOnId } from "../../billing/pricing-catalogue";

/** The code book with one add-on's launch state changed (the catalogue itself is never touched). */
const withState = (id: AddOnId, launchState: (typeof ADD_ONS)[AddOnId]["launchState"]) => {
  const book: AvailabilityBook = { ...ADD_ONS, [id]: { ...ADD_ONS[id], launchState } };
  return book;
};

describe("the Ads connector is off sale until it connects something (CTO 28 Nov)", () => {
  it("is Coming in the one catalogue source", () => {
    expect(ADD_ONS.ads_connector.launchState).toBe("soon");
    expect(addOnAvailability("ads_connector")).toBe("coming");
    expect(isAddOnComing("ads_connector")).toBe(true);
    expect(isAddOnSold("ads_connector")).toBe(false);
  });

  it("does not work today: none of its connectors is a registered integration", () => {
    expect(addOnWorks("ads_connector")).toBe(false);
  });

  it("is delivered by outside connectors, so the guard reads its integrations (pinned: no other delivery)", () => {
    // Pinned so the guard cannot be lifted by declaring the Ads connector delivered by Academorix
    // or by people: it works only through a registered ad-platform connector.
    expect(ADD_ON_DELIVERY.ads_connector).toEqual({
      by: "connector",
      integrations: ["meta_ads", "google_ads", "snapchat_ads", "tiktok_ads"],
    });
  });
});

describe("guard: every add-on on sale works, or is marked Coming", () => {
  it("no add-on on sale delivers nothing", () => {
    expect(addOnsSoldButNotWorking()).toEqual([]);
  });

  it("fails the day the Ads connector is put back on sale without a connector", () => {
    expect(addOnsSoldButNotWorking(withState("ads_connector", "live"))).toEqual(["ads_connector"]);
  });

  it("a connector that is only listed (`soon`) or runs in test mode does not count", () => {
    const listed = [...INTEGRATIONS, { id: "meta_ads", soon: true }];
    expect(addOnsSoldButNotWorking(withState("ads_connector", "live"), listed)).toEqual([
      "ads_connector",
    ]);
  });

  it("one registered, connectable connector is enough to put it back on sale", () => {
    const real = [...INTEGRATIONS, { id: "meta_ads" }];
    expect(addOnWorks("ads_connector", real)).toBe(true);
    expect(addOnsSoldButNotWorking(withState("ads_connector", "live"), real)).toEqual([]);
  });

  it("a connector add-on whose integration is taken back to `soon` is caught too", () => {
    const footbarSoon = INTEGRATIONS.map((i) => (i.id === "footbar" ? { ...i, soon: true } : i));
    expect(ADD_ON_DELIVERY.wearables).toEqual({ by: "connector", integrations: ["footbar"] });
    expect(addOnsSoldButNotWorking(ADD_ONS, footbarSoon)).toContain("wearables");
  });

  it("every catalogue add-on says how it is delivered, and nothing else is listed", () => {
    expect(Object.keys(ADD_ON_DELIVERY).sort()).toEqual([...ADD_ON_IDS].sort());
  });

  it("availability follows the launch state, one word per state", () => {
    expect(addOnAvailability("own_domain", withState("own_domain", "live"))).toBe("available");
    expect(addOnAvailability("own_domain", withState("own_domain", "soon"))).toBe("coming");
    expect(addOnAvailability("own_domain", withState("own_domain", "after_launch"))).toBe("coming");
    expect(addOnAvailability("own_domain", withState("own_domain", "unlisted"))).toBe("unlisted");
  });

  it("an add-on offered on no plan is not sold, even while live", () => {
    const book: AvailabilityBook = {
      ...ADD_ONS,
      own_domain: {
        launchState: "live",
        perPlan: {
          starter: { kind: "not_sold" },
          pro: { kind: "not_sold" },
          business: { kind: "not_sold" },
          enterprise: { kind: "not_sold" },
        },
      },
    };
    expect(isAddOnSold("own_domain", book)).toBe(false);
  });
});

/*
 * Starting an add-on (ACA-2971, CTO 1 Dec 2026): the one rule every entry point asks before any
 * charge or entitlement reads the price book AND the environment's own configuration.
 */
describe("starting an add-on: never sell what this environment can't deliver", () => {
  const PROD = addOnEnvConfig("production");
  const STAGING = addOnEnvConfig("staging");
  /** `encore run` / `encore test`: env-config's sandbox has no provider values at all. */
  const SANDBOX = { whatsapp: { phoneNumberId: "" } };

  it("production config: Own WhatsApp number is refused to an academy that does not hold it", () => {
    expect(addOnStartBlock({ addOn: "whatsapp_number", holding: false, config: PROD })).toBe(
      "not_configured",
    );
    expect(addOnStartBlock({ addOn: "whatsapp_number", holding: false, config: SANDBOX })).toBe(
      "not_configured",
    );
    expect(ADD_ON_NOT_AVAILABLE_MESSAGE).toBe("This add-on isn't available yet.");
  });

  it("staging config (Meta's test number): Own WhatsApp number is allowed", () => {
    expect(
      addOnStartBlock({ addOn: "whatsapp_number", holding: false, config: STAGING }),
    ).toBeNull();
  });

  it("a Coming add-on is refused in every environment, staging included", () => {
    for (const env of PROVIDER_ENVS)
      expect(
        addOnStartBlock({ addOn: "ads_connector", holding: false, config: addOnEnvConfig(env) }),
      ).toBe("coming");
  });

  it("a Live add-on that needs no configuration is allowed everywhere", () => {
    const live = ADD_ON_IDS.filter(
      (id) =>
        !isAddOnComing(id) && addOnStartBlock({ addOn: id, holding: false, config: PROD }) === null,
    );
    expect(live).toContain("own_domain");
    expect(live).not.toContain("whatsapp_number");
    for (const id of live)
      for (const config of [PROD, STAGING, SANDBOX])
        expect(addOnStartBlock({ addOn: id, holding: false, config })).toBeNull();
  });

  it("an academy that already holds it keeps it: a replay or a renewal is not refused", () => {
    expect(addOnStartBlock({ addOn: "whatsapp_number", holding: true, config: PROD })).toBeNull();
    expect(addOnStartBlock({ addOn: "ads_connector", holding: true, config: PROD })).toBeNull();
  });

  it("follows the configuration: the day production's number is set, it starts there", () => {
    const set = { whatsapp: { phoneNumberId: "123456789" } };
    expect(addOnStartBlock({ addOn: "whatsapp_number", holding: false, config: set })).toBeNull();
  });

  it("follows the price book: a Live add-on taken back to Coming is refused", () => {
    expect(
      addOnStartBlock({
        addOn: "own_domain",
        holding: false,
        config: STAGING,
        addOns: withState("own_domain", "soon"),
      }),
    ).toBe("coming");
  });
});
