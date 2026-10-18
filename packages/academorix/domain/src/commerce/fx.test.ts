import { describe, expect, it } from "vitest";

import { convertMinor, crossRate, parseEcbDaily } from "./fx";

const XML = `<gesmes:Envelope><Cube><Cube time='2026-10-16'>
  <Cube currency='USD' rate='1.0800'/><Cube currency='GBP' rate='0.8400'/>
</Cube></Cube></gesmes:Envelope>`;

describe("fx", () => {
  it("parses ECB's daily cube", () => {
    expect(parseEcbDaily(XML)).toEqual({
      day: "2026-10-16",
      perEur: { EUR: 1, USD: 1.08, GBP: 0.84 },
    });
    expect(parseEcbDaily("<nothing/>")).toBeNull();
  });

  it("crosses GCC currencies through their USD peg", () => {
    const { perEur } = parseEcbDaily(XML)!;
    expect(crossRate(perEur, "SAR", "AED")).toBe(0.97933333);
    expect(crossRate(perEur, "AED", "AED")).toBe(1);
    expect(crossRate(perEur, "USD", "AED")).toBe(3.6725);
    expect(crossRate(perEur, "KWD", "AED")).toBeNull();
  });

  it("converts minor units across exponents", () => {
    expect(convertMinor(100_000, "SAR", "AED", 0.97933333)).toBe(97_933);
    expect(convertMinor(1_000, "BHD", "AED", 9.76728723)).toBe(977);
    expect(convertMinor(-100_000, "SAR", "AED", 0.97933333)).toBe(-97_933);
  });
});
