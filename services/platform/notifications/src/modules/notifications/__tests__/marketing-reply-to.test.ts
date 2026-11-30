import { describe, expect, it } from "vitest";

import { marketingReplyTo } from "../services/core.service";

/*
 * ACA-2179: a marketing campaign's Reply-To needs the same verification as the branding one
 * (spec 057 V.7). `verified` is branding's `email.replyTo`, which tenancy answers only once the
 * academy entered the mailed code.
 */
describe("marketingReplyTo", () => {
  it("keeps the campaign's address when it is the verified one", () => {
    expect(marketingReplyTo("Hello@Lions.example", "hello@lions.example")).toBe(
      "Hello@Lions.example",
    );
  });

  it("drops an unverified address for the verified one", () => {
    expect(marketingReplyTo("spoof@elsewhere.example", "hello@lions.example")).toBe(
      "hello@lions.example",
    );
  });

  it("uses the verified address when the campaign names none", () => {
    expect(marketingReplyTo(null, "hello@lions.example")).toBe("hello@lions.example");
  });

  it("sends no Reply-To when nothing is verified", () => {
    expect(marketingReplyTo("hello@lions.example", null)).toBeNull();
    expect(marketingReplyTo(null, null)).toBeNull();
  });
});
