import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { brandingHealth } from "../branding-health.function";

/* Row 15.52 / spec 057 V.46: the branding health check. */

const failing = (input: Parameters<typeof brandingHealth>[0]) =>
  brandingHealth(input)
    .filter((c) => !c.ok)
    .map((c) => c.id);

describe("brandingHealth", () => {
  it("passes a fully branded academy", () => {
    assert.deepEqual(
      failing({
        logo: { light: "fil_a", dark: "fil_b" },
        findingCodes: ["CONTRAST_ADJUSTED"],
        email: { fromName: "Elite FC", replyTo: "office@elite.example" },
      }),
      [],
    );
  });

  it("flags a missing logo pair, unreadable colours and the default sender", () => {
    assert.deepEqual(
      failing({
        logo: { light: null, dark: null },
        findingCodes: ["CONTRAST_UNRESOLVABLE"],
        email: { fromName: " Academorix ", replyTo: "  " },
      }),
      ["logo", "darkLogo", "contrast", "senderName", "replyTo"],
    );
  });

  it("flags only the dark logo when the light one is reused", () => {
    assert.deepEqual(
      failing({ logo: { light: "fil_a", dark: null }, findingCodes: [], email: null }),
      ["darkLogo"],
    );
  });

  it("skips the email checks when the email identity is unreadable", () => {
    const ids = brandingHealth({
      logo: { light: null, dark: null },
      findingCodes: [],
      email: null,
    }).map((c) => c.id);
    assert.deepEqual(ids, ["logo", "darkLogo", "contrast"]);
  });
});
