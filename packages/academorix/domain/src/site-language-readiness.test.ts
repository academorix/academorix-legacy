import { describe, expect, it } from "vitest";

import { emptySite } from "./site";
import { emptySiteV2 } from "./site-v2";
import { siteLanguageReadiness, siteDocumentTexts } from "./site-language-readiness";
import { siteV2Problems, upgradeSite, type SiteDocumentV2 } from "./site-v2";

const base = (): SiteDocumentV2 => {
  const doc = upgradeSite(emptySite("Elite", "en"));
  doc.locales = ["en", "ar", "hi"];
  doc.pages[0]!.title = { en: "Home", ar: "الرئيسية" };
  doc.pages[0]!.sections = [
    {
      id: "hero",
      kind: "hero",
      title: { en: "Play here", ar: "العب هنا", hi: "यहाँ खेलें" },
      subtitle: { en: "Football for ages 5 to 16" },
    },
  ];
  doc.seo = { title: { en: "Elite", ar: "النخبة" } };
  return doc;
};

describe("publish readiness per language", () => {
  it("finds every text that has words in the default language, with its path", () => {
    const texts = siteDocumentTexts(base());
    expect(texts.map((t) => t.path)).toEqual([
      "pages.p0.title",
      "pages.p0.sections.hero.title",
      "pages.p0.sections.hero.subtitle",
      "seo.title",
    ]);
  });

  it("counts what each language has, default first, and lists what is missing", () => {
    const r = siteLanguageReadiness(base());
    expect(r.map((x) => x.locale)).toEqual(["en", "ar", "hi"]);
    expect(r[0]).toMatchObject({
      isDefault: true,
      total: 4,
      present: 4,
      percent: 100,
      ready: true,
    });
    expect(r[1]).toMatchObject({ locale: "ar", present: 3, percent: 75, ready: false });
    expect(r[1]!.missing).toEqual(["pages.p0.sections.hero.subtitle"]);
    expect(r[2]).toMatchObject({ locale: "hi", present: 1, percent: 25, ready: false });
    expect(r[2]!.missing).toHaveLength(3);
  });

  it("does not count the names of chosen records, which are written where the record is kept", () => {
    const doc = base();
    const hero = doc.pages[0]!.sections[0]!;
    doc.pages[0]!.sections = [
      hero,
      {
        id: "progs",
        kind: "programmes",
        title: { en: "Programmes", ar: "البرامج", hi: "प्रोग्राम" },
        items: [{ ref: "tea_aaaaaa", label: { en: "Boys U10", ar: "أولاد" } }],
      } as never,
    ];
    expect(siteDocumentTexts(doc).map((t) => t.path)).not.toContain(
      "pages.p0.sections.progs.items.0.label",
    );
  });

  it("marks the Beta languages and whether the academy confirmed them once", () => {
    const doc = base();
    expect(siteLanguageReadiness(doc).map((x) => [x.locale, x.beta, x.betaConfirmed])).toEqual([
      ["en", false, true],
      ["ar", false, true],
      ["hi", true, false],
    ]);
    doc.betaConfirmed = ["hi"];
    expect(siteLanguageReadiness(doc)[2]!.betaConfirmed).toBe(true);
    expect(siteV2Problems(doc, { complete: false })).toEqual([]);
  });

  it("a language with every text is ready, and the confirmation is checked for shape", () => {
    const doc = base();
    doc.pages[0]!.title.hi = "मुखपृष्ठ";
    const hero = doc.pages[0]!.sections[0]!;
    if (hero.kind !== "hero") throw new Error("hero");
    hero.subtitle!.hi = "५ से १६";
    doc.seo.title!.hi = "एलीट";
    expect(siteLanguageReadiness(doc)[2]).toMatchObject({ ready: true, percent: 100, missing: [] });
    doc.betaConfirmed = ["xx" as never];
    expect(siteV2Problems(doc, { complete: false }).join()).toMatch(/betaConfirmed: xx/);
  });

  it("a document with no default text is ready in every language", () => {
    const doc = upgradeSite(emptySite("", "en"));
    doc.locales = ["en", "fr"];
    doc.pages[0]!.title = {};
    doc.pages[0]!.sections = [];
    doc.seo = {};
    expect(siteLanguageReadiness(doc)[1]).toMatchObject({ total: 0, percent: 100, ready: true });
  });
});

describe("a new site in any of the fifteen languages", () => {
  it("starts with one home page titled with the academy's name in that language", () => {
    const doc = emptySiteV2("Dunes", "hi");
    expect(doc.defaultLocale).toBe("hi");
    expect(doc.locales).toEqual(["hi"]);
    expect(doc.pages[0]!.title).toEqual({ hi: "Dunes" });
    expect(doc.seo.title).toEqual({ hi: "Dunes" });
    expect(siteV2Problems(doc, { complete: true })).toEqual([]);
    expect(emptySiteV2("Dunes").defaultLocale).toBe("en");
  });
});
