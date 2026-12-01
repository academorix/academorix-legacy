import {
  ADD_ONS,
  ADD_ON_IDS,
  addOnEnvConfig,
  isAddOnComing,
  type AvailabilityBook,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { trialRefusal } from "./add-on-trial-rule";
import { quotedAdding, startRefusal, startRefusalMessage } from "./add-on-sale-rule";

/*
 * The start rule for an add-on that is off sale (CTO 28 Nov), pure: no new stretch of a Coming
 * add-on for an academy that does not hold it; one that holds it keeps it.
 */

/** The configuration each environment's server passes (`envConfig()` selects the same values). */
const PROD = addOnEnvConfig("production");
const STAGING = addOnEnvConfig("staging");

const liveAds: AvailabilityBook = {
  ...ADD_ONS,
  ads_connector: { ...ADD_ONS.ads_connector, launchState: "live" },
};

describe("starting a Coming add-on", () => {
  it("the Ads connector is refused to an academy that does not hold it", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: false, config: PROD })).toBe(
      "tenancy_add_on_not_launched",
    );
    expect(startRefusalMessage("ads_connector", "tenancy_add_on_not_launched")).toContain(
      "Ads connector is not on sale yet",
    );
  });

  it("an academy that already holds it keeps it: a replay or a renewal is not refused", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: true, config: PROD })).toBeNull();
  });

  it("every add-on on sale starts as before where it is configured (staging runs them all)", () => {
    const onSale = ADD_ON_IDS.filter((id) => !isAddOnComing(id));
    expect(onSale.length).toBeGreaterThan(0);
    for (const id of onSale)
      expect(startRefusal({ addOn: id, holding: false, config: STAGING })).toBeNull();
  });

  it("follows the catalogue: the day the Ads connector is on sale it starts", () => {
    expect(
      startRefusal({ addOn: "ads_connector", holding: false, config: PROD, addOns: liveAds }),
    ).toBeNull();
  });

  it("every Coming add-on is refused, whichever it is", () => {
    for (const id of ADD_ON_IDS.filter((x) => isAddOnComing(x)))
      expect(startRefusal({ addOn: id, holding: false, config: PROD })).toBe(
        "tenancy_add_on_not_launched",
      );
  });

  it("no trial of it either, on any plan, before or after one was used", () => {
    for (const plan of ["starter", "pro", "business", "enterprise", null])
      for (const everTried of [false, true])
        expect(
          trialRefusal({ app: "ads_connector", plan, running: false, everTried, config: STAGING }),
        ).toBe("not_launched");
  });
});

describe("checkout's stacking line never quotes a Coming add-on", () => {
  it("drops the Ads connector from what is about to be bought, and keeps every add-on on sale", () => {
    expect(quotedAdding(["ads_connector"], PROD)).toEqual([]);
    expect(quotedAdding(["white_label", "ads_connector", "own_domain"], PROD)).toEqual([
      "white_label",
      "own_domain",
    ]);
    const onSale = ADD_ON_IDS.filter((id) => !isAddOnComing(id));
    expect(quotedAdding(onSale, STAGING)).toEqual([...onSale]);
  });

  it("follows the catalogue: the day the Ads connector is on sale it is quoted", () => {
    expect(quotedAdding(["ads_connector"], PROD, liveAds)).toEqual(["ads_connector"]);
  });

  it("an id the catalogue does not know is left for the endpoint to refuse", () => {
    expect(quotedAdding(["no_such_add_on"], PROD)).toEqual(["no_such_add_on"]);
  });
});

/*
 * Never sell what this environment can't deliver (ACA-2971, CTO 1 Dec 2026): each entry point's
 * pure part asks the one start rule with its environment's configuration.
 */
describe("an add-on this environment is not configured to run (Own WhatsApp number)", () => {
  const NOT_AVAILABLE = "tenancy_add_on_not_available";

  it("startAddOn, the purchase before its charge, the install: prod config refuses it", () => {
    expect(startRefusal({ addOn: "whatsapp_number", holding: false, config: PROD })).toBe(
      NOT_AVAILABLE,
    );
    expect(startRefusalMessage("whatsapp_number", NOT_AVAILABLE)).toBe(
      "This add-on isn't available yet.",
    );
  });

  it("staging config (Meta's test number) allows it", () => {
    expect(startRefusal({ addOn: "whatsapp_number", holding: false, config: STAGING })).toBeNull();
  });

  it("an academy that already holds it keeps it (replay, renewal, a stopping purchase resumed)", () => {
    expect(startRefusal({ addOn: "whatsapp_number", holding: true, config: PROD })).toBeNull();
  });

  it("a Live add-on is allowed in every environment", () => {
    for (const config of [PROD, STAGING])
      expect(startRefusal({ addOn: "own_domain", holding: false, config })).toBeNull();
  });

  it("the Coming code wins over the configuration: the Ads connector stays not launched", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: false, config: STAGING })).toBe(
      "tenancy_add_on_not_launched",
    );
  });

  it("the trial: prod config refuses it as not available, staging lets the trial rules decide", () => {
    const base = {
      app: "whatsapp_number" as const,
      plan: "starter",
      running: false,
      everTried: false,
    };
    expect(trialRefusal({ ...base, config: PROD })).toBe("not_available");
    expect(trialRefusal({ ...base, config: STAGING })).toBeNull();
    expect(trialRefusal({ ...base, app: "own_domain", config: PROD })).toBeNull();
  });

  it("checkout's stacking line: not quoted in prod, quoted in staging", () => {
    expect(quotedAdding(["own_domain", "whatsapp_number"], PROD)).toEqual(["own_domain"]);
    expect(quotedAdding(["own_domain", "whatsapp_number"], STAGING)).toEqual([
      "own_domain",
      "whatsapp_number",
    ]);
  });

  it("case and alias tricks never reach the rule as another add-on", () => {
    // Every entry point checks the id against the catalogue exactly first (an unknown id is
    // `not_found`); the rule itself never matches an id loosely.
    for (const trick of ["WhatsApp_Number", "whatsapp-number", " whatsapp_number", "whatsapp"])
      expect(ADD_ON_IDS.some((id) => id === trick)).toBe(false);
    expect(quotedAdding(["WHATSAPP_NUMBER"], PROD)).toEqual(["WHATSAPP_NUMBER"]);
  });
});
