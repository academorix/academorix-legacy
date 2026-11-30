import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * M16 (rules 2 and 10): the expense form never hard-codes the academy's level word or a
 * sport-specific example. The level word comes from the tenancy hook; the wording is in the
 * catalogue with a `{level}` placeholder.
 */
const root = resolve(__dirname, "..", "..", "..", "..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const screen = read("src/app/staff/(me)/expense-new.tsx");
const model = read("src/components/staff/expense-new-model.ts");
const catalogues = {
  en: JSON.parse(read("../../../packages/figentra/i18n/assets/lang/en.json")) as Record<
    string,
    string
  >,
  ar: JSON.parse(read("../../../packages/figentra/i18n/assets/lang/ar.json")) as Record<
    string,
    string
  >,
  ru: JSON.parse(read("../../../packages/figentra/i18n/assets/lang/ru.json")) as Record<
    string,
    string
  >,
};

const BALL_WORDS = /\b(ball|balls|football|soccer|basketball|netball|volleyball|rugby|cricket)\b/i;

/** Every `mobile.staff.expenseNew.*` key the screen names. */
const usedKeys = [...screen.matchAll(/"(mobile\.staff\.expenseNew\.[A-Za-z.]+)"/g)].map(
  (m) => m[1]!,
);

describe("expense form wording (rules 2 and 10)", () => {
  it("names the screen's keys", () => {
    expect(usedKeys.length).toBeGreaterThan(20);
  });

  it("has no literal level word or ball-sport word in the screen or the model", () => {
    for (const src of [screen, model]) {
      // A quoted string or JSX text holding the capitalised word.
      expect(src).not.toMatch(/["'`>]\s*Branch(es)?\b/);
      expect(src).not.toMatch(BALL_WORDS);
    }
  });

  it("no catalogue text behind a key the screen uses names a branch or a ball sport", () => {
    const bad = (lang: string, text: string): boolean =>
      /\bbranch(es)?\b/i.test(text) ||
      (lang === "en" && BALL_WORDS.test(text)) ||
      (lang === "ar" && /الفرع|فرع/.test(text)) ||
      (lang === "ru" && /филиал/i.test(text));
    const offenders: string[] = [];
    for (const [lang, cat] of Object.entries(catalogues)) {
      for (const key of new Set(usedKeys)) {
        const text = cat[key];
        // The old keys stay in the catalogue unused; the screen must not point at them.
        if (text !== undefined && bad(lang, text)) offenders.push(`${lang} ${key}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the keys the screen uses all exist in en, ar and ru", () => {
    for (const key of new Set(usedKeys)) {
      for (const [lang, cat] of Object.entries(catalogues)) {
        expect(cat[key], `${lang} ${key}`).toBeTypeOf("string");
      }
    }
  });

  it("takes the scope word from the tenancy hook", () => {
    expect(screen).toMatch(/import \{ useScopeLabel \} from "@academorix\/tenancy"/);
    expect(screen).toMatch(/scopeLabel\("branch"\)/);
    // The level word reaches the label, the placeholder, the problem and the empty state.
    expect(screen).toMatch(/label=\{levelWord\}/);
    expect(screen).toMatch(/levelPlaceholder", \{ level: levelWord \}/);
    expect(screen).toMatch(/problem\.level", \{ level: levelWord \}/);
    expect(screen).toMatch(/noSetupBodyLevel/);
  });

  it("the new wording carries the {level} placeholder in every language", () => {
    for (const key of [
      "mobile.staff.expenseNew.levelPlaceholder",
      "mobile.staff.expenseNew.problem.level",
      "mobile.staff.expenseNew.noSetupBodyLevel",
    ]) {
      for (const [lang, cat] of Object.entries(catalogues)) {
        expect(cat[key], `${lang} ${key}`).toContain("{level}");
      }
    }
  });
});
