import { readFileSync } from "node:fs";
import { processedAbroad, processedAbroadOf } from "@academorix/api";
import { createI18n } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  hostingFallbackLocales,
  NEWER_LOCALES,
} from "@academorix/i18n/definitions/locales";
import { describe, expect, it } from "vitest";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum, owner decision 27 Nov 2026:
 * GPU processing in the EU, US fallback, always disclosed). Every phone screen that shows a video
 * analysis output of any kind (match results, who is who, the family summary, highlight reels,
 * skills scores, assistant answers built from video output) draws `ProcessedInNotice` from the
 * server's `processedIn`, and nothing for Doha,
 * the demo engine or a run that has not succeeded. Screens are pinned by their source; the words by
 * the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("../processed-in-notice.tsx");

/** Each surface (who sees it) and the server place it passes. */
const SURFACES: readonly (readonly [string, RegExp])[] = [
  // Coach: the match's numbers, moments and Ask (one screen).
  [
    "../../../app/match/[fixtureId]/video-results.tsx",
    /<ProcessedInNotice processedIn=\{d\.processedIn\} \/>/,
  ],
  // Coach: who is who (the shirt number reading is analysis output).
  [
    "../../../app/match/[fixtureId]/video-who.tsx",
    /<ProcessedInNotice processedIn=\{processedIn\} \/>/,
  ],
  // Family and adult athlete: each child's card (the match's numbers and the child's reel).
  [
    "../../../app/match/[fixtureId]/video-summary.tsx",
    /<ProcessedInNotice processedIn=\{processedAbroadOf\(\[m, reel\]\)\} \/>/,
  ],
  // Family: their child's highlight reels; coach: the approval queue.
  [
    "../../../app/match/[fixtureId]/highlights.tsx",
    /<ProcessedInNotice processedIn=\{r\.processedIn\} \/>/,
  ],
  [
    "../../../app/match/highlights-queue.tsx",
    /<ProcessedInNotice processedIn=\{r\.processedIn\} \/>/,
  ],
  // Skills: the board and attempts, and the score right after recording.
  [
    "../../../app/development/skills/[challengeId].tsx",
    /<ProcessedInNotice processedIn=\{processedAbroadOf\(\[d, \.\.\.d\.attempts\]\)\} \/>/,
  ],
  [
    "../../../app/development/skills/record.tsx",
    /<ProcessedInNotice processedIn=\{x\.processedIn\} \/>/,
  ],
  // The assistant's answer built from video output: the server's processed_in block, beside the
  // sample notice (blocks-model.ts `processedInOfBlocks`).
  [
    "../../ai/chat/answer-blocks.tsx",
    /<SampleResultNotice sample=\{sample\} \/>\s*<ProcessedInNotice processedIn=\{processedIn\} \/>/,
  ],
];

describe("ProcessedInNotice", () => {
  it("draws only for the EU or the US, from the server's answer", () => {
    expect(notice).toMatch(
      /const place = processedAbroad\(processedIn\);\s*if \(!place\) return null;/,
    );
    expect(notice).not.toMatch(/runner/);
  });

  it("is the info notice with the map pin, then the place in words (never colour alone)", () => {
    expect(notice).toMatch(/tone="info"/);
    expect(notice).toMatch(/import \{ MapPin \} from "lucide-react-native";/);
    expect(notice).toMatch(/icon=\{MapPin\}/);
    // The place is in words: the title names the EU or the US, and one line follows.
    expect(notice).toMatch(
      /title=\{place === "eu" \? t\("mobile\.video\.processedIn\.eu"\) : t\("mobile\.video\.processedIn\.us"\)\}/,
    );
    expect(notice).toMatch(/\{t\("mobile\.video\.processedIn\.body"\)\}/);
  });

  it("never draws the globe or a flag, and the pin is never spoken or flipped in RTL", () => {
    // The globe is reserved for the language switcher (ui.md "Processing location", CTO 30 Nov 2026).
    expect(notice).not.toMatch(/\bGlobe\b/);
    expect(notice).not.toMatch(/country-flag-icons|<\w*Flag/);
    // The notice is read out as one element (title, then words), so the pin is never announced, and
    // it keeps `Icon`'s default: not mirrored (only directional glyphs pass `mirror`).
    expect(notice).not.toMatch(/\baccessible=\{false\}|\bmirror/);
    expect(read("../../ui/icon.tsx")).toMatch(/mirror = false,/);
  });

  it.each(SURFACES)("shows on %s from the server's place", (file, mark) => {
    const src = read(file);
    expect(src, file).toContain(
      'import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";',
    );
    expect(src, file).toMatch(mark);
    expect(src, file).not.toMatch(/runner === "cloudrun-gpu"/);
  });

  it("discloses the EU or the US only", () => {
    expect(processedAbroad("eu")).toBe("eu");
    expect(processedAbroad("us")).toBe("us");
    // A succeeded run in Doha draws nothing, nor does a run that has not succeeded (the server
    // answers null for a queued, running or failed GPU run).
    expect(processedAbroad("doha")).toBeNull();
    expect(processedAbroad(null)).toBeNull();
  });

  it("folds several results' places: the US before the EU, Doha and null draw nothing", () => {
    expect(processedAbroadOf([{ processedIn: "doha" }, { processedIn: "eu" }])).toBe("eu");
    expect(processedAbroadOf([{ processedIn: "eu" }, null, { processedIn: "us" }])).toBe("us");
    expect(
      processedAbroadOf([{ processedIn: "doha" }, undefined, { processedIn: null }]),
    ).toBeNull();
    expect(processedAbroadOf([])).toBeNull();
    expect(processedAbroadOf(undefined)).toBeNull();
  });
});

describe("the disclosure's words", () => {
  const catalogue = (lang: string) =>
    JSON.parse(
      read(`../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
    ) as Record<string, string>;
  const keys = [
    "mobile.video.processedIn.eu",
    "mobile.video.processedIn.us",
    "mobile.video.processedIn.body",
  ];
  /*
   * CTO ruling (b), 28 Nov 2026: ACA-2125 stays the one rule for hosting claims in unreviewed
   * languages. A line that names Doha is translated only in en and ar (the catalogues with a native
   * review recorded; Russian lost its review on the CTO ruling of 29 Nov 2026, fail closed); the
   * thirteen other catalogues carry no copy of it and fall back to the English line
   * (data-hosting-claims.test.ts). The titles name no place, so they stay translated. ACA-2624: a
   * newer language whose review mark is native and whose hosting wording a native reader reviewed
   * (HOSTING_WORDING_REVIEWED) leaves the fallback and is held to the reviewed rule instead; the
   * list is read from hostingFallbackLocales(), never written here.
   */
  const NEWER: readonly AcademorixLocale[] = hostingFallbackLocales();
  const REVIEWED: readonly AcademorixLocale[] = [
    "ar",
    ...NEWER_LOCALES.filter((lang) => !NEWER.includes(lang)),
  ];
  const BODY = "mobile.video.processedIn.body";
  /** What a reader of `lang` sees for `key`: the phone's translator, English as the fallback. */
  const translate = (lang: AcademorixLocale, key: string) =>
    createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: { en: catalogue("en"), [lang]: catalogue(lang) },
      locale: lang,
    }).t(key);
  /**
   * The words the reader sees. An English fallback comes back as plain text in every language: the
   * screen marks it `lang="en" dir="ltr"` where it draws it (`<T>` / `useTn`), and the translator
   * never adds a bidi control character (CTO, ACA-3020).
   */
  const shown = (lang: AcademorixLocale, key: string) => translate(lang, key);

  it("are in English, and translated in ar (titles and body)", () => {
    const en = catalogue("en");
    expect(en["mobile.video.processedIn.eu"]).toBe("Analysed on secure servers in the EU");
    expect(en["mobile.video.processedIn.us"]).toBe("Analysed on secure servers in the US");
    for (const lang of REVIEWED) {
      const c = catalogue(lang);
      for (const k of keys) {
        expect(c[k], `${lang}: ${k}`).toBeTruthy();
        expect(c[k], `${lang}: ${k}`).not.toBe(en[k]);
      }
    }
  });

  it("titles stay translated in the full newer catalogues (they name no place)", () => {
    const en = catalogue("en");
    for (const lang of ["fr", "es", "pt-BR", "ru"]) {
      const c = catalogue(lang);
      for (const k of ["mobile.video.processedIn.eu", "mobile.video.processedIn.us"]) {
        expect(c[k], `${lang}: ${k}`).toBeTruthy();
        expect(c[k], `${lang}: ${k}`).not.toBe(en[k]);
      }
    }
  });

  it("say the video is hosted in Milan, Italy, for now in en and ar (signed row 1), never a vague region word (CTO 28 Nov; interim EU, ACA-3137)", () => {
    const en = catalogue("en");
    expect(en[BODY]).toMatch(
      /Video is hosted on Amazon Web Services in Milan, Italy, for now\. It returns to the Gulf when service there resumes\./,
    );
    for (const lang of ["en", ...REVIEWED]) {
      const body = catalogue(lang)[BODY] ?? "";
      expect(body, lang).toMatch(/Milan|ميلانو|Милан/);
      expect(body.toLowerCase(), lang).not.toMatch(/hosting|الاستضافة/);
    }
  });

  it("the thirteen other catalogues carry no body: they fall back to English (ACA-2125)", () => {
    const en = catalogue("en");
    for (const lang of NEWER) {
      expect(BODY in catalogue(lang), `${lang}: ${BODY} falls back to English`).toBe(false);
      expect(shown(lang, BODY), `${lang}: reads the English body`).toBe(en[BODY]);
      // Plain text in every direction: the screen marks it (ACA-3020), never an isolate character.
      expect(translate(lang, BODY), lang).not.toMatch(/[\u2066-\u2069]/);
    }
  });

  it("is still shown in full in de and zh-Hans: the translated title and the English body", () => {
    const en = catalogue("en");
    // Nothing in the notice depends on the language: only the server's place decides if it draws.
    expect(processedAbroad("eu")).toBe("eu");
    expect(processedAbroad("us")).toBe("us");
    expect(notice).not.toMatch(/locale|lang|\.has\(/);
    // Each while it still falls back (ACA-2624: a reviewed language reads its own body instead).
    const SHOWN_IN = (["de", "zh-Hans"] as const).filter((lang) => NEWER.includes(lang));
    for (const lang of SHOWN_IN) {
      const c = catalogue(lang);
      for (const k of ["mobile.video.processedIn.eu", "mobile.video.processedIn.us"]) {
        const title = shown(lang, k);
        expect(title, `${lang}: ${k}`).toBe(c[k]);
        expect(title.trim().length, `${lang}: ${k} is not empty`).toBeGreaterThan(0);
        expect(title, `${lang}: ${k} is translated`).not.toBe(en[k]);
      }
      const body = shown(lang, BODY);
      expect(body, `${lang}: the body is the English line`).toBe(en[BODY]);
      expect(body, `${lang}: never the raw key`).not.toBe(BODY);
      expect(body, lang).toMatch(
        /Video is hosted on Amazon Web Services in Milan, Italy, for now\. It returns to the Gulf when service there resumes\./,
      );
    }
  });
});
