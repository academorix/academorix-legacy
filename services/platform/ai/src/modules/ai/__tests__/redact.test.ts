import { describe, expect, it } from "vitest";

import { redactPii } from "../functions/redact.function";

describe("redactPii", () => {
  it("replaces e-mails, phone / document numbers and IBANs, and counts them", () => {
    const r = redactPii(
      "Call +971 50 123 4567 or mail sara.h@example.ae; IBAN AE07 0331 2345 6789 0123 456; EID 784-1990-1234567-1.",
    );
    expect(r.text).toBe("Call [number] or mail [email]; IBAN [iban]; EID [number].");
    expect(r.count).toBe(4);
  });

  it("keeps dates, times, scores and small numbers", () => {
    const s = "Session 2026-10-11 at 17:30, won 3-1, 12 of 18 present (67%).";
    expect(redactPii(s)).toEqual({ text: s, count: 0 });
  });
});
