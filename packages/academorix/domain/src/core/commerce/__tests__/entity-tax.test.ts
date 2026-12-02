import { describe, expect, it } from "vitest";

import { computeTax, entityTaxRegime } from "../../../index";

describe("an entity that is not VAT-registered charges no VAT (money audit D-B1)", () => {
  it("no tax number: rate 0, regime 'No VAT', no e-invoicing — 500.00 stays 500.00", () => {
    const { regime, vatStatus } = entityTaxRegime("AE", null);
    expect(vatStatus).toBe("not_registered");
    expect(regime).toMatchObject({ rateBps: 0, name: "No VAT", eInvoicing: null });
    expect(
      computeTax([{ quantity: 1, unitMinor: 50_000, discountMinor: 0 }], regime.rateBps).total,
    ).toBe(50_000);
    expect(entityTaxRegime("SA", "  ").regime.rateBps).toBe(0);
  });

  it("with a valid TRN it charges the country's rate — 500.00 becomes 525.00", () => {
    const { regime, vatStatus } = entityTaxRegime("AE", "100123456700003");
    expect(vatStatus).toBe("registered");
    expect(regime.rateBps).toBe(500);
    expect(
      computeTax([{ quantity: 1, unitMinor: 50_000, discountMinor: 0 }], regime.rateBps).total,
    ).toBe(52_500);
    expect(entityTaxRegime("AE", "100 1234-5670 0003").vatStatus).toBe("registered");
    expect(entityTaxRegime("SA", "310122393500003").regime.eInvoicing).toBe("zatca");
  });

  it("a number that does not fit the country is invalid (issuing is refused), never a silent 0%", () => {
    const r = entityTaxRegime("AE", "12345");
    expect(r.vatStatus).toBe("invalid");
    expect(r.regime.rateBps).toBe(500);
  });
});
