import { describe, expect, it } from "vitest";

import type { CertificateViewWire } from "../../development/functions/wire.function";
import { letterheadColours, renderCertificatesPdf } from "../functions/certificates-pdf.function";

const certificate = (over: Partial<CertificateViewWire>): CertificateViewWire => ({
  awardId: "awd_test",
  title: "Player of the Month",
  body: "For outstanding effort and teamwork.",
  recipientName: "Adam Al Mansoori",
  awardName: "Player of the Month",
  level: null,
  period: "October 2026",
  academyName: "Al Noor Sports Academy",
  issuedOn: "2026-10-31",
  accent: "gold",
  code: "ABC123",
  ...over,
});

const isPdf = (bytes: Uint8Array) =>
  Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";

describe("renderCertificatesPdf", () => {
  it("renders an Arabic certificate whose display title falls back to Tajawal (900 italic)", async () => {
    const bytes = await renderCertificatesPdf([
      certificate({
        title: "لاعب الشهر",
        body: "تقديراً لجهده المتميز وروحه الرياضية.",
        recipientName: "آدم المنصوري",
        awardName: "لاعب الشهر",
        level: "المستوى الثاني",
        period: "أكتوبر 2026",
        academyName: "أكاديمية النور الرياضية",
      }),
    ]);
    expect(isPdf(bytes)).toBe(true);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("renders Latin, Arabic and mixed certificates in one export", async () => {
    const bytes = await renderCertificatesPdf([
      certificate({ awardId: "awd_1" }),
      certificate({ awardId: "awd_2", title: "Grading · الحزام الأصفر", accent: "navy" }),
      certificate({ awardId: "awd_3", title: "نجم الفريق", accent: "unknown" }),
    ]);
    expect(isPdf(bytes)).toBe(true);
  });
});

// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const palette = { band: "#1A3D7A", bandForeground: "#FFFFFF", keyline: "#E0B341" };

describe("certificate letterhead (spec 057 V.19, ACA-2517)", () => {
  it("rules in the academy's band colour, or the frame accent without a usable theme", () => {
    expect(letterheadColours({ palette, logo: null }, "#C9A227")).toEqual({
      rule: "#1A3D7A",
      logoGround: null,
    });
    expect(letterheadColours({ palette: null }, "#C9A227").rule).toBe("#C9A227");
  });

  it("puts a logo on a tile of the background it was made for", () => {
    const logo = (on: "light" | "dark") => ({ data: PNG, format: "png" as const, on });
    expect(letterheadColours({ palette, logo: logo("dark") }, "#C9A227").logoGround).toBe(
      "#0C0D0B",
    );
    expect(letterheadColours({ palette, logo: logo("light") }, "#C9A227").logoGround).toBe(
      "#FAFBF6",
    );
  });

  it("prints the letterhead, with the logo when there is one", async () => {
    const certs = [certificate({ awardId: "awd_1" }), certificate({ awardId: "awd_2" })];
    const plain = await renderCertificatesPdf(certs);
    const named = await renderCertificatesPdf(certs, { name: "Harbour Lions", palette });
    const withLogo = await renderCertificatesPdf(certs, {
      name: "Harbour Lions",
      palette,
      logo: { data: PNG, format: "png", on: "dark" },
    });
    for (const bytes of [plain, named, withLogo]) expect(isPdf(bytes)).toBe(true);
    expect(withLogo.length).toBeGreaterThan(named.length);
  });

  it("prints an Arabic academy name on the letterhead without a theme", async () => {
    const bytes = await renderCertificatesPdf(
      [certificate({ title: "لاعب الشهر", recipientName: "آدم المنصوري" })],
      { name: "أكاديمية النور الرياضية", palette: null, logo: null },
    );
    expect(isPdf(bytes)).toBe(true);
  });
});
