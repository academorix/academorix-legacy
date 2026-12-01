import { ADD_ONS, ADD_ON_IDS, isAddOnComing, type AvailabilityBook } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { trialRefusal } from "../../add_on/functions/add-on-trial-rule.function";
import { quotedAdding, startRefusal, startRefusalMessage } from "../actions/add-on-sale-rule";

/*
 * The start rule for an add-on that is off sale (CTO 28 Nov), pure: no new stretch of a Coming
 * add-on for an academy that does not hold it; one that holds it keeps it.
 */

const liveAds: AvailabilityBook = {
  ...ADD_ONS,
  ads_connector: { ...ADD_ONS.ads_connector, launchState: "live" },
};

describe("starting a Coming add-on", () => {
  it("the Ads connector is refused to an academy that does not hold it", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: false })).toBe(
      "tenancy_add_on_not_launched",
    );
    expect(startRefusalMessage("ads_connector")).toContain("Ads connector is not on sale yet");
  });

  it("an academy that already holds it keeps it: a replay or a renewal is not refused", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: true })).toBeNull();
  });

  it("every add-on on sale starts as before", () => {
    const onSale = ADD_ON_IDS.filter((id) => !isAddOnComing(id));
    expect(onSale.length).toBeGreaterThan(0);
    for (const id of onSale) expect(startRefusal({ addOn: id, holding: false })).toBeNull();
  });

  it("follows the catalogue: the day the Ads connector is on sale it starts", () => {
    expect(startRefusal({ addOn: "ads_connector", holding: false, addOns: liveAds })).toBeNull();
  });

  it("every Coming add-on is refused, whichever it is", () => {
    for (const id of ADD_ON_IDS.filter((x) => isAddOnComing(x)))
      expect(startRefusal({ addOn: id, holding: false })).toBe("tenancy_add_on_not_launched");
  });

  it("no trial of it either, on any plan, before or after one was used", () => {
    for (const plan of ["starter", "pro", "business", "enterprise", null])
      for (const everTried of [false, true])
        expect(trialRefusal({ app: "ads_connector", plan, running: false, everTried })).toBe(
          "not_launched",
        );
  });
});

describe("checkout's stacking line never quotes a Coming add-on", () => {
  it("drops the Ads connector from what is about to be bought, and keeps every add-on on sale", () => {
    expect(quotedAdding(["ads_connector"])).toEqual([]);
    expect(quotedAdding(["white_label", "ads_connector", "own_domain"])).toEqual([
      "white_label",
      "own_domain",
    ]);
    const onSale = ADD_ON_IDS.filter((id) => !isAddOnComing(id));
    expect(quotedAdding(onSale)).toEqual([...onSale]);
  });

  it("follows the catalogue: the day the Ads connector is on sale it is quoted", () => {
    expect(quotedAdding(["ads_connector"], liveAds)).toEqual(["ads_connector"]);
  });

  it("an id the catalogue does not know is left for the endpoint to refuse", () => {
    expect(quotedAdding(["no_such_add_on"])).toEqual(["no_such_add_on"]);
  });
});
