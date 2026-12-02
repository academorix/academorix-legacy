import { describe, expect, it } from "vitest";

import { expandAudiencePaths } from "../audience-paths.function";

const tree = [
  { path: "elite" },
  { path: "elite.north" },
  { path: "elite.north.u12" },
  { path: "elite.north.old", status: "archived" },
  { path: "elite.south" },
  { path: "other" },
];

describe("expandAudiencePaths", () => {
  it("lists the root and everything under it in tree order", () => {
    expect(expandAudiencePaths(["elite"], tree)).toEqual([
      "elite",
      "elite.north",
      "elite.north.u12",
      "elite.south",
    ]);
  });

  it("excludes archived nodes and other branches", () => {
    const out = expandAudiencePaths(["elite.north"], tree);
    expect(out).toEqual(["elite.north", "elite.north.u12"]);
  });

  it("does not match a sibling that shares a prefix", () => {
    expect(expandAudiencePaths(["elite.no"], [{ path: "elite.north" }])).toEqual(["elite.no"]);
  });

  it("keeps a path the tree does not know, first", () => {
    expect(expandAudiencePaths(["team.x"], tree)).toEqual(["team.x"]);
    expect(expandAudiencePaths(["elite.south", "ghost"], tree)).toEqual(["ghost", "elite.south"]);
  });

  it("de-duplicates overlapping grants", () => {
    expect(expandAudiencePaths(["elite", "elite.south"], tree)).toEqual([
      "elite",
      "elite.north",
      "elite.north.u12",
      "elite.south",
    ]);
  });
});
