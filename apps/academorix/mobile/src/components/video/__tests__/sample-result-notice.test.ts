import { readFileSync } from "node:fs";
import { anySampleResult } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * "Sample result" (vision engine G-15): every phone screen that shows video analysis output, for
 * coaches, families and athletes, draws `SampleResultNotice` from the server's `sample` mark, and
 * the notice draws nothing when the mark is false. Screens are pinned by their source (as the kit
 * adoption tests do); the label's text by the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("../sample-result-notice.tsx");

/** Each surface (who sees it) and the server mark it passes. */
const SURFACES: readonly (readonly [string, RegExp])[] = [
  // Coach: the match's numbers, moments and Ask (one screen).
  [
    "../../../../app/match/[fixtureId]/video-results.tsx",
    /<SampleResultNotice sample=\{d\.sample\} \/>/,
  ],
  // Coach: the "who is this" sheet (the shirt number reading).
  ["../../../../app/match/[fixtureId]/video-who.tsx", /sample=\{d\.sample\}/],
  // Family and adult athlete: each child's card (the match's numbers and the child's reel).
  [
    "../../../../app/match/[fixtureId]/video-summary.tsx",
    /sample=\{anySampleResult\(\[m, reel\]\)\}/,
  ],
  // Family and adult athlete: each reel.
  [
    "../../../../app/match/[fixtureId]/highlights.tsx",
    /<SampleResultNotice sample=\{r\.sample\} \/>/,
  ],
  // Coach: the reel approval queue.
  ["../../../../app/match/highlights-queue.tsx", /<SampleResultNotice sample=\{r\.sample\} \/>/],
  // Coach and family: the skills challenge board and attempts.
  [
    "../../../../app/development/skills/[challengeId].tsx",
    /sample=\{d\.sample \|\| anySampleResult\(d\.attempts\)\}/,
  ],
  // Family and athlete: the score just recorded.
  ["../../../../app/development/skills/record.tsx", /<SampleResultNotice sample=\{x\.sample\} \/>/],
  // Everyone: an assistant answer that used the demo engine's output (the server's sample block).
  [
    "../../ai/chat/answer-blocks.tsx",
    /const sample = hasSampleBlock\(blocks\);[\s\S]*<SampleResultNotice sample=\{sample\} \/>/,
  ],
];

describe("SampleResultNotice", () => {
  it("renders nothing unless the server marked the result a sample", () => {
    expect(notice).toMatch(/if \(!sample\) return null;/);
    expect(notice).not.toMatch(/runner/);
  });

  it("is the info notice with an icon, a title and one line (never colour alone)", () => {
    expect(notice).toMatch(/tone="info"/);
    expect(notice).toMatch(/icon=\{FlaskConical\}/);
    expect(notice).toMatch(/title=\{t\("mobile\.video\.sampleResult\.title"\)\}/);
    expect(notice).toMatch(/\{t\("mobile\.video\.sampleResult\.body"\)\}/);
  });

  it.each(SURFACES)("shows on %s from the server's mark", (file, mark) => {
    const src = read(file);
    expect(src, file).toContain(
      'import { SampleResultNotice } from "@/src/components/video/sample-result-notice";',
    );
    expect(src, file).toMatch(mark);
    expect(src, file).not.toMatch(/runner === "fake"/);
  });
});

describe("anySampleResult", () => {
  it("is true when any result is marked, false otherwise", () => {
    expect(anySampleResult([{ sample: false }, { sample: true }])).toBe(true);
    expect(anySampleResult([{ sample: false }, undefined])).toBe(false);
    expect(anySampleResult(undefined)).toBe(false);
  });
});

describe("the label's words", () => {
  const catalogue = (lang: string) =>
    JSON.parse(read(`../../../../../../packages/figentra/i18n/locales/${lang}.json`)) as Record<
      string,
      string
    >;
  it("are in English and every full catalogue", () => {
    const en = catalogue("en");
    expect(en["mobile.video.sampleResult.title"]).toBe("Sample result");
    expect(en["mobile.video.sampleResult.body"]).toBe(
      "Made by the demo engine, not from your video.",
    );
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"]) {
      const c = catalogue(lang);
      for (const k of ["mobile.video.sampleResult.title", "mobile.video.sampleResult.body"]) {
        expect(c[k], `${lang}: ${k}`).toBeTruthy();
        expect(c[k], `${lang}: ${k}`).not.toBe(en[k]);
      }
    }
  });
});

describe("a sample never leaves video-analysis (G-15 follow-up)", () => {
  it("a sample moment previews but never opens in Coach Studio, and says why", () => {
    const src = read("../match-moment.tsx");
    expect(src).toMatch(/isDisabled=\{!d \|\| !d\.surfaceId \|\| d\.sample \|\|/);
    expect(src).toMatch(/d\?\.sample \? \([\s\S]*t\("mobile\.video\.moment\.sampleRefused"\)/);
  });

  it("accepting a sample skills score says it stays off progress", () => {
    const src = read("../../../../app/development/skills/[challengeId].tsx");
    expect(src).toMatch(/done\.sample\s*\? t\("mobile\.skills\.acceptedSample"\)/);
  });

  it("the words are in English and every full catalogue", () => {
    const catalogue = (lang: string) =>
      JSON.parse(read(`../../../../../../packages/figentra/i18n/locales/${lang}.json`)) as Record<
        string,
        string
      >;
    const keys = ["mobile.video.moment.sampleRefused", "mobile.skills.acceptedSample"];
    const en = catalogue("en");
    for (const k of keys) expect(en[k], k).toMatch(/sample/i);
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"])
      for (const k of keys) {
        const c = catalogue(lang);
        expect(c[k], `${lang}: ${k}`).toBeTruthy();
        expect(c[k], `${lang}: ${k}`).not.toBe(en[k]);
      }
  });
});
