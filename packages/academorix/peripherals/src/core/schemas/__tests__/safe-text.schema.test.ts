import { describe, expect, it } from "vitest";

import { safeTextSchema } from "../safe-text.schema";

describe("safeTextSchema", () => {
  const text = safeTextSchema(20);

  it("takes text in any script up to its length", () => {
    expect(text.parse("Total AED 120.00")).toBe("Total AED 120.00");
    expect(text.parse("المجموع")).toBe("المجموع");
    expect(text.safeParse("x".repeat(21)).success).toBe(false);
  });

  it("refuses control characters and card numbers", () => {
    expect(text.safeParse("a\u001bp").success).toBe(false);
    expect(text.safeParse("4242424242424242").success).toBe(false);
  });
});
