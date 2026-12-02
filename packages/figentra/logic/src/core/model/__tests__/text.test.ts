import { describe, expect, it } from "vitest";

import { capitalise, firstNameOnly, humanId, initialsOf } from "../text";

// The one initials rule (ui.md "Avatars"); `@academorix/ui/names` re-exports this function.
describe("initialsOf", () => {
  it("first and last word's first letter, upper-cased", () => {
    expect(initialsOf("Rami Hassan")).toBe("RH");
    expect(initialsOf("Layla Al Mansoori")).toBe("LM");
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
    expect(initialsOf("ليلى المنصوري")).toBe("لم");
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

describe("capitalise", () => {
  it("upper-cases the first letter and leaves the rest", () => {
    expect(capitalise("own domain")).toBe("Own domain");
    expect(capitalise("iOS app")).toBe("IOS app");
    expect(capitalise("")).toBe("");
    expect(capitalise("😀 ok")).toBe("😀 ok");
  });
});

describe("humanId", () => {
  it("reads ids as words", () => {
    expect(humanId("own_domain")).toBe("Own domain");
    expect(humanId("ownDomain")).toBe("Own domain");
    expect(humanId("pro-plus")).toBe("Pro plus");
    expect(humanId("audit.log_entry")).toBe("Audit log entry");
    expect(humanId("SHOUTED_KEY")).toBe("Shouted key");
  });

  it("returns an id with nothing to read unchanged", () => {
    expect(humanId("")).toBe("");
    expect(humanId("___")).toBe("___");
  });
});

describe("firstNameOnly", () => {
  it("is the domain's one definition", () => {
    expect(firstNameOnly("  Layla   Al Mansoori ")).toBe("Layla");
    expect(firstNameOnly("")).toBe("");
  });
});
