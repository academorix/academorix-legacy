import { describe, expect, it } from "vitest";

import { PLATFORM_CAPABILITIES, platformRefusal } from "../functions/platform-rule.function";

/* Platform AI calls (phase 4): closed buckets and capabilities, bounded input, no tools. */

const ok = {
  bucket: "public",
  capability: "public.help",
  system: "Rules",
  prompt: "How much is Pro?",
};

describe("platformRefusal", () => {
  it("serves only a known bucket with one of its own capabilities", () => {
    expect(platformRefusal(ok)).toBeNull();
    expect(platformRefusal({ ...ok, bucket: "academy" })).toBe("unknown bucket");
    expect(platformRefusal({ ...ok, capability: "operator.ticket-triage" })).toMatch(/capability/);
    expect(platformRefusal({ ...ok, bucket: "operator", capability: "public.help" })).toMatch(
      /capability/,
    );
    expect(PLATFORM_CAPABILITIES.operator).toContain("operator.ticket-triage");
  });

  it("refuses an empty or oversized prompt", () => {
    expect(platformRefusal({ ...ok, prompt: " " })).toMatch(/prompt/);
    expect(platformRefusal({ ...ok, prompt: "x".repeat(8_001) })).toMatch(/prompt/);
  });
});
