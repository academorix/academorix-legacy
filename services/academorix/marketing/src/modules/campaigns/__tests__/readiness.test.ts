import { describe, expect, it } from "vitest";

import { campaignReadiness } from "../functions/readiness.function";

describe("campaignReadiness", () => {
  it("fails without content and without reachable recipients", () => {
    const r = campaignReadiness({ content: null, reachable: 0, approvalThreshold: 100 });
    expect(r.ready).toBe(false);
    expect(r.checks.filter((c) => c.status === "fail").map((c) => c.key)).toEqual([
      "content",
      "audience",
    ]);
  });
});
