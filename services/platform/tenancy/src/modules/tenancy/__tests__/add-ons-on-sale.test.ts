import { addOnEnvConfig } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { addOnTerms } from "../actions/add-on-purchase-rule";
import { quotedAdding, selfServeStartRefusal, startRefusal } from "../actions/add-on-sale-rule";

/*
 * ACA-3030 (owner decision 2 Dec 2026, FIG-88): Shop, Showcase and Workforce (`operations`) are on
 * sale. Through the existing start path, pure: the start rule every entry point asks lets an academy
 * that does not hold one start it, the academy's own purchase on the Billing page is not refused
 * (none is listed in the Apps store, so no store status applies), and the purchase is priced at the
 * owner-approved amount on the academy's plan and interval (integer minor units; a year is 10
 * months, D20). Workforce is sold from Pro. Stripe prices are found or made by lookup key on first
 * use (billing-provider `addOnPrice`), so no Stripe price id is configured by hand.
 */

const PROD = addOnEnvConfig("production");
const STAGING = addOnEnvConfig("staging");
const ON_SALE = ["shop", "showcase", "operations"] as const;

describe("ACA-3030: Shop, Showcase and Workforce start and sell at the approved price", () => {
  it("none is refused a start, in production or staging", () => {
    for (const id of ON_SALE)
      for (const config of [PROD, STAGING]) {
        expect(startRefusal({ addOn: id, holding: false, config }), id).toBeNull();
        expect(
          selfServeStartRefusal({ addOn: id, holding: false, config, storeStatus: null }),
          id,
        ).toBeNull();
      }
  });

  it("Shop: AED 99 / SAR 99 / USD 28 a month on every plan; a year is 10 months", () => {
    for (const plan of ["starter", "pro", "business", "enterprise"] as const) {
      expect(addOnTerms("shop", plan, "month", "AED")).toEqual({
        sold: true,
        amountMinor: 9_900,
        currency: "AED",
        interval: "month",
      });
      expect(addOnTerms("shop", plan, "month", "sar")).toMatchObject({ amountMinor: 9_900 });
      expect(addOnTerms("shop", plan, "month", "USD")).toMatchObject({ amountMinor: 2_800 });
      expect(addOnTerms("shop", plan, "year", "AED")).toMatchObject({
        sold: true,
        amountMinor: 99_000,
        interval: "year",
      });
    }
  });

  it("Showcase: AED 79 / SAR 79 / USD 23 a month on every plan", () => {
    for (const plan of ["starter", "pro", "business", "enterprise"] as const) {
      expect(addOnTerms("showcase", plan, "month", "AED")).toMatchObject({
        sold: true,
        amountMinor: 7_900,
      });
      expect(addOnTerms("showcase", plan, "month", "SAR")).toMatchObject({ amountMinor: 7_900 });
      expect(addOnTerms("showcase", plan, "month", "USD")).toMatchObject({ amountMinor: 2_300 });
    }
  });

  it("Workforce: AED 149 / SAR 149 / USD 42 a month from Pro; not sold on Starter", () => {
    expect(addOnTerms("operations", "starter", "month", "AED")).toEqual({
      sold: false,
      why: "not_sold",
    });
    for (const plan of ["pro", "business", "enterprise"] as const) {
      expect(addOnTerms("operations", plan, "month", "AED")).toMatchObject({
        sold: true,
        amountMinor: 14_900,
      });
      expect(addOnTerms("operations", plan, "month", "SAR")).toMatchObject({
        amountMinor: 14_900,
      });
      expect(addOnTerms("operations", plan, "month", "USD")).toMatchObject({ amountMinor: 4_200 });
    }
  });

  it("checkout's stacking quote no longer drops them as Coming", () => {
    for (const id of ON_SALE) expect(quotedAdding([id], PROD)).toEqual([id]);
  });
});
