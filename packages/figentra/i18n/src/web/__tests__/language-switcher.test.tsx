import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { filterLanguageGroups, languageGroups } from "../../core/language-switcher";
import {
  LanguageSheetList,
  LanguageSwitcher,
  PHONE_QUERY,
  type LanguageSwitcherWords,
} from "../language-switcher";

const words: LanguageSwitcherWords = {
  label: "Language",
  triggerLabel: (name) => `Language: ${name}`,
  search: "Search languages",
  noMatches: "No matches",
  suggested: "Suggested",
  allLanguages: "All languages",
  selected: "selected",
};
const locales = [
  { code: "en", label: "English", nativeLabel: "English", dir: "ltr" as const },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", dir: "rtl" as const },
];

describe("the web language switcher's trigger", () => {
  const html = (variant: "header" | "footer" | "row", value = "ar", compact = false) =>
    renderToStaticMarkup(
      <LanguageSwitcher
        compact={compact}
        locales={locales}
        value={value}
        variant={variant}
        words={words}
        onChange={() => {}}
      />,
    );

  it("shows the current language in its own name, in its own script and direction", () => {
    const h = html("header");
    expect(h).toContain("العربية");
    expect(h).toMatch(/lang="ar"/);
    expect(h).toMatch(/dir="rtl"/);
    expect(h).toContain("Language: العربية");
  });

  it("is quiet: never the lime accent, never a flag, never a Beta tag", () => {
    for (const v of ["header", "footer", "row"] as const) {
      const h = html(v, "en");
      expect(h).not.toMatch(/bg-accent|text-accent|variant="primary"/);
      expect(h).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u);
      expect(h.toLowerCase()).not.toContain("beta");
    }
  });

  it("is icon-only (name kept for screen readers) when compact in the header", () => {
    const h = html("header", "en", true);
    expect(h).toContain("sr-only");
    expect(h).toContain("Language: English");
  });
});

describe("the phone sheet's list (ACA-2358)", () => {
  const groups = languageGroups({ locales, current: "ar", device: [] });
  const sheet = (query = "") =>
    renderToStaticMarkup(
      <LanguageSheetList
        query={query}
        value="ar"
        visible={filterLanguageGroups(groups, query)}
        words={{ ...words, close: "Close" }}
        onClose={() => {}}
        onPick={() => {}}
        onQuery={() => {}}
      />,
    );

  it("opens below the md breakpoint", () => {
    expect(PHONE_QUERY).toBe("(max-width: 767.98px)");
  });

  it("puts the search field first, then the list with 44 px tap rows", () => {
    const h = sheet();
    expect(h).toContain('placeholder="Search languages"');
    expect(h.indexOf("Search languages")).toBeLessThan(h.indexOf("English"));
    expect(h).toContain("min-h-11");
    expect(h).not.toContain("min-h-10");
  });

  it("draws each language in its own name, script and direction", () => {
    const h = sheet();
    expect(h).toContain("العربية");
    expect(h).toMatch(/dir="rtl"[^>]*lang="ar"|lang="ar"[^>]*dir="rtl"/);
  });

  it("carries no Beta tag, no flag and no lime fill other than the current row's bar", () => {
    const h = sheet();
    expect(h.toLowerCase()).not.toContain("beta");
    expect(h).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u);
    expect(h).not.toMatch(/variant="primary"/);
  });

  it("says No matches for a search that finds nothing, never a blank list", () => {
    expect(sheet("zzzz")).toContain("No matches");
  });
});
