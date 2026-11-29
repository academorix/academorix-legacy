import { describe, expect, it } from "vitest";

import { isStatLoading, statNumberKind, statNumberText, statSpokenLabel } from "../stat-tile-model";

describe("statNumberKind", () => {
  it("null is a skeleton, with or without count", () => {
    expect(statNumberKind(null, true)).toBe("skeleton");
    expect(statNumberKind(null, false)).toBe("skeleton");
  });

  it("a whole number with count counts up, 0 included", () => {
    expect(statNumberKind(12, true)).toBe("count");
    expect(statNumberKind(0, true)).toBe("count");
  });

  it("a number without count is static text", () => {
    expect(statNumberKind(12, false)).toBe("text");
  });

  it("a decimal is never counted, because the count rounds", () => {
    expect(statNumberKind(7.5, true)).toBe("text");
    expect(statNumberKind(Number.NaN, true)).toBe("text");
  });

  it("a string, such as a formatted amount, is never counted", () => {
    expect(statNumberKind("AED 1,250.00", true)).toBe("text");
    expect(statNumberKind("12", true)).toBe("text");
  });
});

describe("isStatLoading", () => {
  it("only null is loading", () => {
    expect(isStatLoading(null)).toBe(true);
    expect(isStatLoading(0)).toBe(false);
    expect(isStatLoading("")).toBe(false);
  });
});

describe("statNumberText", () => {
  it("uses Latin digits", () => {
    expect(statNumberText(7.5)).toBe("7.5");
    expect(statNumberText("AED 10.00")).toBe("AED 10.00");
  });
});

describe("statSpokenLabel", () => {
  it("joins figure and word in the three forms", () => {
    expect(statSpokenLabel(3, "Waiting")).toBe("3 Waiting");
    expect(statSpokenLabel(3, "Waiting", "colon")).toBe("Waiting: 3");
    expect(statSpokenLabel(3, "Waiting", "comma")).toBe("Waiting, 3");
  });

  it("reads 0 as a figure", () => {
    expect(statSpokenLabel(0, "Waiting")).toBe("0 Waiting");
  });

  it("reads only the word while loading", () => {
    expect(statSpokenLabel(null, "Waiting")).toBe("Waiting");
    expect(statSpokenLabel(null, "Waiting", "colon")).toBe("Waiting");
  });
});
