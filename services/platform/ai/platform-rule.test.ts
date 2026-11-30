import { describe, expect, it } from "vitest";

import { ACADEMY_DATA_CAPABILITIES, PLATFORM_CAPABILITIES, platformRefusal } from "./platform-rule";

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

  // ACA-2747 D3: a call carrying one academy's data names it, so the engine can check its region.
  it("makes a call about one academy's data name that academy", () => {
    const triage = { ...ok, bucket: "operator", capability: "operator.ticket-triage" };
    const health = { ...ok, bucket: "operator", capability: "operator.academy-health" };
    expect(platformRefusal(triage)).toMatch(/names the academy/);
    expect(platformRefusal(health)).toMatch(/names the academy/);
    expect(platformRefusal({ ...triage, tenantId: null })).toMatch(/names the academy/);
    expect(platformRefusal({ ...triage, tenantId: "ten_a1" })).toBeNull();
    expect(platformRefusal({ ...health, tenantId: "ten_a1" })).toBeNull();
    expect([...ACADEMY_DATA_CAPABILITIES].sort()).toEqual([
      "operator.academy-health",
      "operator.ticket-triage",
    ]);
  });

  it("lets the operator's assistant name an academy or none", () => {
    const assistant = { ...ok, bucket: "operator", capability: "operator.assistant" };
    expect(platformRefusal(assistant)).toBeNull();
    expect(platformRefusal({ ...assistant, tenantId: "ten_a1" })).toBeNull();
  });

  it("refuses a malformed academy id and an academy on the public chat", () => {
    const triage = { ...ok, bucket: "operator", capability: "operator.ticket-triage" };
    expect(platformRefusal({ ...triage, tenantId: "" })).toMatch(/academy id/);
    expect(platformRefusal({ ...triage, tenantId: 7 })).toMatch(/academy id/);
    expect(platformRefusal({ ...triage, tenantId: "t".repeat(65) })).toMatch(/academy id/);
    expect(platformRefusal({ ...ok, tenantId: "ten_a1" })).toMatch(/no academy/);
  });
});
