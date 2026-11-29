import { describe, expect, it } from "vitest";

import { DEFAULT_PHONE_CODE_LENGTH, phoneCodeLengthOf } from "../phone-code";

describe("phoneCodeLengthOf (ACA-721)", () => {
  it("takes the length the server announced", () => {
    expect(phoneCodeLengthOf({ codeLength: 6 })).toBe(6);
    expect(phoneCodeLengthOf({ codeLength: 4 })).toBe(4);
    expect(phoneCodeLengthOf({ codeLength: 10 })).toBe(10);
  });

  it("keeps six when the answer holds no usable length", () => {
    for (const answer of [
      undefined,
      null,
      {},
      { codeLength: "6" },
      { codeLength: 3 },
      { codeLength: 11 },
      { codeLength: 6.5 },
    ])
      expect(phoneCodeLengthOf(answer)).toBe(DEFAULT_PHONE_CODE_LENGTH);
  });
});
