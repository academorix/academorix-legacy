import { describe, expect, it } from "vitest";

import { joinPathOf } from "./join-link";

describe("joinPathOf", () => {
  it("maps universal links in every locale to the join route", () => {
    expect(joinPathOf("https://academorix.com/join/abc_DEF-123")).toBe("/join/abc_DEF-123");
    expect(joinPathOf("/ar/join/abc")).toBe("/join/abc");
    expect(joinPathOf("/ru/join/abc/?x=1")).toBe("/join/abc");
  });
  it("leaves everything else alone", () => {
    expect(joinPathOf("/join")).toBeNull();
    expect(joinPathOf("/join/a/b")).toBeNull();
    expect(joinPathOf("/s/abc")).toBeNull();
  });
});
