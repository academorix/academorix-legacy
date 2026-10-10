import { describe, expect, it } from "vitest";

import { defineStories, StoryCatalogueError } from "./define";
import type { IllustrationRef, Story, Viewer } from "./model";
import { isStoryAvailable, isStoryDue, mergeSeen, pickStory, validateToursValue } from "./select";

const ill = "x" as IllustrationRef;
const slide = { title: "t", body: "b", illustration: ill };
const story = (over: Partial<Story<string, string, string, string, string>> = {}) => ({
  id: "a.b",
  surface: "s:one",
  version: 1,
  module: null,
  audience: [],
  slides: [slide],
  ...over,
});
const opts = { roleOrder: ["owner", "coach"], routes: ["/x"] };
const viewer = (over: Partial<Viewer<string, string>> = {}): Viewer<string, string> => ({
  roles: ["coach"],
  modulesEnabled: new Set(["m"]),
  canOpen: () => true,
  autoplay: true,
  ...over,
});

describe("defineStories", () => {
  it("rejects bad definitions", () => {
    expect(() => defineStories([story(), story()], opts)).toThrow(StoryCatalogueError);
    expect(() => defineStories([story({ version: 0 })], opts)).toThrow(/version/);
    expect(() => defineStories([story({ slides: [] })], opts)).toThrow(/slides/);
    expect(() =>
      defineStories(
        [
          story({
            slides: [{ ...slide, cta: { id: "c", label: "l", kind: "route", href: "/no" } }],
          }),
        ],
        opts,
      ),
    ).toThrow(/route/);
    expect(() => defineStories([story(), story({ id: "c.d" })], opts)).toThrow(/audience/);
  });
});

describe("selection", () => {
  const cat = defineStories(
    [
      story(),
      story({ id: "a.coach", audience: ["coach"] }),
      story({ id: "a.owner", audience: ["owner"] }),
    ],
    opts,
  );
  it("prefers a role variant, following the role order", () => {
    expect(pickStory(cat, "s:one", { roles: ["coach"] })?.id).toBe("a.coach");
    expect(pickStory(cat, "s:one", { roles: ["coach", "owner"] })?.id).toBe("a.owner");
    expect(pickStory(cat, "s:one", { roles: ["other"] })?.id).toBe("a.b");
  });
  it("is due only when autoplay, module, route and version allow", () => {
    const s = story({ module: "m", version: 2 });
    expect(isStoryDue(s, viewer(), {})).toBe(true);
    expect(isStoryDue(s, viewer({ autoplay: false }), {})).toBe(false);
    expect(isStoryDue(s, viewer({ modulesEnabled: new Set() }), {})).toBe(false);
    expect(isStoryDue(story({ href: "/x" }), viewer({ canOpen: () => false }), {})).toBe(false);
    const seen = { "a.b": { version: 2, outcome: "skipped" as const, at: "1" } };
    expect(isStoryDue(s, viewer(), seen)).toBe(false);
    expect(isStoryDue({ ...s, version: 3 }, viewer(), seen)).toBe(true);
    expect(isStoryAvailable(s, viewer({ autoplay: false }))).toBe(true);
  });
});

describe("mergeSeen", () => {
  const rec = (version: number, outcome: "completed" | "skipped", at: string) => ({
    version,
    outcome,
    at,
  });
  it("keeps the highest version, then completed, then the later time", () => {
    expect(
      mergeSeen({ a: rec(1, "completed", "1") }, { a: rec(2, "skipped", "0") }).a?.version,
    ).toBe(2);
    expect(
      mergeSeen({ a: rec(1, "skipped", "9") }, { a: rec(1, "completed", "1") }).a?.outcome,
    ).toBe("completed");
    expect(mergeSeen({ a: rec(1, "skipped", "1") }, { a: rec(1, "skipped", "2") }).a?.at).toBe("2");
    expect(mergeSeen({ a: rec(1, "skipped", "1") }, { b: rec(1, "skipped", "1") })).toHaveProperty(
      "b",
    );
  });
  it("validates the stored value", () => {
    expect(validateToursValue({ v: 1, seen: {} })).toBeNull();
    expect(validateToursValue({ v: 2, seen: {} })).not.toBeNull();
    expect(
      validateToursValue({ v: 1, seen: { a: { version: 0, outcome: "skipped", at: "" } } }),
    ).not.toBeNull();
  });
});
