import { describe, expect, it } from "vitest";

import {
  SITE_TEMPLATE_COLOURS,
  SITE_TEMPLATE_DEFAULT_COLOURS,
  TEMPLATE_EXPORT_FORMAT,
  TEMPLATE_EXPORT_MAX_BYTES,
  documentPictures,
  parseTemplateExport,
  parseTemplateExportText,
  templateChanges,
  templateChecksPass,
  templatePublishChecks,
  templateStartingSite,
  undescribedPictures,
  type TemplateVersionFacts,
} from "../site-template-ops";
import { STARTER_LAYOUTS, STARTER_WORD_NAMES, type StarterWords } from "../site-templates";

const words = (over: Partial<Record<string, Record<string, string>>> = {}): Partial<StarterWords> =>
  Object.fromEntries(
    STARTER_WORD_NAMES.map((n) => [n, over[n] ?? { en: `${n} en`, ar: `${n} ar`, ru: `${n} ru` }]),
  ) as Partial<StarterWords>;

const facts = (over: Partial<TemplateVersionFacts> = {}): TemplateVersionFacts => ({
  name: { en: "One page", ar: "صفحة واحدة", ru: "Одна страница" },
  description: { en: "Everything on Home.", ar: "كل شيء", ru: "Всё на главной." },
  suits: ["any"],
  layout: "one",
  needs: null,
  colour: "green",
  words: words(),
  ...over,
});

describe("template colours", () => {
  it("every layout has a default colour from the list", () => {
    for (const l of STARTER_LAYOUTS)
      expect(SITE_TEMPLATE_COLOURS).toContain(SITE_TEMPLATE_DEFAULT_COLOURS[l]);
  });
});

describe("templateChanges", () => {
  it("is empty without a live version and when nothing differs", () => {
    expect(templateChanges(facts(), null)).toEqual([]);
    expect(templateChanges(facts(), facts())).toEqual([]);
  });

  it("names the changed, added and updated parts", () => {
    const live = facts();
    const draft = facts({
      layout: "full",
      suits: ["any", "swimming"],
      colour: "blue",
      needs: { what: "sports", min: 3 },
      name: { en: "One page v2", ar: "صفحة واحدة", ru: "Одна страница" },
      words: words({
        trial: { en: "Book", ar: "احجز", ru: "Запись" },
        news: { en: "News", ar: "x", ru: "y" },
      }),
    });
    const changes = templateChanges(draft, live);
    expect(changes.find((c) => c.what === "layout")).toMatchObject({ kind: "changed" });
    expect(changes.filter((c) => c.what === "section").length).toBeGreaterThan(0);
    expect(changes.find((c) => c.what === "suits")).toEqual({
      kind: "added",
      what: "suits",
      names: ["swimming"],
    });
    expect(changes.find((c) => c.what === "colour")).toBeTruthy();
    expect(changes.find((c) => c.what === "needs")).toBeTruthy();
    expect(changes.find((c) => c.what === "name")).toEqual({
      kind: "updated",
      what: "name",
      locales: ["en"],
    });
    expect(changes.find((c) => c.what === "words")).toEqual({
      kind: "updated",
      what: "words",
      locales: ["en", "ar", "ru"],
      count: 2,
    });
  });

  it("a removed sport is a change, whitespace is not", () => {
    const live = facts({ suits: ["any", "swimming"] });
    const draft = facts({
      suits: ["any"],
      name: { en: " One page ", ar: "صفحة واحدة", ru: "Одна страница" },
    });
    const changes = templateChanges(draft, live);
    expect(changes).toEqual([{ kind: "changed", what: "suits", names: ["swimming"] }]);
  });
});

describe("templatePublishChecks", () => {
  it("passes a complete version", () => {
    const checks = templatePublishChecks(facts());
    expect(checks.map((c) => c.check)).toEqual([
      ...Array.from({ length: 15 }, () => "language_ready"),
      "limits",
      "pictures_described",
      "preview",
    ]);
    expect(templateChecksPass(checks)).toBe(true);
    // English, Arabic and Russian are required; the other twelve only show what they lack.
    const ready = checks.filter((c) => c.check === "language_ready");
    expect(
      ready.filter((c) => c.check === "language_ready" && !c.optional).map((c) => c.locale),
    ).toEqual(["en", "ar", "ru"]);
    expect(
      ready.filter((c) => c.ok).map((c) => (c.check === "language_ready" ? c.locale : "")),
    ).toEqual(["en", "ar", "ru"]);
  });

  it("a gap in an optional language never stops publishing, a gap in Russian does", () => {
    const f = facts();
    const partial = facts({ name: { ...f.name, hi: "हिन्दी" } });
    expect(templateChecksPass(templatePublishChecks(partial))).toBe(true);
    const noRu = facts({ name: { en: f.name.en, ar: f.name.ar } });
    expect(templateChecksPass(templatePublishChecks(noRu))).toBe(false);
  });

  it("every layout builds a starting site that passes the safety check and has a Home page", () => {
    for (const layout of STARTER_LAYOUTS) {
      const checks = templatePublishChecks(facts({ layout }));
      expect(
        checks.find((c) => c.check === "preview"),
        layout,
      ).toEqual({
        check: "preview",
        ok: true,
        problems: [],
      });
      expect(templateStartingSite(facts({ layout })).pages.some((p) => p.path === "/")).toBe(true);
    }
  });

  it("a picture without a description in a language fails, naming the section and the language", () => {
    const site = templateStartingSite(facts());
    const home = site.pages.find((p) => p.path === "/")!;
    const hero = home.sections.find((s) => s.kind === "hero");
    if (hero?.kind !== "hero") throw new Error("no hero");
    hero.image = {
      key: "img_aaaaaaaa1",
      alt: { en: "Children on a pitch", ru: "Дети" },
      people: "none",
    };
    expect(documentPictures(site)).toEqual([{ section: "hero", image: hero.image }]);
    expect(undescribedPictures(site)).toEqual([{ section: "hero", locale: "ar" }]);
    expect(undescribedPictures(site, ["en", "ru"])).toEqual([]);
    expect(undescribedPictures(templateStartingSite(facts()))).toEqual([]);
  });

  it("counts what a language lacks, words apart from the name and description", () => {
    const w = words();
    delete w.trial!.ru;
    delete w.home!.ru;
    const checks = templatePublishChecks(facts({ words: w, description: { en: "x", ar: "y" } }));
    const ru = checks.find((c) => c.check === "language_ready" && c.locale === "ru");
    expect(ru).toMatchObject({ ok: false, missingWords: 2, missingTitles: 1 });
    expect(templateChecksPass(checks)).toBe(false);
  });

  it("a text over its limit fails the limits check and names it", () => {
    const checks = templatePublishChecks(
      facts({ words: words({ trial: { en: "x".repeat(200), ar: "a", ru: "b" } }) }),
    );
    expect(checks.find((c) => c.check === "limits")).toEqual({
      check: "limits",
      ok: false,
      names: ["trial"],
    });
  });
});

describe("parseTemplateExport", () => {
  const file = {
    format: TEMPLATE_EXPORT_FORMAT,
    formatVersion: 1,
    name: { en: "Swim school", ar: "مدرسة سباحة" },
    description: { en: "Levels and lanes." },
    suits: ["swimming"],
    layout: "sports",
    needs: { what: "sports", min: 2 },
    colour: "teal",
    words: { trial: { en: "Book a trial", ar: "احجز", ru: "Запись" } },
  };

  it("reads a good file and keeps nothing else", () => {
    const r = parseTemplateExport({ ...file, extra: 1 });
    expect(r.ok).toBe(true);
    const good = r.ok ? r.file : null;
    expect(good?.colour).toBe("teal");
    expect(good?.words.trial?.ru).toBe("Запись");
    expect(good !== null && "extra" in good).toBe(false);
  });

  it("defaults the colour and the suits", () => {
    const r = parseTemplateExport({ ...file, colour: undefined, suits: undefined });
    expect(r.ok && r.file.colour).toBe("green");
    expect(r.ok && r.file.suits).toEqual(["any"]);
  });

  it.each([
    [{ ...file, format: "other" }, "wrong_format"],
    [{ ...file, formatVersion: 2 }, "newer_format"],
    [{ ...file, name: { ar: "x" } }, "name_missing"],
    [{ ...file, layout: "grid" }, "layout_unknown"],
    [{ ...file, suits: ["Swimming!"] }, "suits_invalid"],
    [{ ...file, needs: { what: "people", min: 2 } }, "needs_invalid"],
    [{ ...file, colour: "pink" }, "colour_unknown"],
    [{ ...file, words: { unknownWord: { en: "x" } } }, "words_invalid"],
    [{ ...file, name: { en: "x".repeat(500) } }, "text_too_long"],
    [null, "wrong_format"],
  ])("refuses %#", (input, problem) => {
    expect(parseTemplateExport(input)).toEqual({ ok: false, problem });
  });

  it("the text form refuses bad JSON and a file that is too large", () => {
    expect(parseTemplateExportText("{")).toEqual({ ok: false, problem: "not_json" });
    expect(parseTemplateExportText(" ".repeat(TEMPLATE_EXPORT_MAX_BYTES + 1))).toEqual({
      ok: false,
      problem: "too_large",
    });
    expect(parseTemplateExportText(JSON.stringify(file)).ok).toBe(true);
  });
});
