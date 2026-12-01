import { describe, expect, it } from "vitest";

import { defineStories, StoryCatalogueError } from "../define";
import type { SeenMap, Story, Viewer } from "../model";
import {
  firstVisitHeld,
  isStoryAvailable,
  isStoryDue,
  mergeSeen,
  NEW_ACCOUNT_QUIET_MS,
  pickStory,
  validateToursValue,
} from "../select";

describe("firstVisitHeld (ACA-2229)", () => {
  const made = "2026-11-26T09:00:00.000Z";
  const t0 = Date.parse(made);
  const held = (surface: string, accountCreatedAt: string | null | undefined, now: number) =>
    firstVisitHeld({ surface, home: "overview", accountCreatedAt, now });

  it("holds the home story on a brand-new account's first dashboard", () => {
    expect(held("overview", made, t0 + 5_000)).toBe(true);
    expect(held("overview", made, t0 + NEW_ACCOUNT_QUIET_MS - 1)).toBe(true);
  });

  it("lets it play once the account is past its first day", () => {
    expect(held("overview", made, t0 + NEW_ACCOUNT_QUIET_MS)).toBe(false);
    expect(held("overview", "2026-10-01T00:00:00.000Z", t0)).toBe(false);
  });

  it("never holds another section's story", () => {
    expect(held("people", made, t0 + 5_000)).toBe(false);
    expect(held("schedule", made, t0 + 5_000)).toBe(false);
  });

  it("does not hold when the creation time is absent or unreadable", () => {
    expect(held("overview", null, t0)).toBe(false);
    expect(held("overview", undefined, t0)).toBe(false);
    expect(held("overview", "soon", t0)).toBe(false);
  });
});

type S = "home" | "health";
type R = "owner" | "coach" | "medical";
type M = "medical";
const slide = { title: "t", body: "b", illustration: "i" };
const story = (id: string, o: Partial<Story<S, R, M, string, string>> = {}) => ({
  id,
  surface: "home" as S,
  version: 1,
  module: null,
  audience: [],
  slides: [slide],
  ...o,
});
const routes = { home: "/", health: "/health" } as const;
const roleOrder = ["owner", "medical", "coach"] as const;
const cat = defineStories<S, R, M, string, string>(
  [
    story("a"),
    story("a.coach", { audience: ["coach"] }),
    story("h", { surface: "health", module: "medical", audience: ["owner", "medical"] }),
    story("h.medical", { surface: "health", module: "medical", audience: ["medical"] }),
  ],
  { roleOrder, routes },
);
const viewer = (o: Partial<Viewer<R, M>> = {}): Viewer<R, M> => ({
  roles: ["owner"],
  modulesEnabled: new Set<M>(["medical"]),
  canOpen: () => true,
  autoplay: true,
  ...o,
});
const rec = (version: number, outcome: "completed" | "skipped", at = "2026-01-01T00:00:00Z") => ({
  version,
  outcome,
  at,
});

describe("defineStories", () => {
  const bad = (s: Story<S, R, M, string, string>[]) => () =>
    defineStories(s, { roleOrder, routes });
  it("rejects duplicate ids, bad slide counts, versions and roles", () => {
    expect(bad([story("a"), story("a")])).toThrow(StoryCatalogueError);
    expect(bad([story("a", { slides: [] })])).toThrow(/slides/);
    expect(bad([story("a", { slides: Array.from({ length: 6 }, () => ({ ...slide })) })])).toThrow(
      /slides/,
    );
    expect(bad([story("a", { version: 0 })])).toThrow(/version/);
    expect(bad([story("a", { audience: ["x" as R] })])).toThrow(/roleOrder/);
  });
  it("checks keys and route CTAs when asked", () => {
    const s = story("a", {
      slides: [
        {
          ...slide,
          cta: { id: "go", label: "t", kind: "route", href: "/nope" },
        },
      ],
    });
    expect(() => defineStories([s], { roleOrder, routes, knownRoute: () => false })).toThrow(
      /unknown route/,
    );
    expect(() => defineStories([s], { roleOrder, routes, keys: new Set(["t"]) })).toThrow(
      /missing message key "b"/,
    );
  });
});

describe("pickStory", () => {
  it("prefers an audience variant, else the generic story", () => {
    expect(pickStory(cat, "home", viewer({ roles: ["coach"] }))?.id).toBe("a.coach");
    expect(pickStory(cat, "home", viewer())?.id).toBe("a");
  });
  it("prefers the narrower audience", () => {
    expect(pickStory(cat, "health", viewer({ roles: ["medical"] }))?.id).toBe("h.medical");
    expect(pickStory(cat, "health", viewer())?.id).toBe("h");
  });
  it("returns nothing for a role outside every audience", () => {
    expect(pickStory(cat, "health", viewer({ roles: ["coach"] }))).toBeNull();
  });
});

describe("gates", () => {
  const h = cat.get("h")!;
  it("module off or route not openable: neither due nor available", () => {
    for (const v of [viewer({ modulesEnabled: new Set() }), viewer({ canOpen: () => false })]) {
      expect(isStoryAvailable(cat, h, v)).toBe(false);
      expect(isStoryDue(cat, h, v, {})).toBe(false);
    }
  });
  it("autoplay off silences due but not replay", () => {
    const v = viewer({ autoplay: false });
    expect(isStoryDue(cat, h, v, {})).toBe(false);
    expect(isStoryAvailable(cat, h, v)).toBe(true);
  });
  it("a version bump re-shows; the same version does not", () => {
    expect(isStoryDue(cat, h, viewer(), { h: rec(1, "completed") })).toBe(false);
    expect(isStoryDue(cat, { ...h, version: 2 }, viewer(), { h: rec(1, "completed") })).toBe(true);
  });
});

describe("mergeSeen", () => {
  const x: SeenMap = { a: rec(1, "skipped"), b: rec(2, "skipped") };
  const y: SeenMap = { a: rec(1, "completed"), b: rec(1, "completed"), c: rec(1, "skipped") };
  const z: SeenMap = { a: rec(1, "completed", "2026-02-01T00:00:00Z") };
  it("takes the highest version, then completed, then the later time", () => {
    const m = mergeSeen(x, y);
    expect(m.a?.outcome).toBe("completed");
    expect(m.b?.version).toBe(2);
    expect(m.c).toBeDefined();
  });
  it("is commutative, associative and idempotent", () => {
    expect(mergeSeen(x, y)).toEqual(mergeSeen(y, x));
    expect(mergeSeen(mergeSeen(x, y), z)).toEqual(mergeSeen(x, mergeSeen(y, z)));
    expect(mergeSeen(x, x)).toEqual(x);
  });
});

describe("validateToursValue", () => {
  it("accepts the default and rejects bad shapes", () => {
    expect(validateToursValue({ v: 1, seen: {} })).toBeNull();
    expect(validateToursValue({ v: 1, seen: { a: rec(1, "completed") } })).toBeNull();
    expect(validateToursValue(null)).not.toBeNull();
    expect(validateToursValue({ v: 2, seen: {} })).not.toBeNull();
    expect(validateToursValue({ v: 1, seen: { a: { version: 0 } } })).not.toBeNull();
    expect(
      validateToursValue({ v: 1, seen: { ["x".repeat(65)]: rec(1, "skipped") } }),
    ).not.toBeNull();
  });
});
