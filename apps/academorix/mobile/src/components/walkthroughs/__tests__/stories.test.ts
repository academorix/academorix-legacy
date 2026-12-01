import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PLATFORM_TOURS_SEED } from "../../../../../../../services/academorix/insights/assistant/src/modules/assistant/generated/platform-tours-seed";
import { illustrationFor } from "../story-art";
import { FIRST_TAB_STORIES, MOBILE_STORIES, STORY_ROUTES, mobileStoriesWith } from "../stories";

const locales = Object.fromEntries(
  ["en", "ar", "ru"].map((l) => [
    l,
    JSON.parse(
      readFileSync(
        join(__dirname, `../../../../../../../packages/figentra/i18n/assets/lang/${l}.json`),
        "utf8",
      ),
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

describe("platform tours on mobile (ACA-1540)", () => {
  const seed = PLATFORM_TOURS_SEED.filter((t) => t.app === "mobile" && t.kind === "story");

  it("plays the code catalogue when there are no records", () => {
    expect(mobileStoriesWith(undefined, "en")).toBe(MOBILE_STORIES);
    expect(mobileStoriesWith([], "ar")).toBe(MOBILE_STORIES);
  });

  it("merges the seed into the same 14 stories, each slide keeping its own picture and CTA", () => {
    expect(seed).toHaveLength(14);
    const merged = mobileStoriesWith(seed, "en");
    expect(merged.stories).toHaveLength(MOBILE_STORIES.stories.length);
    for (const code of MOBILE_STORIES.stories) {
      const s = merged.get(code.id)!;
      expect(s.slides).toHaveLength(code.slides.length);
      expect(s.slides.map((x) => x.picture)).toEqual(
        code.slides.map((x) => illustrationFor(x.illustration)),
      );
      expect(s.slides.map((x) => x.cta?.kind)).toEqual(code.slides.map((x) => x.cta?.kind));
    }
  });

  it("hides a story switched off and ignores a record whose route this build lacks", () => {
    const off = mobileStoriesWith(
      seed.map((t) => (t.id === "mobile.coach.today" ? { ...t, enabled: false } : t)),
      "en",
    );
    expect(off.get("mobile.coach.today")).toBeUndefined();
    // As the server serves it: switched off, no words.
    const served = mobileStoriesWith(
      seed.map((t) => (t.id === "mobile.coach.today" ? { ...t, enabled: false, slides: [] } : t)),
      "en",
    );
    expect(served.get("mobile.coach.today")).toBeUndefined();
    expect(served.stories).toHaveLength(MOBILE_STORIES.stories.length - 1);
    const bad = mobileStoriesWith(
      seed.map((t) =>
        t.id === "mobile.coach.today"
          ? {
              ...t,
              slides: t.slides.map((sl, i) =>
                i === t.slides.length - 1 && sl.cta?.kind === "route"
                  ? { ...sl, cta: { ...sl.cta, href: "/nowhere" } }
                  : sl,
              ),
            }
          : t,
      ),
      "en",
    );
    expect(bad.get("mobile.coach.today")).toBe(MOBILE_STORIES.get("mobile.coach.today"));
  });
});
