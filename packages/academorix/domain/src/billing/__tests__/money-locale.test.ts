import { afterEach, describe, expect, it } from "vitest";

import { bindMoneyLocale, formatMoney, money } from "../billing";

// Intl puts a no-break space between the code and the amount; compare with a plain one.
const plain = (s: string) => s.replace(/\u00a0/g, " ");

describe("formatMoney follows the bound language (ACA-2127)", () => {
  afterEach(() => bindMoneyLocale("en"));

  it("writes AED as the code in English and with the Arabic symbol in Arabic", () => {
    expect(plain(formatMoney(money(10000, "AED")))).toBe("AED 100.00");
    bindMoneyLocale("ar-u-nu-latn");
    expect(formatMoney(money(10000, "AED"))).toContain("د.إ.");
    expect(formatMoney(money(10000, "AED"))).not.toContain("AED");
  });

  it("keeps the person's digits: Arabic-Indic when chosen, Western otherwise", () => {
    bindMoneyLocale("ar-u-nu-arab");
    expect(formatMoney(money(10000, "AED"))).toContain("١٠٠");
    bindMoneyLocale("ar-u-nu-latn");
    expect(formatMoney(money(10000, "AED"))).toContain("100");
  });

  it("an explicit locale still wins over the bound one", () => {
    bindMoneyLocale("ar-u-nu-latn");
    expect(plain(formatMoney(money(10000, "AED"), "en"))).toBe("AED 100.00");
  });

  it("always shows the currency's own digits, in every language", () => {
    for (const tag of ["en", "ar-u-nu-latn", "ru-u-nu-latn"]) {
      bindMoneyLocale(tag);
      expect(formatMoney(money(10000, "AED"))).toMatch(/100[.,]00/);
      expect(formatMoney(money(100000, "KWD"))).toMatch(/100[.,]000/);
    }
  });
});
