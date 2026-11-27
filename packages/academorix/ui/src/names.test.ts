import { describe, expect, it } from "vitest";

import { initialsOf } from "./names";

// The one initials rule (ui.md "Avatars"): console tiles, mobile tiles, chips and crests read it.
describe("initialsOf", () => {
  it("first and last word's first letter, upper-cased", () => {
    expect(initialsOf("Rami Hassan")).toBe("RH");
    expect(initialsOf("Ana Maria da Silva")).toBe("AS");
    expect(initialsOf("zayd al marri")).toBe("ZM");
  });

  it('"Last, First" never brings its comma', () => {
    expect(initialsOf("Hassan, Rami")).toBe("HR");
    expect(initialsOf("O'Brien, Sean")).toBe("OS");
    expect(initialsOf("المري، عمر")).toBe("مع");
  });

  it('the Arabic article "ال" is never an initial; a letter of any script is a letter', () => {
    expect(initialsOf("عمر المري")).toBe("عم");
    expect(initialsOf("نورة المري")).toBe("نم");
    expect(initialsOf("Ольга Смирнова")).toBe("ОС");
  });

  it("a single name gives one letter; spaces and leading marks don't count", () => {
    expect(initialsOf("Yara")).toBe("Y");
    expect(initialsOf("  amir  ")).toBe("A");
    expect(initialsOf("يوسف")).toBe("ي");
    expect(initialsOf("(Coach) Maya")).toBe("CM");
  });

  it('no letter at all gives "?", never an empty tile or a mark', () => {
    expect(initialsOf("")).toBe("?");
    expect(initialsOf("   ")).toBe("?");
    expect(initialsOf("— , ;")).toBe("?");
  });
});
