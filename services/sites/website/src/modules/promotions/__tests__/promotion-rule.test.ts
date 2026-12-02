import { describe, expect, it } from "vitest";

import {
  TRANSITIONS,
  cleanTargets,
  copyProblems,
  findClashes,
  hrefProblem,
  isLive,
  linksToPath,
  missingLocales,
  normalizePath,
  pickForPath,
  resolveText,
  shownState,
  submitProblems,
  targetMatches,
  targetsOverlap,
  type RankedPromotion,
  type Targets,
} from "../functions/promotion-rule.function";

/*
 * Promotions, the pure rules: paths and targets, time windows, the one-live-bar rule, clash
 * reporting, placeholder resolution with and without a number, and what a draft needs to be submitted.
 */

const T0 = new Date("2026-12-01T00:00:00Z");
const at = (d: string) => new Date(`${d}T00:00:00Z`);
const all: Targets = { mode: "all", groups: [], paths: [], excludePaths: [] };

const promo = (over: Partial<RankedPromotion> & { id: string }): RankedPromotion => ({
  key: over.id,
  kind: "announcement_bar",
  state: "approved",
  priority: 100,
  startsAt: at("2026-11-01"),
  endsAt: null,
  supersededAt: null,
  targets: all,
  ...over,
});

describe("paths", () => {
  it("normalises to the page: no query, hash, locale prefix or trailing slash", () => {
    expect(normalizePath("/ar/pricing/?x=1#top")).toBe("/pricing");
    expect(normalizePath("/en")).toBe("/");
    expect(normalizePath("/RU/Product/Shop/")).toBe("/product/shop");
    expect(normalizePath("//a//b")).toBe("/a/b");
    expect(normalizePath("pricing")).toBeNull();
    expect(normalizePath("/a b")).toBeNull();
    expect(normalizePath(`/${"x".repeat(300)}`)).toBeNull();
  });

  it("matches all / path groups / explicit paths, minus exclusions", () => {
    expect(targetMatches(all, "/anything")).toBe(true);
    expect(targetMatches({ ...all, excludePaths: ["/pricing"] }, "/pricing")).toBe(false);
    const groups: Targets = {
      mode: "groups",
      groups: ["/product"],
      paths: [],
      excludePaths: ["/product/shop"],
    };
    expect(targetMatches(groups, "/product")).toBe(true);
    expect(targetMatches(groups, "/product/staff")).toBe(true);
    expect(targetMatches(groups, "/productivity")).toBe(false);
    expect(targetMatches(groups, "/product/shop")).toBe(false);
    const paths: Targets = { mode: "paths", groups: [], paths: ["/"], excludePaths: [] };
    expect(targetMatches(paths, "/")).toBe(true);
    expect(targetMatches(paths, "/pricing")).toBe(false);
  });

  it("two target sets overlap when one page can match both", () => {
    const product: Targets = { mode: "groups", groups: ["/product"], paths: [], excludePaths: [] };
    const sports: Targets = { mode: "groups", groups: ["/sports"], paths: [], excludePaths: [] };
    expect(targetsOverlap(all, product)).toBe(true);
    expect(targetsOverlap(product, sports)).toBe(false);
    expect(
      targetsOverlap(product, {
        mode: "paths",
        groups: [],
        paths: ["/product/shop"],
        excludePaths: [],
      }),
    ).toBe(true);
    expect(
      targetsOverlap(product, { mode: "paths", groups: [], paths: ["/pricing"], excludePaths: [] }),
    ).toBe(false);
  });

  it("cleans targets and names the problems", () => {
    expect(
      cleanTargets({
        mode: "paths",
        paths: ["/Pricing/", "/pricing", "/ar/"],
        groups: [],
        excludePaths: [],
      }),
    ).toEqual({
      targets: { mode: "paths", groups: [], paths: ["/pricing", "/"], excludePaths: [] },
    });
    expect("problems" in cleanTargets({ mode: "paths", paths: [] })).toBe(true);
    expect("problems" in cleanTargets({ mode: "groups", groups: ["/"] })).toBe(true);
    expect("problems" in cleanTargets({ mode: "maybe" })).toBe(true);
    expect("problems" in cleanTargets({ mode: "all", excludePaths: ["nope"] })).toBe(true);
  });
});

describe("time windows", () => {
  it("scheduled before the start, live inside, ended after the end", () => {
    const p = promo({ id: "a", startsAt: at("2026-12-10"), endsAt: at("2026-12-20") });
    expect(shownState(p, T0)).toBe("scheduled");
    expect(shownState(p, at("2026-12-10"))).toBe("live");
    expect(shownState(p, at("2026-12-19"))).toBe("live");
    expect(shownState(p, at("2026-12-20"))).toBe("ended");
  });

  it("only an approved promotion is ever live; other stored states show as they are", () => {
    for (const state of ["draft", "submitted", "rejected", "paused", "ended"] as const)
      expect(shownState(promo({ id: "a", state }), T0)).toBe(state);
    expect(isLive(promo({ id: "a", state: "paused" }), T0)).toBe(false);
  });

  it("no start date means scheduled, never live by accident", () => {
    expect(shownState(promo({ id: "a", startsAt: null }), T0)).toBe("scheduled");
  });

  it("a newer revision taking over ends the old one at that moment", () => {
    const old = promo({ id: "a", supersededAt: at("2026-12-05"), endsAt: at("2027-01-01") });
    expect(shownState(old, at("2026-12-04"))).toBe("live");
    expect(shownState(old, at("2026-12-05"))).toBe("ended");
  });
});

describe("one announcement bar per path", () => {
  const lo = promo({ id: "lo", priority: 10 });
  const hi = promo({ id: "hi", priority: 90 });
  const callout = promo({ id: "co", kind: "pricing_callout", priority: 1 });

  it("the highest priority wins; callouts and banners are not bars", () => {
    const shown = pickForPath([lo, hi, callout], "/pricing", T0);
    expect(shown.map((r) => r.id)).toEqual(["hi", "co"]);
  });

  it("an equal priority goes to the later start, then the key", () => {
    const early = promo({ id: "early", startsAt: at("2026-11-01") });
    const late = promo({ id: "late", startsAt: at("2026-11-20") });
    expect(pickForPath([early, late], "/", T0).map((r) => r.id)).toEqual(["late"]);
    const a = promo({ id: "a" });
    const b = promo({ id: "b" });
    expect(pickForPath([b, a], "/", T0).map((r) => r.id)).toEqual(["a"]);
  });

  it("targets decide who can win on a page", () => {
    const onlyHome = promo({
      id: "home",
      priority: 99,
      targets: { mode: "paths", groups: [], paths: ["/"], excludePaths: [] },
    });
    expect(pickForPath([lo, onlyHome], "/", T0).map((r) => r.id)).toEqual(["home"]);
    expect(pickForPath([lo, onlyHome], "/pricing", T0).map((r) => r.id)).toEqual(["lo"]);
  });

  it("a bar's own link target is not a page it shows on", () => {
    expect(linksToPath("/founding", "/founding")).toBe(true);
    expect(linksToPath("/ar/founding/", "/founding")).toBe(true);
    expect(linksToPath("/ru/founding?x=1#places", "/founding")).toBe(true);
    expect(linksToPath("/founding", "/")).toBe(false);
    expect(linksToPath("/founding", "/pricing")).toBe(false);
    expect(linksToPath("https://academorix.com/founding", "/founding")).toBe(false);
  });

  it("not-yet-live, paused and ended ones never show", () => {
    const rows = [
      promo({ id: "future", startsAt: at("2027-01-01"), priority: 999 }),
      promo({ id: "paused", state: "paused", priority: 998 }),
      promo({ id: "over", endsAt: at("2026-11-30"), priority: 997 }),
      lo,
    ];
    expect(pickForPath(rows, "/", T0).map((r) => r.id)).toEqual(["lo"]);
  });

  it("reports clashes: overlapping window and overlapping targets, winner first", () => {
    const clashes = findClashes([lo, hi, callout], T0);
    expect(clashes).toEqual([{ winnerId: "hi", loserIds: ["lo"] }]);
  });

  it("no clash for disjoint windows or disjoint targets", () => {
    const first = promo({ id: "first", endsAt: at("2026-12-10") });
    const second = promo({ id: "second", startsAt: at("2026-12-10") });
    expect(findClashes([first, second], T0)).toEqual([]);
    const a = promo({
      id: "a",
      targets: { mode: "groups", groups: ["/product"], paths: [], excludePaths: [] },
    });
    const b = promo({
      id: "b",
      targets: { mode: "groups", groups: ["/sports"], paths: [], excludePaths: [] },
    });
    expect(findClashes([a, b], T0)).toEqual([]);
  });

  it("an ended or unapproved bar is not a clash", () => {
    expect(
      findClashes(
        [
          hi,
          promo({ id: "draft", state: "draft" }),
          promo({ id: "gone", endsAt: at("2026-11-02") }),
        ],
        T0,
      ),
    ).toEqual([]);
  });
});

describe("placeholders", () => {
  const values = { price: "AED 449.00", months: "12", placesLeft: "7", plan: "Pro" };

  it("fills every token", () => {
    expect(
      resolveText("{plan} at {price} for {months} months. {placesLeft} places left.", values),
    ).toBe("Pro at AED 449.00 for 12 months. 7 places left.");
  });

  it("with no places left the sentence holding it is dropped, never a made-up number", () => {
    const { placesLeft: _omit, ...without } = values;
    void _omit;
    expect(
      resolveText("{plan} at {price} for {months} months. {placesLeft} places left.", without),
    ).toBe("Pro at AED 449.00 for 12 months.");
  });

  it("a text that is only the missing number resolves to nothing (the promotion is not shown)", () => {
    expect(resolveText("{placesLeft} places left.", {})).toBeNull();
  });

  it("splits Arabic sentences too", () => {
    expect(resolveText("السعر {price} شهرياً. بقي {placesLeft} مقاعد.", { price: "٤٤٩٫٠٠" })).toBe(
      "السعر ٤٤٩٫٠٠ شهرياً.",
    );
  });
});

describe("validation", () => {
  const en = {
    tag: "Founding",
    text: "Hello {price}",
    linkLabel: "See",
    dismissLabel: "Dismiss",
    ariaLabel: "Announcement",
  };

  it("copy: unknown placeholders, over-long fields and {placesLeft} without its source are named", () => {
    expect(copyProblems({ en }, "none", ["en"])).toEqual([]);
    expect(copyProblems({ en: { ...en, text: "{nope}" } }, "none", ["en"]).join()).toContain(
      "not a placeholder",
    );
    expect(
      copyProblems({ en: { ...en, text: "{placesLeft} left" } }, "none", ["en"]).join(),
    ).toContain("founding_places_left");
    expect(
      copyProblems({ en: { ...en, text: "{placesLeft} left" } }, "founding_places_left", ["en"]),
    ).toEqual([]);
    expect(copyProblems({ en: { ...en, tag: "x".repeat(40) } }, "none", ["en"]).join()).toContain(
      "at most 24",
    );
  });

  it("copy: English is required to submit; a started language must be complete", () => {
    expect(copyProblems({}, "none", ["en"])).toContain("en: words are required");
    expect(copyProblems({ en, ar: { text: "مرحبا" } }, "none", ["en"]).join()).toContain(
      "ar.tag is required",
    );
    expect(copyProblems({ en }, "none", ["en"])).toEqual([]);
    expect(missingLocales({ en })).toEqual(["ar", "ru"]);
  });

  it("links are a path on the site or an https address", () => {
    expect(hrefProblem("/founding")).toBeNull();
    expect(hrefProblem("https://academorix.com/founding")).toBeNull();
    expect(hrefProblem("//evil.example")).not.toBeNull();
    expect(hrefProblem("http://academorix.com")).not.toBeNull();
    expect(hrefProblem("javascript:alert(1)")).not.toBeNull();
    expect(hrefProblem("")).not.toBeNull();
  });

  it("a draft needs words, a link and a start before it can be submitted", () => {
    const ok = {
      copy: { en },
      liveSource: "none" as const,
      linkHref: "/founding",
      startsAt: at("2026-12-01"),
      endsAt: null,
    };
    expect(submitProblems(ok)).toEqual([]);
    expect(submitProblems({ ...ok, startsAt: null })).toContain("a start date is required");
    expect(submitProblems({ ...ok, endsAt: at("2026-11-01") })).toContain(
      "the end must be after the start",
    );
    expect(submitProblems({ ...ok, copy: {} }).length).toBeGreaterThan(0);
  });
});

describe("the state machine", () => {
  it("allows only the documented moves", () => {
    expect(TRANSITIONS.submit).toEqual({ from: ["draft"], to: "submitted" });
    expect(TRANSITIONS.approve).toEqual({ from: ["submitted"], to: "approved" });
    expect(TRANSITIONS.reject).toEqual({ from: ["submitted"], to: "rejected" });
    expect(TRANSITIONS.pause).toEqual({ from: ["approved"], to: "paused" });
    expect(TRANSITIONS.resume).toEqual({ from: ["paused"], to: "approved" });
    expect(TRANSITIONS.end).toEqual({ from: ["approved", "paused"], to: "ended" });
  });
});
