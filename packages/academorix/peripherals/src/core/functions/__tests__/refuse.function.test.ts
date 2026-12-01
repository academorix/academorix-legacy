import { describe, expect, it } from "vitest";

import { refuse } from "../refuse.function";

describe("refuse", () => {
  it("builds the refusal envelope", () => {
    expect(refuse("print", "permission_denied")).toEqual({
      ok: false,
      error: { code: "permission_denied", capability: "print" },
    });
  });
});
