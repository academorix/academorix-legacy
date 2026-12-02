import { describe, expect, it } from "vitest";

import { siteV2Problems } from "../site-v2";
import {
  STARTER_LAYOUTS,
  STARTER_WORD_NAMES,
  buildStarterDocument,
  starterOffered,
  starterReadiness,
  starterReady,
  starterSectionKinds,
  suggestLayout,
  type StarterInput,
  type StarterWords,
} from "../site-templates";

const words = Object.fromEntries(
  STARTER_WORD_NAMES.map((n) => [n, { en: `${n} en`, ar: `${n} ar`, ru: `${n} ru` }]),
) as StarterWords;

const input = (over: Partial<StarterInput> = {}): StarterInput => ({
  defaultLocale: "en",
  locales: ["en", "ar", "ru"],
  preset: "bold",
  mode: "system",
  headline: "Train with us",
  eyebrow: { en: "Football" },
  branchRefs: ["scp_aaaaaa", "scp_bbbbbb", "not a ref"],
  email: "hello@example.test",
  phone: "+971 4 555 0100",
  fees: true,
  ...over,
});

describe("buildStarterDocument", () => {
  it("every layout passes the draft check, in one and in three languages", () => {
    for (const layout of STARTER_LAYOUTS)
      for (const locales of [["en"], ["en", "ar", "ru"]] as const) {
        const doc = buildStarterDocument(layout, words, input({ locales }));
        expect(siteV2Problems(doc, { complete: false }), `${layout} ${locales}`).toEqual([]);
        expect(doc.locales).toEqual([...locales]);
      }
  });

  it("puts words only in the site's languages and never says 'free'", () => {
    const doc = buildStarterDocument("one", words, input({ locales: ["en", "ru"] }));
    const text = JSON.stringify(doc);
    expect(text).not.toContain(' ar"');
    expect(text).toContain("trial ru");
    expect(doc.header?.button?.label).toEqual({ en: "trial en", ru: "trial ru" });
  });

  it("gives each branch a page only for two or more, and fees a page only when allowed", () => {
    const one = buildStarterDocument("full", words, input({ branchRefs: ["scp_aaaaaa"] }));
    expect(one.pages.some((p) => p.path === "/branches")).toBe(false);
    const two = buildStarterDocument("full", words, input());
    expect(two.pages.some((p) => p.path === "/branches")).toBe(true);
    expect(two.pages.some((p) => p.path === "/fees")).toBe(true);
    const noFees = buildStarterDocument("full", words, input({ fees: false }));
    expect(noFees.pages.some((p) => p.path === "/fees")).toBe(false);
  });

  it("the four policy pages are there and the header has at most eight links", () => {
    for (const layout of STARTER_LAYOUTS) {
      const doc = buildStarterDocument(layout, words, input());
      for (const path of ["/privacy", "/terms", "/refunds", "/safeguarding"])
        expect(doc.pages.some((p) => p.path === path)).toBe(true);
      expect(doc.header!.links!.length).toBeLessThanOrEqual(8);
    }
  });

  it("is deterministic", () => {
    expect(buildStarterDocument("sports", words, input())).toEqual(
      buildStarterDocument("sports", words, input()),
    );
  });
});

describe("the card's facts", () => {
  it("suggests from the academy's shape and offers templates that fit", () => {
    expect(suggestLayout({ branches: 3, sports: 1 })).toBe("branches");
    expect(suggestLayout({ branches: 1, sports: 3 })).toBe("sports");
    expect(suggestLayout({ branches: 1, sports: 1 })).toBe("one");
    expect(starterOffered({ what: "branches", min: 2 }, { branches: 1, sports: 9 })).toBe(false);
    expect(starterOffered(null, { branches: 0, sports: 0 })).toBe(true);
  });

  it("lists the section kinds a layout includes, hero first", () => {
    for (const l of STARTER_LAYOUTS) expect(starterSectionKinds(l)[0]).toBe("hero");
    expect(starterSectionKinds("full")).toContain("coaches");
    expect(starterSectionKinds("one")).not.toContain("coaches");
  });

  it("readiness is per language and a template is ready only when nothing is missing", () => {
    const texts = {
      name: { en: "A", ar: "ا", ru: "Я" },
      description: { en: "d", ar: "و", ru: "о" },
      words,
    };
    const ok = starterReadiness(texts);
    expect(ok.percent.en).toBe(100);
    expect(ok.percent.ar).toBe(100);
    expect(ok.percent.ru).toBe(100);
    // The twelve other languages are optional: nothing written is 0 percent and does not block.
    expect(ok.percent.hi).toBe(0);
    expect(Object.keys(ok.percent)).toHaveLength(15);
    expect(starterReady(ok)).toBe(true);
    const gap = starterReadiness({
      ...texts,
      words: { ...words, home: { en: "Home", ar: "الرئيسية" } },
    });
    expect(gap.gaps.ru).toEqual(["home"]);
    expect(gap.percent.ru).toBeLessThan(100);
    expect(gap.percent.en).toBe(100);
    expect(starterReady(gap)).toBe(false);
    // A complete optional language counts, an incomplete one is only shown as a percentage.
    const hi = starterReadiness({
      ...texts,
      name: { ...texts.name, hi: "ए" },
    });
    expect(hi.percent.hi).toBeGreaterThan(0);
    expect(hi.percent.hi).toBeLessThan(100);
    expect(starterReady(hi)).toBe(true);
  });
});
