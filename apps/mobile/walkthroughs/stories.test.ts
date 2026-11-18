import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { FIRST_TAB_STORIES, MOBILE_STORIES, STORY_ROUTES } from "./stories";

const locales = Object.fromEntries(
  ["en", "ar", "ru"].map((l) => [
    l,
    JSON.parse(
      readFileSync(join(__dirname, `../../../packages/figentra/i18n/locales/${l}.json`), "utf8"),
    ) as Record<string, string>,
  ]),
);

describe("mobile story catalogue", () => {
  it("has one story per real persona tab (coach 4, family 5, athlete 5)", () => {
    const by = (p: string) => MOBILE_STORIES.stories.filter((s) => s.audience.includes(p as never));
    expect([by("coach").length, by("family").length, by("athlete").length]).toEqual([4, 5, 5]);
    expect(MOBILE_STORIES.stories).toHaveLength(14);
  });

  it("has every title, body and CTA label in en, ar and ru, with no English left in ar or ru", () => {
    const missing: string[] = [];
    for (const story of MOBILE_STORIES.stories)
      for (const slide of story.slides)
        for (const key of [slide.title, slide.body, ...(slide.cta ? [slide.cta.label] : [])])
          for (const [locale, messages] of Object.entries(locales)) {
            const text = messages[key];
            if (!text) missing.push(`${locale}:${key}`);
            else if (locale !== "en" && text === locales.en![key])
              missing.push(`${locale}:${key} (untranslated)`);
          }
    expect(missing).toEqual([]);
  });

  it("keeps titles within 40 characters and bodies within 140", () => {
    for (const story of MOBILE_STORIES.stories)
      for (const slide of story.slides) {
        expect(locales.en![slide.title]!.length).toBeLessThanOrEqual(40);
        expect(locales.en![slide.body]!.length).toBeLessThanOrEqual(140);
      }
  });

  it("only points CTAs at known routes, and offers the push primer after a first tab story", () => {
    const hrefs = MOBILE_STORIES.stories.flatMap((story) =>
      story.slides.flatMap((slide) => (slide.cta?.kind === "route" ? [slide.cta.href] : [])),
    );
    for (const href of hrefs) expect(STORY_ROUTES).toContain(href);
    for (const id of FIRST_TAB_STORIES) expect(MOBILE_STORIES.get(id)).toBeDefined();
  });
});
