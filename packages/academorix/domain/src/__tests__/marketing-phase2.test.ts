import { describe, expect, it } from "vitest";

import {
  abRate,
  abVariantFor,
  abVariantMessage,
  effectiveConsent,
  parseContactCsv,
  pickAbWinner,
  validateAbTest,
  type AbTest,
  type AbVariantStats,
  type MarketingContent,
} from "../marketing";

/* Spec 048 Phase 2: A/B tests (row 2.74) and the CSV contact import (row 2.75). */

const contentB: MarketingContent = { default: { en: { subject: "B", body: "Variant B" } } };
const ab = (over: Partial<AbTest> = {}): AbTest => ({
  variants: [{ key: "a" }, { key: "b", content: contentB }],
  testPercent: 20,
  metric: "clicked",
  waitHours: 4,
  ...over,
});

describe("A/B setup", () => {
  it("accepts 2–3 variants in order with bounded share and wait", () => {
    expect(validateAbTest(ab())).toEqual([]);
    expect(
      validateAbTest(
        ab({
          variants: [
            { key: "a" },
            { key: "b", channels: ["sms"] },
            { key: "c", content: contentB },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("refuses bad shapes", () => {
    expect(validateAbTest(ab({ variants: [{ key: "a" }] }))).toContain(
      "An A/B test has 2 or 3 variants",
    );
    expect(
      validateAbTest(ab({ variants: [{ key: "b", content: contentB }, { key: "a" }] })),
    ).toContain("Variants are A, B and C in order");
    expect(validateAbTest(ab({ testPercent: 5 }))).toContain(
      "The test share is 10% to 50% of the audience",
    );
    expect(validateAbTest(ab({ waitHours: 0 }))).toContain(
      "Wait 1 to 72 hours before picking the winner",
    );
    expect(validateAbTest(ab({ variants: [{ key: "a" }, { key: "b" }] }))).toContain(
      "Each variant changes the message or the channels",
    );
  });
});

describe("A/B assignment", () => {
  const users = Array.from({ length: 4000 }, (_, i) => `usr_${i.toString(36).padStart(8, "0")}`);

  it("is stable for a campaign and person", () => {
    for (const u of users.slice(0, 50))
      expect(abVariantFor("mca_1", u, ab())).toBe(abVariantFor("mca_1", u, ab()));
  });

  it("puts about the test share in the test, split evenly", () => {
    const got = users.map((u) => abVariantFor("mca_xyz", u, ab()));
    const tested = got.filter((v) => v !== null);
    expect(tested.length / users.length).toBeGreaterThan(0.16);
    expect(tested.length / users.length).toBeLessThan(0.24);
    const a = tested.filter((v) => v === "a").length;
    expect(a / tested.length).toBeGreaterThan(0.4);
    expect(a / tested.length).toBeLessThan(0.6);
  });
});

describe("A/B winner", () => {
  const s = (key: "a" | "b" | "c", sent: number, clicked: number): AbVariantStats => ({
    key,
    recipients: sent,
    sent,
    delivered: sent,
    opened: 0,
    clicked,
    conversions: 0,
  });

  it("picks the best rate, not the biggest count", () => {
    expect(pickAbWinner([s("a", 100, 10), s("b", 20, 5)], "clicked")).toBe("b");
    expect(abRate(s("b", 20, 5), "clicked")).toBe(0.25);
  });

  it("keeps the earlier variant on a tie or with no data", () => {
    expect(pickAbWinner([s("b", 10, 1), s("a", 10, 1)], "clicked")).toBe("a");
    expect(pickAbWinner([], "clicked")).toBe("a");
    expect(pickAbWinner([s("a", 0, 0), s("b", 0, 0)], "clicked")).toBe("a");
  });

  it("a variant falls back to the campaign's own copy and channels", () => {
    const c = { content: { default: { en: { body: "A" } } }, channels: ["email" as const] };
    expect(abVariantMessage(c, ab(), "a")).toEqual({ content: c.content, channels: ["email"] });
    expect(abVariantMessage(c, ab(), "b").content).toBe(contentB);
    expect(
      abVariantMessage(c, ab({ variants: [{ key: "a" }, { key: "b", channels: ["sms"] }] }), "b")
        .channels,
    ).toEqual(["sms"]);
    expect(abVariantMessage(c, null, null).content).toBe(c.content);
  });
});

describe("CSV contact import", () => {
  it("reads the email column only, lower-cased and de-duplicated", () => {
    const r = parseContactCsv(
      "﻿Name;E-mail;Phone\r\nMona;Mona@Example.com;+971\nSami;not-an-email;1\n\nMona again;mona@example.com;2\n",
    );
    expect(r).toEqual({ emails: ["mona@example.com"], rows: 3, invalid: 1 });
  });

  it("finds an address in any cell when there is no header", () => {
    const r = parseContactCsv('a@b.co,"Smith, John"\n"Doe, Jane",jane@doe.org\n');
    expect(r.emails).toEqual(["a@b.co", "jane@doe.org"]);
    expect(r.rows).toBe(2);
  });

  it("an empty file has no rows", () => {
    expect(parseContactCsv("")).toEqual({ emails: [], rows: 0, invalid: 0 });
  });

  it("a declared import is never an opt-in until confirmed", () => {
    const at = "2026-10-25T10:00:00.000Z";
    const pending = [
      {
        channel: "email",
        value: "pending_double_opt_in" as const,
        source: "import_declared" as const,
        at,
      },
    ];
    expect(effectiveConsent(pending, "email")).toBe("none");
    expect(
      effectiveConsent(
        [
          ...pending,
          { channel: "email", value: "opt_in", source: "link", at: "2026-10-26T10:00:00.000Z" },
        ],
        "email",
      ),
    ).toBe("opt_in");
  });
});
