import { describe, expect, it } from "vitest";

import { capitalise, firstNameOnly, humanId, initialsOf } from "../text";

describe("initialsOf", () => {
  it("is the one shared rule (@academorix/ui/names), not a copy", async () => {
    expect(initialsOf).toBe((await import("@academorix/ui/names")).initialsOf);
    expect(initialsOf("Layla Al Mansoori")).toBe("LM");
    expect(initialsOf("Hassan, Rami")).toBe("HR");
    expect(initialsOf("ليلى المنصوري")).toBe("لم");
    expect(initialsOf("")).toBe("?");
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
