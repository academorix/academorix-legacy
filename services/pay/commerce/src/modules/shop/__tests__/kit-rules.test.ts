/**
 * Kit handed out at registration (ACA-1912): the pure rules of a hand-out's lines and the order
 * its levels are locked in. Plain unit test, no Encore runtime.
 */
import { describe, expect, it } from "vitest";

import {
  kitItemsProblem,
  kitVariant,
  lockOrder,
  MAX_KIT_LINES,
  MAX_KIT_QUANTITY,
} from "../actions/kit-rules";

const line = (productId: string, quantity = 1, variant: string | null = null) => ({
  productId,
  variant,
  quantity,
});

describe("kitItemsProblem", () => {
  it("accepts a short list of distinct items", () => {
    expect(kitItemsProblem([line("prd_a", 2, "M"), line("prd_a", 1, "S"), line("prd_b")])).toBe(
      null,
    );
  });

  it("needs at least one line and at most the cap", () => {
    expect(kitItemsProblem([])).toMatch(/at least one/);
    const many = Array.from({ length: MAX_KIT_LINES + 1 }, (_, i) => line(`prd_${i}`));
    expect(kitItemsProblem(many)).toMatch(/at most/);
    expect(kitItemsProblem(many.slice(0, MAX_KIT_LINES))).toBe(null);
  });

  it("takes whole numbers from 1 to the cap only", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, MAX_KIT_QUANTITY + 1])
      expect(kitItemsProblem([line("prd_a", bad)])).toMatch(/whole number/);
    expect(kitItemsProblem([line("prd_a", MAX_KIT_QUANTITY)])).toBe(null);
  });

  it("refuses the same item and size twice, the size compared trimmed", () => {
    expect(kitItemsProblem([line("prd_a", 1, "M"), line("prd_a", 2, " M ")])).toMatch(/only once/);
    expect(kitItemsProblem([line("prd_a"), line("prd_a", 1, "")])).toMatch(/only once/);
  });
});

describe("kitVariant", () => {
  it("trims the size and reads a missing one as no size", () => {
    expect(kitVariant({ variant: " L " })).toBe("L");
    expect(kitVariant({ variant: null })).toBe("");
    expect(kitVariant({})).toBe("");
  });
});

describe("lockOrder", () => {
  it("orders by product, then size, then node, whatever order the lines came in", () => {
    const a = { productUuid: "b", variant: "M", scopeUuid: "1" };
    const b = { productUuid: "a", variant: "S", scopeUuid: "2" };
    const c = { productUuid: "a", variant: "M", scopeUuid: "2" };
    const d = { productUuid: "a", variant: "M", scopeUuid: "1" };
    expect(lockOrder([a, b, c, d])).toEqual([d, c, b, a]);
    expect(lockOrder([d, c, b, a])).toEqual([d, c, b, a]);
  });

  it("leaves its input untouched", () => {
    const input = [
      { productUuid: "b", variant: "", scopeUuid: "1" },
      { productUuid: "a", variant: "", scopeUuid: "1" },
    ];
    lockOrder(input);
    expect(input[0]?.productUuid).toBe("b");
  });
});
