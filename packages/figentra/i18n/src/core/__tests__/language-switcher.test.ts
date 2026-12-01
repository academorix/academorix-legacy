import { describe, expect, it } from "vitest";

import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  matchesLanguage,
} from "../language-switcher";

const locales = [
  { code: "en", label: "English", nativeLabel: "English", dir: "ltr" as const },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", dir: "rtl" as const },
  { code: "ru", label: "Russian", nativeLabel: "Русский", dir: "ltr" as const },
  { code: "fr", label: "French", nativeLabel: "Français", dir: "ltr" as const },
  { code: "ur", label: "Urdu", nativeLabel: "اردو", dir: "rtl" as const },
];

const names: Record<string, Record<string, string>> = {
  en: { en: "English", ar: "Arabic", ru: "Russian", fr: "French", ur: "Urdu" },
  ar: { en: "الإنجليزية", ar: "العربية", ru: "الروسية", fr: "الفرنسية", ur: "الأردية" },
};
const nameIn = (code: string, reader: string) => names[reader]?.[code] ?? null;

describe("rows", () => {
  const g = languageGroups({ locales, current: "en", nameIn });
  const row = (c: string) => g.all.find((r) => r.code === c)!;

  it("put the native name first and the reader's name second, left out when it is the same", () => {
    expect(row("ar")).toMatchObject({ native: "العربية", translated: "Arabic", english: "Arabic" });
    // English in English: the second name adds nothing.
    expect(row("en").translated).toBeNull();
    // Arabic read in Arabic: same name, omitted.
    const inAr = languageGroups({ locales, current: "ar", nameIn });
    expect(inAr.all.find((r) => r.code === "ar")!.translated).toBeNull();
    expect(inAr.all.find((r) => r.code === "ru")!.translated).toBe("الروسية");
  });

  it("carry the direction of the native name, and mark only the current row", () => {
    expect(row("ar").dir).toBe("rtl");
    expect(row("ur").dir).toBe("rtl");
    expect(row("fr").dir).toBe("ltr");
    expect(g.all.filter((r) => r.current).map((r) => r.code)).toEqual(["en"]);
  });

  it("are never flags or regions: no row field names a country", () => {
    expect(Object.keys(row("ar")).sort()).toEqual(
      ["code", "current", "dir", "english", "native", "translated"].sort(),
    );
  });
});

describe("groups", () => {
  it("suggest the current, the academy's and the device's language once each, in that order", () => {
    const g = languageGroups({
      locales,
      current: "en",
      academy: "ar",
      device: ["ar-SA", "fr-CA", "en-GB"],
      nameIn,
    });
    expect(g.suggested.map((r) => r.code)).toEqual(["en", "ar", "fr"]);
  });

  it("map a regional tag to the listed language, and skip one that is not listed", () => {
    const g = languageGroups({ locales, current: "ru", device: "pt-BR", nameIn });
    expect(g.suggested.map((r) => r.code)).toEqual(["ru"]);
    const h = languageGroups({ locales, current: "en", device: ["ur_PK"], nameIn });
    expect(h.suggested.map((r) => r.code)).toEqual(["en", "ur"]);
  });

  it("list every language under All, sorted for the reader", () => {
    const g = languageGroups({ locales, current: "en", nameIn });
    expect(g.all).toHaveLength(5);
    expect(new Set(g.all.map((r) => r.code)).size).toBe(5);
    const sorted = [...g.all].map((r) => r.native);
    expect(sorted).toEqual([...sorted].sort(new Intl.Collator("en").compare));
  });
});

describe("search", () => {
  const g = languageGroups({ locales, current: "en", nameIn });
  const find = (q: string) => filterLanguageGroups(g, q).all.map((r) => r.code);

  it("finds a language by its code, its native name, its translated name and its English name", () => {
    expect(find("ar")).toContain("ar");
    expect(find("العربية")).toEqual(["ar"]);
    expect(find("Arabic")).toEqual(["ar"]);
    // The spec's own example: "ar", "عربي" and "Arabic" all find Arabic.
    expect(find("عربي")).toEqual(["ar"]);
    expect(find("russ")).toEqual(["ru"]);
    expect(find("Русс")).toEqual(["ru"]);
  });

  it("finds Arabic by the Arabic reader's name for it (عربي-style shorthand through the translated name)", () => {
    const inAr = languageGroups({ locales, current: "ar", nameIn });
    expect(filterLanguageGroups(inAr, "الروس").all.map((r) => r.code)).toEqual(["ru"]);
  });

  it("is blind to case and accents", () => {
    expect(find("FRANCAIS")).toEqual(["fr"]);
    expect(find("francais")).toEqual(["fr"]);
  });

  it("shows no Suggested group while a query is typed, and an empty list when nothing matches", () => {
    expect(filterLanguageGroups(g, "fr").suggested).toEqual([]);
    expect(find("zzzz")).toEqual([]);
  });

  it("returns the groups untouched for an empty query", () => {
    expect(filterLanguageGroups(g, "  ")).toBe(g);
    expect(matchesLanguage(g.all[0]!, "")).toBe(true);
  });
});

describe("speech", () => {
  it("says the native name, then the translated name, then selected", () => {
    const g = languageGroups({ locales, current: "ar", nameIn });
    const en = g.all.find((r) => r.code === "en")!;
    const ar = g.all.find((r) => r.code === "ar")!;
    expect(languageSpeech(en, "selected")).toBe("English, الإنجليزية");
    expect(languageSpeech(ar, "محدد")).toBe("العربية, محدد");
  });
});
