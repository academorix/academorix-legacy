import { describe, expect, it } from "vitest";

import {
  AI_RATE_DEFAULTS,
  contactDetailsIn,
  effectiveRateLimits,
  firstNameOnly,
  minimiseChildren,
  rateVerdict,
} from "../../modules/ai_consent/functions/security/exfiltration-rules";

/*
 * Threat EX (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): limits per grant or link, and children
 * minimised in anything that leaves (ACA-2746 enforces the counts; the channel adapters and the
 * MCP server minimise).
 */

describe("rate limits per grant or channel link", () => {
  it("defaults to 60 a minute and 2,000 a day", () => {
    expect(AI_RATE_DEFAULTS).toEqual({ perMinute: 60, perDay: 2000 });
  });

  it("allows the 60th call of a minute and refuses the 61st", () => {
    expect(rateVerdict({ minute: 59, day: 59 })).toEqual({ ok: true });
    expect(rateVerdict({ minute: 60, day: 60 })).toEqual({ ok: false, reason: "per_minute" });
  });

  it("allows the 2,000th call of a day and refuses the 2,001st, whatever the minute", () => {
    expect(rateVerdict({ minute: 0, day: 1999 })).toEqual({ ok: true });
    expect(rateVerdict({ minute: 0, day: 2000 })).toEqual({ ok: false, reason: "per_day" });
    expect(rateVerdict({ minute: 60, day: 2000 })).toEqual({ ok: false, reason: "per_day" });
  });

  it("an academy can tighten the limits, never loosen them", () => {
    expect(effectiveRateLimits({ perMinute: 10, perDay: 100 })).toEqual({
      perMinute: 10,
      perDay: 100,
    });
    for (const o of [
      { perMinute: 600, perDay: 20_000 },
      { perMinute: 0, perDay: -1 },
      { perMinute: 1.5, perDay: Number.NaN },
      {},
      null,
      undefined,
    ])
      expect(effectiveRateLimits(o), JSON.stringify(o) ?? "undefined").toEqual(AI_RATE_DEFAULTS);
    expect(rateVerdict({ minute: 10, day: 10 }, effectiveRateLimits({ perMinute: 10 }))).toEqual({
      ok: false,
      reason: "per_minute",
    });
  });
});

describe("children minimised", () => {
  const children = [
    { id: "ath_maya", name: "Maya Al Noor", dob: "2016-03-01", phone: "+971500000001", h: "r1" },
    { id: "ath_omar", name: "Omar Al Noor", dob: "2014-07-09", phone: "+971500000002", h: "r2" },
  ];
  const view = {
    id: (c: (typeof children)[number]) => c.id,
    name: (c: (typeof children)[number]) => c.name,
    handle: (c: (typeof children)[number]) => c.h,
  };

  it("a consented child by handle and first name only; the rest counted", () => {
    const out = minimiseChildren(children, view, new Set(["ath_maya"]));
    expect(out).toEqual({
      children: [{ handle: "r1", firstName: "Maya" }],
      childrenWithoutAiConsent: 1,
    });
    const text = JSON.stringify(out);
    for (const never of ["Omar", "Al Noor", "2016", "+971", "ath_"])
      expect(text).not.toContain(never);
  });

  it("no consent at all: only a count", () => {
    expect(minimiseChildren(children, view, new Set())).toEqual({
      children: [],
      childrenWithoutAiConsent: 2,
    });
  });

  it("first names only", () => {
    expect(firstNameOnly("  Maya   Al Noor ")).toBe("Maya");
    expect(firstNameOnly("سارة أحمد")).toBe("سارة");
    expect(firstNameOnly("")).toBe("");
  });
});

describe("contact details never travel in a channel message", () => {
  it("finds an email address or a phone number", () => {
    expect(contactDetailsIn("Write to mona@example.com")).toEqual(["email"]);
    expect(contactDetailsIn("Call +971 50 123 4567")).toEqual(["phone"]);
    expect(contactDetailsIn("Call (050) 123-4567 or a@b.co")).toEqual(["email", "phone"]);
  });

  it("leaves times, amounts, counts and dates alone", () => {
    for (const t of [
      "Training at 17:00",
      "AED 125.00 due",
      "3 sessions left",
      "Tue 3 Dec 2026",
      "INV-0042",
    ])
      expect(contactDetailsIn(t), t).toEqual([]);
  });
});
