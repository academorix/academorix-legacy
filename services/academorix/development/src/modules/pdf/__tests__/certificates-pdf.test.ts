import { describe, expect, it } from "vitest";

import type { CertificateViewWire } from "../../development/functions/wire.function";
import { renderCertificatesPdf } from "../functions/certificates-pdf.function";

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
