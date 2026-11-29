import { FOUNDING_OFFER_SETTING_KEYS, foundingOfferFromSettings } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, idem } from "../../../../../../lib/testing";
import {
  asOperator,
  OPERATOR_REASON,
  rosterOperator,
} from "../../../../../settings/src/__tests__/test-fixtures";
import { forgetFoundingTerms } from "../services/founding-terms";

/*
 * ACA-2135: the Founding Academies offer's terms are Ops-global settings, not constants. Their
 * defaults are the owner's decision (10 places, 12 months free, nothing charged, Pro, 30 days'
 * notice); an operator changing one changes the terms tenancy enforces, without a deploy. Only the
 * notice period is changed here (and reset at once), so concurrent founding tests are unaffected.
 * Needs the Encore runtime (`encore test`).
 */

const K = FOUNDING_OFFER_SETTING_KEYS;
let op: ReturnType<typeof authAs>;

beforeAll(async () => {
  op = asOperator(authAs({ tenantID: null, name: "Fay Founding" }));
  await rosterOperator(op);
});

afterAll(async () => {
  await settings
    .resetValueWithReason(
      { idempotencyKey: idem(), scope: "platform", key: K.noticeDays, reason: OPERATOR_REASON },
      { authData: op },
    )
    .catch(() => undefined);
  forgetFoundingTerms();
});

describe("founding offer settings", () => {
  it("are declared platform-wide with the owner's defaults", async () => {
    const { values } = await settings.platformValues({ keys: Object.values(K) });
    expect(values).toEqual({
      [K.places]: 10,
      [K.freeMonths]: 12,
      [K.monthlyPriceMinor]: 0,
      [K.plan]: "pro",
      [K.noticeDays]: 30,
    });
    // A stored non-zero price (written before the bound) reads as 0: never a paid offer.
    expect(
      foundingOfferFromSettings({ ...values, [K.monthlyPriceMinor]: 24_900 }).monthlyPriceMinor,
    ).toBe(0);
    expect(foundingOfferFromSettings(values)).toEqual({
      plan: "pro",
      monthlyPriceMinor: 0,
      lockMonths: 12,
      maxGrants: 10,
      noticeDays: 30,
    });
  });

  it("refuse values outside their bounds (a non-zero offer price included)", async () => {
    for (const [key, value] of [
      [K.places, 0],
      [K.freeMonths, 25],
      [K.monthlyPriceMinor, -1],
      // ACA-2135 (23 Nov): the offer price is bounded to 0..0 until a paid offer is built.
      [K.monthlyPriceMinor, 1],
      [K.monthlyPriceMinor, 24_900],
      [K.noticeDays, 3],
      [K.plan, "free_forever"],
    ] as const)
      await expect(
        settings.putValue(
          { idempotencyKey: idem(), scope: "platform", key, value, reason: OPERATOR_REASON },
          { authData: op },
        ),
        key,
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("changing a setting changes the terms tenancy enforces", async () => {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: K.noticeDays,
        value: 45,
        reason: OPERATOR_REASON,
      },
      { authData: op },
    );
    forgetFoundingTerms();
    const r = await tenancy.foundingPlaces({ key: "founding_2026" });
    expect(r.terms).toMatchObject({ noticeDays: 45, freeMonths: 12, monthlyPriceMinor: 0 });
    await settings.resetValueWithReason(
      { idempotencyKey: idem(), scope: "platform", key: K.noticeDays, reason: OPERATOR_REASON },
      { authData: op },
    );
    forgetFoundingTerms();
    expect((await tenancy.foundingPlaces({ key: "founding_2026" })).terms).toMatchObject({
      noticeDays: 30,
    });
  });
});
