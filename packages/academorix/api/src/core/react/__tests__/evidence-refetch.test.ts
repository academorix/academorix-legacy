import { describe, expect, it } from "vitest";

import { EVIDENCE_RESIGN_MS, evidenceRefetchInterval } from "../evidence-refetch";

describe("evidenceRefetchInterval (CN-26)", () => {
  it("never retries a link that could not be read, whatever the reason", () => {
    expect(evidenceRefetchInterval({ status: "error" })).toBe(false);
  });

  it("re-signs a good or still-loading link every four minutes, never every few seconds", () => {
    expect(evidenceRefetchInterval({ status: "success" })).toBe(EVIDENCE_RESIGN_MS);
    expect(evidenceRefetchInterval({ status: "pending" })).toBe(EVIDENCE_RESIGN_MS);
    expect(EVIDENCE_RESIGN_MS).toBeGreaterThanOrEqual(60_000);
    expect(EVIDENCE_RESIGN_MS).toBeLessThan(5 * 60_000); // inside the signature's life
  });
});
