import { describe, expect, it } from "vitest";

import {
  NO_EXTRAS,
  ownerIds,
  tenantExtras,
  type ExtrasSources,
} from "../modules/support/actions/operator-tenant-extras";

const src = (o: Partial<ExtrasSources> = {}): ExtrasSources => ({
  monthlyMinor: new Map([["ten_a", 49_900]]),
  currency: "AED",
  activity: new Map([
    ["ten_a", "2026-11-29T10:00:00.000Z"],
    ["ten_b", null],
  ]),
  names: new Map([["usr_1", "Lina Haddad"]]),
  ...o,
});

describe("tenantExtras (ACA-2633 Ops academies columns)", () => {
  it("joins monthly, last active, owner name and the founding offer for one academy", () => {
    expect(
      tenantExtras({ id: "ten_a", ownerUserId: "usr_1", foundingOffer: "founding_2026" }, src()),
    ).toEqual({
      monthly: { amountMinor: 49_900, currency: "AED" },
      lastActiveAt: "2026-11-29T10:00:00.000Z",
      owner: { userId: "usr_1", name: "Lina Haddad" },
      foundingOffer: "founding_2026",
    });
  });

  it("reads an academy billing does not list as 0 a month, and nobody active as null", () => {
    const x = tenantExtras({ id: "ten_b", ownerUserId: null, foundingOffer: null }, src());
    expect(x.monthly).toEqual({ amountMinor: 0, currency: "AED" });
    expect(x.lastActiveAt).toBeNull();
    expect(x.owner).toBeNull();
  });

  it("leaves a column empty when its source failed, never inventing a value", () => {
    const x = tenantExtras(
      { id: "ten_a", ownerUserId: "usr_1", foundingOffer: null },
      src({ monthlyMinor: null, activity: null, names: null }),
    );
    expect(x).toEqual({ ...NO_EXTRAS });
  });

  it("names no owner identity does not know", () => {
    expect(
      tenantExtras({ id: "ten_a", ownerUserId: "usr_gone", foundingOffer: null }, src()).owner,
    ).toBeNull();
  });

  it("asks identity for each owner once", () => {
    expect(
      ownerIds([
        { id: "ten_a", ownerUserId: "usr_1", foundingOffer: null },
        { id: "ten_b", ownerUserId: "usr_1", foundingOffer: null },
        { id: "ten_c", ownerUserId: null, foundingOffer: null },
        { id: "ten_d", ownerUserId: "usr_2", foundingOffer: null },
      ]),
    ).toEqual(["usr_1", "usr_2"]);
  });
});
