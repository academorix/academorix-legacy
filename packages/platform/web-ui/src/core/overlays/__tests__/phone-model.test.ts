import { describe, expect, it } from "vitest";

import { PHONE_REST_POINTS, phoneLayerSize, phoneRestPoints, replacesSecond } from "../phone-model";

describe("phone sheets", () => {
  it("a phone sheet has three rest points, a form only the full one", () => {
    expect([...PHONE_REST_POINTS]).toEqual([0.35, 0.6, 1]);
    expect([...phoneRestPoints(false)]).toEqual([0.35, 0.6, 1]);
    expect([...phoneRestPoints(true)]).toEqual([1]);
  });

  it("two deep on a phone: the third replaces the second", () => {
    expect(replacesSecond(1)).toBe(false);
    expect(replacesSecond(2)).toBe(false);
    expect(replacesSecond(3)).toBe(true);
    expect(phoneLayerSize(3, false, "md")).toBe("full");
    expect(phoneLayerSize(2, true, "md")).toBe("full");
    expect(phoneLayerSize(2, false, "md")).toBe("md");
  });
});
