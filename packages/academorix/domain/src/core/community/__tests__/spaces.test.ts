import { describe, expect, it } from "vitest";

import {
  COMMUNITY_PIN_MAX_DAYS,
  COMMUNITY_PINS_PER_SPACE,
  COMMUNITY_POSTER_TITLE_CHARS,
  COMMUNITY_SPACE_PATH,
  communityPathsAbove,
  communityPinActive,
  communityPinRefusal,
  communityPosterTitle,
  communitySpaceQuery,
  communitySpaceVisible,
} from "../spaces";

const now = new Date("2026-11-29T10:00:00Z");
const day = 24 * 60 * 60 * 1000;
const ok = {
  moderates: true,
  kind: "post",
  state: "published",
  isShare: false,
  pinnedHere: 0,
  until: null,
  now,
};

describe("communityPinActive", () => {
  it("is in force while pinned and before its end", () => {
    expect(communityPinActive({ pinnedAt: now, pinnedUntil: null }, now)).toBe(true);
    expect(
      communityPinActive({ pinnedAt: now, pinnedUntil: new Date(now.getTime() + 1) }, now),
    ).toBe(true);
  });
  it("is not in force unpinned or once it ended", () => {
    expect(communityPinActive({ pinnedAt: null, pinnedUntil: null }, now)).toBe(false);
    expect(communityPinActive({ pinnedAt: now, pinnedUntil: now }, now)).toBe(false);
  });
});

describe("communityPinRefusal", () => {
  it("lets a moderator pin a published post", () => {
    expect(communityPinRefusal(ok)).toBeNull();
    expect(communityPinRefusal({ ...ok, until: new Date(now.getTime() + 7 * day) })).toBeNull();
  });
  it("refuses anyone but a moderator of the space", () => {
    expect(communityPinRefusal({ ...ok, moderates: false })).toMatch(/moderator/);
  });
  it("refuses a story, a share and a post that is not published", () => {
    expect(communityPinRefusal({ ...ok, kind: "story" })).toMatch(/Only a post/);
    expect(communityPinRefusal({ ...ok, isShare: true })).toMatch(/shared/);
    expect(communityPinRefusal({ ...ok, state: "held" })).toMatch(/published/);
    expect(communityPinRefusal({ ...ok, state: "removed" })).toMatch(/published/);
  });
  it(`allows at most ${COMMUNITY_PINS_PER_SPACE} pins per space`, () => {
    expect(communityPinRefusal({ ...ok, pinnedHere: COMMUNITY_PINS_PER_SPACE - 1 })).toBeNull();
    expect(communityPinRefusal({ ...ok, pinnedHere: COMMUNITY_PINS_PER_SPACE })).toMatch(
      /Unpin one first/,
    );
  });
  it("needs an end in the future and no further than the limit", () => {
    expect(communityPinRefusal({ ...ok, until: now })).toMatch(/future/);
    expect(
      communityPinRefusal({
        ...ok,
        until: new Date(now.getTime() + (COMMUNITY_PIN_MAX_DAYS + 1) * day),
      }),
    ).toMatch(/at most/);
  });
});

describe("communityPosterTitle", () => {
  const staff = { staff: true, kind: "post", isShare: false };
  it("trims and folds spaces; empty is no poster", () => {
    expect(communityPosterTitle("  Pitch 2   closed ", staff)).toEqual({
      title: "Pitch 2 closed",
    });
    expect(communityPosterTitle("   ", staff)).toEqual({ title: null });
    expect(communityPosterTitle(undefined, { ...staff, staff: false })).toEqual({ title: null });
  });
  it("is for staff posts only", () => {
    expect(communityPosterTitle("Hi", { ...staff, staff: false })).toEqual({
      error: "Only staff can post a poster",
    });
    expect(communityPosterTitle("Hi", { ...staff, kind: "story" })).toHaveProperty("error");
    expect(communityPosterTitle("Hi", { ...staff, isShare: true })).toHaveProperty("error");
  });
  it("keeps the headline short", () => {
    expect(
      communityPosterTitle("x".repeat(COMMUNITY_POSTER_TITLE_CHARS + 1), staff),
    ).toHaveProperty("error");
    expect(communityPosterTitle("x".repeat(COMMUNITY_POSTER_TITLE_CHARS), staff)).toEqual({
      title: "x".repeat(COMMUNITY_POSTER_TITLE_CHARS),
    });
  });
});

describe("spaces", () => {
  it("lists every node at and above a path", () => {
    expect(communityPathsAbove(["a.b.c", "a.d"]).sort()).toEqual(["a", "a.b", "a.b.c", "a.d"]);
  });
  it("staff open their grants, what is under them and above; families their nodes and above", () => {
    expect(communitySpaceQuery({ staffPaths: ["r.b1"], familyPaths: [] })).toEqual({
      at: ["r", "r.b1"],
      under: ["r.b1"],
    });
    const family = communitySpaceQuery({ staffPaths: [], familyPaths: ["r.b1.u10"] });
    expect(family.under).toEqual([]);
    expect(family.at.sort()).toEqual(["r", "r.b1", "r.b1.u10"]);
  });
  it("opens a space inside the feed's reach only", () => {
    const coach = { staffPaths: ["r.b1.u10"], familyPaths: [] };
    expect(communitySpaceVisible(coach, "r.b1.u10")).toBe(true);
    expect(communitySpaceVisible(coach, "r.b1")).toBe(true);
    expect(communitySpaceVisible(coach, "r")).toBe(true);
    expect(communitySpaceVisible(coach, "r.b1.u12")).toBe(false);
    const branchAdmin = { staffPaths: ["r.b1"], familyPaths: [] };
    expect(communitySpaceVisible(branchAdmin, "r.b1.u12")).toBe(true);
    expect(communitySpaceVisible(branchAdmin, "r.b2")).toBe(false);
    const parent = { staffPaths: [], familyPaths: ["r.b1", "r.b1.u10"] };
    expect(communitySpaceVisible(parent, "r.b1.u10")).toBe(true);
    expect(communitySpaceVisible(parent, "r")).toBe(true);
    expect(communitySpaceVisible(parent, "r.b1.u12")).toBe(false);
    expect(communitySpaceVisible({ staffPaths: [], familyPaths: [] }, "r")).toBe(false);
  });
  it("accepts a tenancy path only", () => {
    expect(COMMUNITY_SPACE_PATH.test("t_1.b2.u10")).toBe(true);
    for (const bad of ["", "a..b", "a.%", "a b", "a.b'"])
      expect(COMMUNITY_SPACE_PATH.test(bad)).toBe(false);
  });
});
