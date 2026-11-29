import { describe, expect, it } from "vitest";

import { INPUT_LIMITS } from "../input-limits.constant";

describe("INPUT_LIMITS", () => {
  it("keeps Stackra's print bridge limits", () => {
    expect(INPUT_LIMITS).toMatchObject({
      orderId: 64,
      receiptLines: 1000,
      receiptLine: 256,
      jobId: 64,
      copies: 999,
      zpl: 65_536,
      rasterBytes: 1_048_576,
    });
    expect(Object.isFrozen(INPUT_LIMITS)).toBe(true);
  });
});
