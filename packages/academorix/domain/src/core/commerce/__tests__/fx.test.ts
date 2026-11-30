import { describe, expect, it } from "vitest";

import { chooseFxQuote, convertMinor, ecbCrossRate, parseEcbDaily, parseEcbHistory } from "../fx";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <Cube><Cube time='2026-10-16'>
    <Cube currency='USD' rate='1.1000'/>
    <Cube currency='GBP' rate='0.8500'/>
  </Cube></Cube>
</gesmes:Envelope>`;

describe("parseEcbDaily", () => {
  it("reads the day and the rates per EUR", () => {
    expect(parseEcbDaily(XML)).toEqual({
      date: "2026-10-16",
      perEur: { EUR: 1, USD: 1.1, GBP: 0.85 },
    });
  });
  it("refuses a file without a date or rates", () => {
    expect(parseEcbDaily("<html>maintenance</html>")).toBeNull();
    expect(parseEcbDaily("<Cube time='2026-10-16'></Cube>")).toBeNull();
  });
});

describe("ecbCrossRate", () => {
  const perEur = parseEcbDaily(XML)!.perEur;
  it("crosses through EUR and through the USD peg for GCC currencies", () => {
    expect(ecbCrossRate(perEur, "EUR", "USD")).toBeCloseTo(1.1);
    expect(ecbCrossRate(perEur, "USD", "AED")).toBeCloseTo(3.6725);
    expect(ecbCrossRate(perEur, "SAR", "AED")).toBeCloseTo(3.6725 / 3.75);
  });
  it("has no rate for a currency the ECB does not publish and nothing pegs", () => {
    expect(ecbCrossRate(perEur, "KWD", "AED")).toBeNull();
  });
});

describe("convertMinor", () => {
  it("scales across minor-unit exponents and rounds half away from zero", () => {
    expect(convertMinor(37_500, "SAR", "AED", 3.6725 / 3.75)).toBe(36_725);
    expect(convertMinor(1_000, "AED", "BHD", 0.376 / 3.6725)).toBe(1_024); // 10 AED → 1.024 BHD
    expect(convertMinor(-150, "USD", "USD", 1)).toBe(-150);
  });
});

describe("chooseFxQuote", () => {
  const ecb = parseEcbDaily(XML);
  it("is identity in the same currency", () => {
    expect(chooseFxQuote({ from: "AED", to: "AED", day: "2026-10-18", ecb })).toEqual({
      rate: 1,
      source: "identity",
      rateDate: "2026-10-18",
    });
  });
  it("takes Stripe's rate when the card settled in the reporting currency", () => {
    expect(
      chooseFxQuote({
        from: "SAR",
        to: "AED",
        day: "2026-10-18",
        stripe: { settlementCurrency: "AED", exchangeRate: 0.9791 },
        ecb,
      }),
    ).toEqual({ rate: 0.9791, source: "stripe", rateDate: "2026-10-18" });
  });
  it("falls back to the ECB for cash, or a card settled in another currency", () => {
    const q = chooseFxQuote({
      from: "SAR",
      to: "AED",
      day: "2026-10-18",
      stripe: { settlementCurrency: "SAR", exchangeRate: null },
      ecb,
    });
    expect(q?.source).toBe("ecb");
    expect(q?.rateDate).toBe("2026-10-16");
    expect(q?.rate).toBeCloseTo(3.6725 / 3.75);
  });
  it("is null when no source has a rate", () => {
    expect(chooseFxQuote({ from: "KWD", to: "AED", day: "2026-10-18", ecb })).toBeNull();
    expect(chooseFxQuote({ from: "SAR", to: "AED", day: "2026-10-18", ecb: null })).toBeNull();
  });
});

describe("parseEcbHistory", () => {
  const HIST = `<Cube>
    <Cube time="2026-10-16"><Cube currency="USD" rate="1.1000"/></Cube>
    <Cube time="2026-10-15"><Cube currency="USD" rate="1.0900"/><Cube currency="GBP" rate="0.8400"/></Cube>
    <Cube time="2026-10-14"></Cube>
  </Cube>`;
  it("reads every publication day, each with its own rates; a day without rates is dropped", () => {
    expect(parseEcbHistory(HIST)).toEqual([
      { date: "2026-10-16", perEur: { EUR: 1, USD: 1.1 } },
      { date: "2026-10-15", perEur: { EUR: 1, USD: 1.09, GBP: 0.84 } },
    ]);
  });
  it("gives the newest day as the daily file", () => {
    expect(parseEcbDaily(HIST)?.date).toBe("2026-10-16");
  });
});

describe("chooseFxQuote with an academy-entered rate", () => {
  const ecb = parseEcbDaily(XML);
  it("uses the entered rate only when the ECB has none (KWD)", () => {
    expect(
      chooseFxQuote({
        from: "KWD",
        to: "AED",
        day: "2026-10-18",
        ecb,
        manual: { rate: 11.95, rateDate: "2026-10-01" },
      }),
    ).toEqual({ rate: 11.95, source: "manual", rateDate: "2026-10-01" });
    expect(
      chooseFxQuote({
        from: "SAR",
        to: "AED",
        day: "2026-10-18",
        ecb,
        manual: { rate: 2, rateDate: "2026-10-01" },
      })?.source,
    ).toBe("ecb");
  });
  it("ignores a non-positive entered rate", () => {
    expect(
      chooseFxQuote({
        from: "KWD",
        to: "AED",
        day: "2026-10-18",
        ecb,
        manual: { rate: 0, rateDate: "2026-10-01" },
      }),
    ).toBeNull();
  });
});
