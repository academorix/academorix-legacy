import { describe, expect, it } from "vitest";

import type { MarketingContent } from "../marketing";
import {
  ctaLabelFor,
  inAppActive,
  isSafeCtaUrl,
  validateInApp,
  withoutPlaceholders,
  type InAppSpec,
} from "../marketing-in-app";

const content = (body: string, title = "Open day"): MarketingContent => ({
  default: { en: { title, body }, ar: { title: "يوم مفتوح", body: "انضموا إلينا" } },
});

const spec = (over: Partial<InAppSpec> = {}): InAppSpec => ({
  format: "banner",
  startsAt: "2026-12-01T08:00:00.000Z",
  endsAt: "2026-12-08T08:00:00.000Z",
  cta: null,
  dismissible: true,
  ...over,
});

describe("in-app messages (R1-100)", () => {
  it("accepts a banner with a window, a safe button and short copy", () => {
    expect(
      validateInApp(
        spec({ cta: { label: { en: "Book", ar: "احجز" }, url: "https://example.com/open-day" } }),
        content("Hi {{first_name}}, join us"),
      ),
    ).toEqual([]);
  });

  it("refuses a missing end, an end before the start and a window over 90 days", () => {
    expect(validateInApp(spec({ endsAt: null }), content("x"))).toContain(
      "Set when it stops showing",
    );
    expect(validateInApp(spec({ endsAt: "2026-11-30T08:00:00.000Z" }), content("x"))).toContain(
      "It must stop showing after it starts",
    );
    expect(
      validateInApp(spec({ endsAt: "2027-06-01T08:00:00.000Z" }), content("x")).join(),
    ).toContain("90 days");
    // An inbox card stays in the inbox: no end needed.
    expect(validateInApp(spec({ format: "inbox_card", endsAt: null }), content("x"))).toEqual([]);
  });

  it("keeps the website bar free of any personalisation field (public, nobody is known)", () => {
    const p = validateInApp(spec({ format: "website_bar" }), content("Hello {{first_name}}"));
    expect(p.join()).toContain("public");
    expect(withoutPlaceholders("Hi {{ first_name }} and {{child_name}}!")).toBe("Hi and !");
  });

  it("refuses an unsafe button link and a pop-up without a close button or title", () => {
    expect(isSafeCtaUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeCtaUrl("//evil.example")).toBe(false);
    expect(isSafeCtaUrl("http://example.com")).toBe(false);
    expect(isSafeCtaUrl("/schedule")).toBe(true);
    const p = validateInApp(spec({ format: "popup", dismissible: false }), content("x", ""));
    expect(p).toContain("A pop-up or website bar must have a close button");
    expect(p.join()).toContain("give the pop-up a title");
  });

  it("limits a banner's copy and a button label", () => {
    const p = validateInApp(
      spec({ cta: { label: { en: "x".repeat(30) }, url: "/schedule" } }),
      content("y".repeat(141)),
    );
    expect(p.join()).toContain("longer than 140");
    expect(p.join()).toContain("longer than 24");
  });

  it("shows only inside its window and labels the button in the member's language", () => {
    const s = spec();
    expect(inAppActive(s, new Date("2026-11-30T00:00:00Z"))).toBe(false);
    expect(inAppActive(s, new Date("2026-12-02T00:00:00Z"))).toBe(true);
    expect(inAppActive(s, new Date("2026-12-08T08:00:00Z"))).toBe(false);
    expect(ctaLabelFor({ label: { en: "Book", ar: "احجز" }, url: "/x" }, "ar")).toBe("احجز");
    expect(ctaLabelFor({ label: { en: "Book" }, url: "/x" }, "ru")).toBe("Book");
  });
});
