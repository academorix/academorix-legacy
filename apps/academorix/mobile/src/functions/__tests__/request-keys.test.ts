import { describe, expect, it, vi } from "vitest";

import { forgetRequestKeys, registerRequestKeyReset } from "../request-keys.function";

describe("request key resets", () => {
  it("runs every registered reset, even when one throws", () => {
    const a = vi.fn(() => {
      throw new Error("boom");
    });
    const b = vi.fn();
    const offA = registerRequestKeyReset(a);
    const offB = registerRequestKeyReset(b);
    forgetRequestKeys();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  it("does not run a reset that was unregistered", () => {
    const c = vi.fn();
    registerRequestKeyReset(c)();
    forgetRequestKeys();
    expect(c).not.toHaveBeenCalled();
  });
});
