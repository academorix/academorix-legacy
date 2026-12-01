import { describe, expect, it } from "vitest";

import { attemptKey } from "../idempotency.function";

describe("attemptKey", () => {
  it("the same content keeps its key, edited content gets a new one", () => {
    const first = attemptKey(null, "a");
    expect(attemptKey(first, "a")).toBe(first);
    const second = attemptKey(first, "b");
    expect(second.sig).toBe("b");
    expect(second.key).not.toBe(first.key);
  });
});
