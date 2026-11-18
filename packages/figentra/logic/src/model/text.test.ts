import { describe, expect, it } from "vitest";

import { capitalise, firstNameOnly, humanId, initialsOf } from "./text";

describe("initialsOf", () => {
  it("takes the first letters of the first two words by default", () => {
    expect(initialsOf("Layla Al Mansoori")).toBe("LA");
    expect(initialsOf("  adam   haddad ")).toBe("AH");
    expect(initialsOf("Layla")).toBe("L");
  });

  it("can take up to three letters", () => {
    expect(initialsOf("North Star Academy FC", { max: 3 })).toBe("NSA");
    expect(initialsOf("Layla", { max: 3 })).toBe("L");
  });

  it("can take the first and the last word", () => {
    expect(initialsOf("Layla Al Mansoori", { mode: "edges" })).toBe("LM");
    expect(initialsOf("Layla", { mode: "edges" })).toBe("L");
    expect(initialsOf("Layla Haddad", { mode: "edges", max: 1 })).toBe("L");
  });

  it("skips a title only when asked to", () => {
    expect(initialsOf("Dr. Layla Haddad", { mode: "edges", skipTitles: true })).toBe("LH");
    expect(initialsOf("Dr Layla Haddad", { mode: "edges" })).toBe("DH");
    expect(initialsOf("Prof Adam", { skipTitles: true })).toBe("A");
  });

  it("is empty for an empty name", () => {
    expect(initialsOf("")).toBe("");
    expect(initialsOf("   ")).toBe("");
  });

  it("never cuts a character in two", () => {
    expect(initialsOf("𠮷田 太郎")).toBe("𠮷太");
    expect(initialsOf("😀 Smile")).toBe("😀S");
  });

  it("works for Arabic names", () => {
    expect(initialsOf("ليلى المنصوري")).toBe("لا");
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
