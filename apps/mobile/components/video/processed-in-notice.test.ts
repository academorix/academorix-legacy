import { readFileSync } from "node:fs";
import { processedAbroad } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum, owner decision 27 Nov 2026:
 * GPU processing in the EU, US fallback, always disclosed). Every phone screen that shows video
 * analysis results draws `ProcessedInNotice` from the server's `processedIn`, and nothing for Doha
 * or the demo engine. Screens are pinned by their source; the words by the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("./processed-in-notice.tsx");

/** Each surface (who sees it) and the server place it passes. */
const SURFACES: readonly (readonly [string, RegExp])[] = [
  // Coach: the match's numbers, moments and Ask (one screen).
  [
    "../../app/match/[fixtureId]/video-results.tsx",
    /<ProcessedInNotice processedIn=\{d\.processedIn\} \/>/,
  ],
  // Family and adult athlete: each child's card.
  [
    "../../app/match/[fixtureId]/video-summary.tsx",
    /<ProcessedInNotice processedIn=\{m\.processedIn\} \/>/,
  ],
];

describe("ProcessedInNotice", () => {
  it("draws only for the EU or the US, from the server's answer", () => {
    expect(notice).toMatch(
      /const place = processedAbroad\(processedIn\);\s*if \(!place\) return null;/,
    );
    expect(notice).not.toMatch(/runner/);
  });

  it("is the info notice with the globe, a title and one line (never colour alone)", () => {
    expect(notice).toMatch(/tone="info"/);
    expect(notice).toMatch(/icon=\{Globe\}/);
    expect(notice).toMatch(/t\("mobile\.video\.processedIn\.eu"\)/);
    expect(notice).toMatch(/t\("mobile\.video\.processedIn\.us"\)/);
    expect(notice).toMatch(/\{t\("mobile\.video\.processedIn\.body"\)\}/);
  });

  it.each(SURFACES)("shows on %s from the server's place", (file, mark) => {
    const src = read(file);
    expect(src, file).toContain(
      'import { ProcessedInNotice } from "@/components/video/processed-in-notice";',
    );
    expect(src, file).toMatch(mark);
    expect(src, file).not.toMatch(/runner === "cloudrun-gpu"/);
  });

  it("discloses the EU or the US only", () => {
    expect(processedAbroad("eu")).toBe("eu");
    expect(processedAbroad("us")).toBe("us");
    expect(processedAbroad("doha")).toBeNull();
    expect(processedAbroad(null)).toBeNull();
  });
});

describe("the disclosure's words", () => {
  const catalogue = (lang: string) =>
    JSON.parse(read(`../../../../packages/figentra/i18n/locales/${lang}.json`)) as Record<
      string,
      string
    >;
  const keys = [
    "mobile.video.processedIn.eu",
    "mobile.video.processedIn.us",
    "mobile.video.processedIn.body",
  ];
  it("are in English and every full catalogue", () => {
    const en = catalogue("en");
    expect(en["mobile.video.processedIn.eu"]).toBe("Analysed on secure servers in the EU");
    expect(en["mobile.video.processedIn.us"]).toBe("Analysed on secure servers in the US");
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"]) {
      const c = catalogue(lang);
      for (const k of keys) {
        expect(c[k], `${lang}: ${k}`).toBeTruthy();
        expect(c[k], `${lang}: ${k}`).not.toBe(en[k]);
      }
    }
  });
});
