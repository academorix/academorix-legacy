import { describe, expect, it } from "vitest";

import {
  EMPTY_BASKET,
  MAX_LINE_QUANTITY,
  addLine,
  itemCount,
  lineKey,
  removeLine,
  setLineQuantity,
} from "../basket-store";
import { familyOrderLines } from "../family-orders";

const base = {
  productId: "prd_1" as const,
  name: "Home shirt",
  variant: "M" as string | null,
  athleteId: null,
  athleteName: null,
  picture: null,
};

describe("basket store", () => {
  it("adds one line, and the same choice adds to it", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    const b = addLine(a, "u1", base);
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0]?.quantity).toBe(2);
    expect(b.lines[0]?.key).toBe(lineKey("prd_1", "M", null));
  });

  it("a different size is a different line", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    const b = addLine(a, "u1", { ...base, variant: "L" });
    expect(b.lines).toHaveLength(2);
    expect(itemCount(b.lines)).toBe(2);
  });

  it("keeps quantity between 1 and the cap", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    const key = a.lines[0]!.key;
    expect(setLineQuantity(a, "u1", key, 0).lines[0]?.quantity).toBe(1);
    expect(setLineQuantity(a, "u1", key, 99).lines[0]?.quantity).toBe(MAX_LINE_QUANTITY);
  });

  it("removes a line", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    expect(removeLine(a, "u1", a.lines[0]!.key).lines).toHaveLength(0);
  });

  it("another user never reads the first user's lines", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    const b = addLine(a, "u2", { ...base, variant: "S" });
    expect(b.userId).toBe("u2");
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0]?.variant).toBe("S");
  });

  it("the draft carries ids and quantities only, never a price", () => {
    const a = addLine(EMPTY_BASKET, "u1", base);
    const d = familyOrderLines(a.lines);
    expect(d?.[0]).toEqual({
      productId: "prd_1",
      variant: "M",
      athleteId: null,
      quantity: 1,
    });
    expect(familyOrderLines([])).toBeNull();
  });
});
