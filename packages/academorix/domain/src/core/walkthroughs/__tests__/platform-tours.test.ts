import { describe, expect, it } from "vitest";

import { defineStories } from "../define";
import type { Story } from "../model";
import {
  mergePlatformReleases,
  mergePlatformStories,
  slideWords,
  validatePlatformTour,
  welcomeOverride,
  type PlatformTour,
  type PlatformTourSlide,
} from "../platform-tours";
import type { ReleaseNote } from "../whats-new";

const ctx = { pictures: new Set(["welcome-progress", "venue", "goal"]) };

const slide = (n: number, o: Partial<PlatformTourSlide> = {}): PlatformTourSlide => ({
  key: `s${n}`,
  picture: "venue",
  scene: null,
  spotlight: null,
  text: {
    en: { title: `Title ${n}`, body: `Body ${n}` },
    ar: { title: `عنوان ${n}`, body: `نص ${n}` },
  },
  keys: null,
  cta: null,
  ...o,
});
const tour = (o: Partial<PlatformTour> = {}): PlatformTour => ({
  id: "console.home",
  kind: "story",
  app: "console",
  surface: "home",
  version: 1,
  module: null,
  audience: [],
  order: 10,
  enabled: true,
  href: null,
  release: null,
  slides: [slide(1), slide(2)],
  ...o,
});

describe("validatePlatformTour", () => {
  it("accepts a well-formed story", () => {
    expect(validatePlatformTour(tour(), ctx)).toBeNull();
  });
  it("needs English and Arabic words on every slide", () => {
    const s = slide(1);
    delete (s.text as Record<string, unknown>).ar;
    expect(validatePlatformTour(tour({ slides: [s] }), ctx)).toMatch(/Arabic/);
  });
  it("takes a picture from the brand set only (never a URL or a name with words)", () => {
    expect(
      validatePlatformTour(tour({ slides: [slide(1, { picture: "https://x/y.png" })] }), ctx),
    ).toMatch(/brand set/);
    expect(validatePlatformTour(tour({ slides: [slide(1, { picture: null })] }), ctx)).toBeNull();
  });
  it("limits slides, repeats of a slide key and a story without a surface", () => {
    expect(validatePlatformTour(tour({ slides: [] }), ctx)).toMatch(/at least one/);
    expect(
      validatePlatformTour(
        tour({ slides: Array.from({ length: 6 }, (_, i) => slide(i + 1)) }),
        ctx,
      ),
    ).toMatch(/1–5/);
    expect(validatePlatformTour(tour({ slides: [slide(1), slide(1)] }), ctx)).toMatch(/repeats/);
    expect(validatePlatformTour(tour({ surface: "" }), ctx)).toMatch(/surface/);
  });
  it("checks a spotlight against the anchors when they are given", () => {
    const t = tour({ slides: [slide(1, { spotlight: "header.search" })] });
    expect(validatePlatformTour(t, ctx)).toBeNull();
    expect(validatePlatformTour(t, { ...ctx, anchors: new Set(["header.help"]) })).toMatch(
      /anchor/,
    );
  });
  it("needs a release on What's new and nowhere else", () => {
    expect(validatePlatformTour(tour({ kind: "whats_new", surface: "" }), ctx)).toMatch(/release/);
    const release = { number: 2, version: "1.1.0", date: "2026-11-19" };
    expect(validatePlatformTour(tour({ kind: "whats_new", surface: "", release }), ctx)).toBeNull();
    expect(validatePlatformTour(tour({ release }), ctx)).toMatch(/only What's new/);
  });
  it("checks a CTA's route, action and both labels", () => {
    const label = { en: "Open", ar: "افتح" };
    const ok = tour({
      slides: [
        slide(1, { cta: { id: "go", kind: "route", href: "/people", label, labelKey: null } }),
      ],
    });
    expect(validatePlatformTour(ok, ctx)).toBeNull();
    const bad = tour({
      slides: [
        slide(1, { cta: { id: "go", kind: "route", href: "people", label, labelKey: null } }),
      ],
    });
    expect(validatePlatformTour(bad, ctx)).toMatch(/path/);
  });
  it("refuses a tour link or a CTA route that names another host (//host)", () => {
    expect(validatePlatformTour(tour({ href: "/people" }), ctx)).toBeNull();
    expect(validatePlatformTour(tour({ href: "//evil.example/x" }), ctx)).toMatch(/path/);
    const label = { en: "Open", ar: "افتح" };
    const cta = tour({
      slides: [
        slide(1, {
          cta: { id: "go", kind: "route", href: "//evil.example", label, labelKey: null },
        }),
      ],
    });
    expect(validatePlatformTour(cta, ctx)).toMatch(/path/);
  });
  it("takes optional Russian words and button label, held to the same rules", () => {
    const ru = { title: "Заголовок", body: "Текст" };
    const withRu = (text: object, label: object) =>
      tour({
        slides: [
          slide(1, {
            text: { ...slide(1).text, ...text },
            cta: {
              id: "go",
              kind: "route",
              href: "/people",
              label: label as never,
              labelKey: null,
            },
          }),
        ],
      });
    const label = { en: "Open", ar: "افتح" };
    expect(validatePlatformTour(withRu({ ru }, { ...label, ru: "Открыть" }), ctx)).toBeNull();
    // Left out entirely is fine (the apps fall back); written but empty is not.
    expect(validatePlatformTour(withRu({}, label), ctx)).toBeNull();
    expect(validatePlatformTour(withRu({ ru: { title: "", body: "Текст" } }, label), ctx)).toMatch(
      /\(ru\) title/,
    );
    expect(validatePlatformTour(withRu({ ru }, { ...label, ru: " " }), ctx)).toMatch(
      /CTA label .*\(ru\)/,
    );
    expect(validatePlatformTour(withRu({ ru }, { ...label, RU: "x" }), ctx)).toMatch(
      /unknown language/,
    );
  });
});

type S = "home" | "health";
type R = "owner" | "coach";
const code = defineStories<S, R, "medical", string, string>(
  [
    {
      id: "console.home",
      surface: "home",
      version: 1,
      module: null,
      audience: [],
      slides: [{ title: "story.home.s1.title", body: "story.home.s1.body", illustration: "home" }],
    },
    {
      id: "console.health",
      surface: "health",
      version: 1,
      module: "medical",
      audience: ["owner"],
      slides: [
        { title: "story.health.s1.title", body: "story.health.s1.body", illustration: "health" },
      ],
    },
  ] satisfies Story<S, R, "medical", string, string>[],
  { roleOrder: ["owner", "coach"], routes: { home: "/", health: "/health" } },
);
const opts = (locale = "en") => ({
  roleOrder: ["owner", "coach"] as const,
  routes: { home: "/", health: "/health" } as Record<S, string>,
  locale,
  app: "console" as const,
});

describe("mergePlatformStories", () => {
  it("returns the code catalogue when there are no records (the fallback)", () => {
    expect(mergePlatformStories(code, undefined, opts())).toBe(code);
    expect(mergePlatformStories(code, [], opts())).toBe(code);
  });
  it("replaces a code story by its record, with one picture per slide", () => {
    const merged = mergePlatformStories(code, [tour()], opts());
    const s = merged.get("console.home")!;
    expect(s.slides.map((x) => x.picture)).toEqual(["venue", "venue"]);
    expect(s.slides[0]!.text).toEqual({ title: "Title 1", body: "Body 1" });
    expect(merged.get("console.health")).toBe(code.get("console.health"));
  });
  it("uses the Arabic words for ar, and a slide's code keys in a language the record lacks", () => {
    const keyed = tour({
      slides: [slide(1, { keys: { title: "story.home.s1.title", body: "story.home.s1.body" } })],
    });
    const ar = mergePlatformStories(code, [keyed], opts("ar")).get("console.home")!;
    expect(ar.slides[0]!.text?.title).toBe("عنوان 1");
    const fr = mergePlatformStories(code, [keyed], opts("fr")).get("console.home")!;
    expect(fr.slides[0]!.text).toBeUndefined();
    expect(fr.slides[0]!.title).toBe("story.home.s1.title");
    // No keys: English is the fallback language.
    const plain = mergePlatformStories(code, [tour()], opts("fr")).get("console.home")!;
    expect(plain.slides[0]!.text?.title).toBe("Title 1");
  });
  it("hides a story whose record is off and adds a record the code lacks", () => {
    const off = mergePlatformStories(code, [tour({ enabled: false })], opts());
    expect(off.get("console.home")).toBeUndefined();
    // As the server sends it: switched off, no words.
    const served = mergePlatformStories(code, [tour({ enabled: false, slides: [] })], opts());
    expect(served.get("console.home")).toBeUndefined();
    expect(served.get("console.health")).toBe(code.get("console.health"));
    const added = mergePlatformStories(
      code,
      [tour({ id: "console.home.extra", audience: ["coach"] })],
      opts(),
    );
    expect(added.get("console.home.extra")).toBeDefined();
    expect(added.get("console.home")).toBe(code.get("console.home"));
  });
  it("ignores a record that does not fit the app (unknown surface, role or route) and keeps the code story", () => {
    const badSurface = mergePlatformStories(code, [tour({ surface: "nowhere" })], opts());
    expect(badSurface.get("console.home")).toBe(code.get("console.home"));
    const badRole = mergePlatformStories(code, [tour({ audience: ["janitor"] })], opts());
    expect(badRole.get("console.home")).toBe(code.get("console.home"));
    const only = mergePlatformStories(
      code,
      [tour({ id: "console.new", surface: "nowhere" })],
      opts(),
    );
    expect(only.get("console.new")).toBeUndefined();
  });
  it("leaves another app's records alone", () => {
    const mobile = tour({ app: "mobile" });
    expect(mergePlatformStories(code, [mobile], opts())).toBe(code);
  });
  it("slideWords prefers the record's words and otherwise translates the key", () => {
    const t = (k: string) => `T(${k})`;
    expect(slideWords({ title: "k1", body: "k2" }, t)).toEqual({ title: "T(k1)", body: "T(k2)" });
    expect(slideWords({ title: "k1", body: "k2", text: { title: "A", body: "B" } }, t)).toEqual({
      title: "A",
      body: "B",
    });
  });
});

describe("mergePlatformReleases and welcomeOverride", () => {
  const notes: ReleaseNote[] = [
    {
      release: 1,
      version: "1.0.0",
      date: "2026-10-19",
      items: {
        console: [{ title: "a.title", body: "a.body" }],
        mobile: [{ title: "m.title", body: "m.body" }],
      },
    },
  ];
  const rel = (o: Partial<PlatformTour> = {}) =>
    tour({
      id: "whats-new.console.1",
      kind: "whats_new",
      surface: "",
      release: { number: 1, version: "1.0.0", date: "2026-10-19" },
      ...o,
    });

  it("keeps the code's notes without a record", () => {
    expect(mergePlatformReleases(notes, [], { app: "console", locale: "en" })).toBe(notes);
  });
  it("replaces one app's highlights for a release, hides them when off, adds a new release", () => {
    const r = mergePlatformReleases(notes, [rel()], { app: "console", locale: "en" });
    expect(r[0]!.items.console.map((i) => i.text?.title)).toEqual(["Title 1", "Title 2"]);
    expect(r[0]!.items.mobile).toEqual(notes[0]!.items.mobile);
    const off = mergePlatformReleases(notes, [rel({ enabled: false })], {
      app: "console",
      locale: "en",
    });
    expect(off[0]!.items.console).toEqual([]);
    // As the server sends it: switched off, no words.
    const served = mergePlatformReleases(notes, [rel({ enabled: false, slides: [] })], {
      app: "console",
      locale: "en",
    });
    expect(served[0]!.items.console).toEqual([]);
    expect(served[0]!.items.mobile).toEqual(notes[0]!.items.mobile);
    // An enabled record with no slides is not a record (the code's notes stay).
    expect(
      mergePlatformReleases(notes, [rel({ slides: [] })], { app: "console", locale: "en" }),
    ).toBe(notes);
    // A switched-off release the code lacks adds nothing.
    expect(
      mergePlatformReleases(
        notes,
        [
          rel({
            id: "whats-new.console.2",
            enabled: false,
            slides: [],
            release: { number: 2, version: "1.1.0", date: "2026-11-19" },
          }),
        ],
        { app: "console", locale: "en" },
      ).map((n) => n.release),
    ).toEqual([1]);
    const next = mergePlatformReleases(
      notes,
      [
        rel({
          id: "whats-new.console.2",
          release: { number: 2, version: "1.1.0", date: "2026-11-19" },
        }),
      ],
      { app: "console", locale: "en" },
    );
    expect(next.map((n) => n.release)).toEqual([1, 2]);
  });
  it("welcomeOverride reads the record's steps and words, or null without a record", () => {
    expect(welcomeOverride([], { app: "console", locale: "en" })).toBeNull();
    const w = welcomeOverride(
      [
        tour({
          id: "welcome.console",
          kind: "welcome",
          surface: "",
          slides: [slide(1, { key: "search" })],
        }),
      ],
      { app: "console", locale: "ar" },
    );
    expect(w?.enabled).toBe(true);
    expect(w?.steps).toEqual(["search"]);
    expect(w?.words.get("search")?.title).toBe("عنوان 1");
  });
  it("welcomeOverride of a switched-off record as served (no slides) switches the tour off", () => {
    const w = welcomeOverride(
      [tour({ id: "welcome.console", kind: "welcome", surface: "", enabled: false, slides: [] })],
      { app: "console", locale: "en" },
    );
    expect(w?.enabled).toBe(false);
    expect(w?.steps).toEqual([]);
  });
});
