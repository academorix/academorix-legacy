import { describe, expect, it } from "vitest";

import { createNameCache } from "../functions/team-names-cache.function";

describe("team names cache", () => {
  it("keeps a name for its time and forgets it after", () => {
    let t = 1_000;
    const c = createNameCache(60_000, 10, () => t);
    c.set("ten_1", "team_1", "U10 Boys");
    expect(c.get("ten_1", "team_1")).toBe("U10 Boys");
    t += 59_999;
    expect(c.get("ten_1", "team_1")).toBe("U10 Boys");
    t += 2;
    expect(c.get("ten_1", "team_1")).toBeUndefined();
    expect(c.size()).toBe(0);
  });

  it("never gives one academy's name to another", () => {
    const c = createNameCache(60_000, 10, () => 0);
    c.set("ten_1", "team_1", "U10 Boys");
    expect(c.get("ten_2", "team_1")).toBeUndefined();
  });

  it("is bounded: the oldest names go first", () => {
    const c = createNameCache(60_000, 3, () => 0);
    for (const id of ["a", "b", "c", "d"]) c.set("t", id, id.toUpperCase());
    expect(c.size()).toBe(3);
    expect(c.get("t", "a")).toBeUndefined();
    expect(c.get("t", "d")).toBe("D");
  });

  it("a name set again takes the new value and a fresh time", () => {
    let t = 0;
    const c = createNameCache(10, 10, () => t);
    c.set("t", "x", "Old");
    t = 8;
    c.set("t", "x", "New");
    t = 15;
    expect(c.get("t", "x")).toBe("New");
  });
});
