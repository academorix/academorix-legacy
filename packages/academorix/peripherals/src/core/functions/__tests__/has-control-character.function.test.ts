import { describe, expect, it } from "vitest";

import { hasControlCharacter } from "../has-control-character.function";

describe("hasControlCharacter", () => {
  it("finds C0 controls and DEL", () => {
    expect(hasControlCharacter("Total\u001bp")).toBe(true);
    expect(hasControlCharacter("a\u0000")).toBe(true);
    expect(hasControlCharacter("line\nbreak")).toBe(true);
    expect(hasControlCharacter("del\u007f")).toBe(true);
  });

  it("passes text in any script", () => {
    expect(hasControlCharacter("مرحبا Total 12.00 😀")).toBe(false);
  });

  it("lets the GS1 separator through only when asked", () => {
    expect(hasControlCharacter("01095011015300031722\u001d10LOT")).toBe(true);
    expect(hasControlCharacter("01095011015300031722\u001d10LOT", true)).toBe(false);
    expect(hasControlCharacter("\u001d\u001b", true)).toBe(true);
  });
});
