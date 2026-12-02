import { describe, expect, it } from "vitest";

import { percentToBps, regionEditForm, type RegionFormWords } from "../region.schema";

const words: RegionFormWords = {
  name: "Region name",
  country: "Country",
  currency: "Currency",
  taxRate: "Tax rate",
  taxHint: "Applied to new invoices",
  timezone: "Time zone",
  nameRequired: "Enter a name",
  nameTooLong: "80 characters at most",
  countryRequired: "Pick a country",
  currencyRequired: "Pick a currency",
  taxInvalid: "Enter a rate between 0 and 100",
  timezoneRequired: "Pick a time zone",
};
const ctx = {
  countries: [{ id: "AE", label: "United Arab Emirates" }],
  currencies: [{ id: "AED", label: "AED" }],
  timezones: [{ id: "Asia/Dubai", label: "Dubai" }],
};
const form = regionEditForm(words);
const ok = { name: "Dubai", country: "AE", currency: "AED", taxPercent: 5, timezone: "Asia/Dubai" };

describe("region edit form (ACA-166)", () => {
  it("keeps the five fields, in the screen's order, with the console's words", () => {
    expect(form.fieldsFor(ctx).map((f) => [f.name, f.label])).toEqual([
      ["name", "Region name"],
      ["country", "Country"],
      ["currency", "Currency"],
      ["taxPercent", "Tax rate"],
      ["timezone", "Time zone"],
    ]);
  });

  it("accepts a valid region and trims the name", () => {
    const r = form.parse({ ...ok, name: "  Dubai  " }, ctx);
    expect(r).toEqual({ ok: true, data: { ...ok, name: "Dubai" } });
  });

  it("says the screen's messages for each rule", () => {
    expect(
      form.validate({ name: " ", country: "", currency: "", taxPercent: 101, timezone: "" }, ctx),
    ).toEqual({
      name: "Enter a name",
      country: "Pick a country",
      currency: "Pick a currency",
      taxPercent: "Enter a rate between 0 and 100",
      timezone: "Pick a time zone",
    });
    expect(form.validate({ ...ok, name: "x".repeat(81) }, ctx)).toEqual({
      name: "80 characters at most",
    });
    expect(form.validate({ ...ok, taxPercent: null as never }, ctx)).toEqual({
      taxPercent: "Enter a rate between 0 and 100",
    });
    expect(form.validate({ ...ok, taxPercent: -1 }, ctx)).toEqual({
      taxPercent: "Enter a rate between 0 and 100",
    });
  });

  it("turns the percent into whole basis points", () => {
    expect(percentToBps(7.5)).toBe(750);
    expect(percentToBps(0.07)).toBe(7);
    expect(percentToBps(100)).toBe(10000);
  });
});
