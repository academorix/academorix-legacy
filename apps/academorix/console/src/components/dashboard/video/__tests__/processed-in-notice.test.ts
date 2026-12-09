import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createI18n } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  hostingFallbackLocales,
  NEWER_LOCALES,
} from "@academorix/i18n/definitions/locales";

import {
  processedAbroad,
  processedAbroadOf,
} from "../../../../../../../../packages/academorix/api/src/core/vision/video.ts";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum, owner decision 27 Nov 2026:
 * GPU processing in the EU, US fallback, always disclosed). The console draws `ProcessedInNotice`
 * from the server's `processedIn` beside every video analysis output (match review, highlight
 * reels, skills scores, trial-day results, assistant answers built from video output), and nothing
 * for Doha, the demo engine or a run that has not succeeded. Console tests run under node:test without a JSX transform, so the surfaces are
 * pinned by their source and the words by the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("../processed-in-notice.tsx");

describe("ProcessedInNotice", () => {
  it("draws only for the EU or the US, from the server's answer", () => {
    assert.match(
      notice,
      /const place = processedAbroad\(processedIn\);\s*if \(!place\) return null;/,
    );
    assert.doesNotMatch(notice, /runner/, "the notice never reads a runner name");
  });

  it("is the neutral Notice with the map pin, then the place in words (never colour alone)", () => {
    assert.match(notice, /<Notice[\s\S]*kind="info"/);
    assert.match(notice, /import \{ MapPin \} from "@gravity-ui\/icons";/);
    assert.match(notice, /icon=\{MapPin\}/);
    // The place is in words: the title names the EU or the US, and one line follows.
    assert.match(
      notice,
      /title=\{place === "eu" \? t\("console\.video\.processedIn\.eu"\) : t\("console\.video\.processedIn\.us"\)\}/,
    );
    assert.match(notice, /\{t\("console\.video\.processedIn\.body"\)\}/);
  });

  it("never draws the globe or a flag, and the pin is decorative and not flipped in RTL", () => {
    // The globe is reserved for the language switcher (ui.md "Processing location", CTO 30 Nov 2026).
    assert.doesNotMatch(notice, /\bGlobe\b/);
    assert.doesNotMatch(
      notice,
      /country-flag-icons|<\w*Flag/,
      "a processing place is never a flag",
    );
    assert.doesNotMatch(
      notice,
      /rtl:|-scale-x-|\bmirror/,
      "the pin points down; it is never flipped",
    );
    // `Notice` draws the icon it is given decorative, so the words carry the place. The console's
    // platform/notice.tsx is a re-export of the shared feedback Notice (ACA-3124), so read that.
    assert.match(
      read("../../../platform/notice.tsx"),
      /^export \* from "@academorix\/web-ui\/feedback";\s*$/,
    );
    const shared = read(
      "../../../../../../../../packages/platform/web-ui/src/core/feedback/notice.tsx",
    );
    assert.match(shared, /<IconCmp aria-hidden className="size-5" \/>/);
  });

  it("shows on match review only beside results (review or approved), from the server's place", () => {
    const src = read("../match-review.tsx");
    assert.match(src, /import \{ ProcessedInNotice \} from "\.\/processed-in-notice";/);
    assert.match(
      src,
      /const hasResults = m\?\.status === "review" \|\| m\?\.status === "approved";/,
    );
    assert.match(
      src,
      /\{m && hasResults \? <ProcessedInNotice processedIn=\{m\.processedIn\} \/> : null\}/,
    );
    assert.doesNotMatch(src, /\{m \? <ProcessedInNotice/, "not for a match without results");
    assert.doesNotMatch(src, /runner === "cloudrun-gpu"/, "a screen never works the place out");
  });

  /** Every other console surface of a video analysis output (what, file, import, the place it passes). */
  const SURFACES: readonly (readonly [string, string, string, RegExp])[] = [
    [
      "each highlight reel in the coach's queue",
      "../highlight-queue.tsx",
      "./processed-in-notice",
      /<ProcessedInNotice className="mb-3" processedIn=\{r\.processedIn\} \/>/,
    ],
    [
      "the skills board and attempts",
      "../skills.tsx",
      "./processed-in-notice",
      /<ProcessedInNotice processedIn=\{processedAbroadOf\(\[d, \.\.\.d\.attempts\]\)\} \/>/,
    ],
    [
      "a trialist next to the outcome",
      "../../trials/trial-video.tsx",
      "../video/processed-in-notice",
      /<ProcessedInNotice processedIn=\{q\.data\.trialist\.processedIn\} \/>/,
    ],
    [
      "the trial day's drawer (session, trialists, clips)",
      "../../trials/trial-video.tsx",
      "../video/processed-in-notice",
      /<ProcessedInNotice\s+processedIn=\{processedAbroadOf\(\[\s*s\.session,/,
    ],
  ];
  for (const [what, file, from, mark] of SURFACES)
    it(`shows on ${what} from the server's place`, () => {
      const src = read(file);
      assert.ok(src.includes(`import { ProcessedInNotice } from "${from}";`), file);
      assert.match(src, mark, file);
      assert.doesNotMatch(src, /runner === "cloudrun-gpu"/, file);
    });
});

describe("the assistant's answer (built from video output, so it discloses too)", () => {
  it("shows the notice from the server's processed_in block, beside the sample notice", () => {
    const src = read("../../assistant/answer-blocks.tsx");
    assert.ok(
      src.includes(
        'import { ProcessedInNotice } from "@/components/dashboard/video/processed-in-notice";',
      ),
    );
    assert.match(
      src,
      /const processedIn = blocks\.find\(\(x\) => x\.kind === "processed_in"\)\?\.processedIn;/,
    );
    assert.match(
      src,
      /<SampleResultNotice sample=\{sample\} \/>\s*<ProcessedInNotice processedIn=\{processedIn\} \/>/,
    );
    // The mark is a notice, never a block of its own; an answer with only the mark still renders.
    assert.match(src, /\["source", "sample", "processed_in"\]/);
    assert.match(src, /!sample && !processedIn\) return null;/);
    assert.doesNotMatch(src, /runner === "cloudrun-gpu"/, "a screen never works the place out");
  });
});

describe("processedAbroad (the place a screen discloses)", () => {
  it("is the EU or the US; Doha, the demo engine and no run disclose nothing", () => {
    assert.equal(processedAbroad("eu"), "eu");
    assert.equal(processedAbroad("us"), "us");
    assert.equal(processedAbroad("doha"), null);
    assert.equal(processedAbroad(null), null);
    assert.equal(processedAbroad(undefined), null);
  });

  it("folds several results: the US before the EU; Doha and null draw nothing", () => {
    assert.equal(processedAbroadOf([{ processedIn: "doha" }, { processedIn: "eu" }]), "eu");
    assert.equal(processedAbroadOf([{ processedIn: "eu" }, null, { processedIn: "us" }]), "us");
    assert.equal(processedAbroadOf([{ processedIn: "doha" }, { processedIn: null }]), null);
    assert.equal(processedAbroadOf(undefined), null);
  });
});

describe("the disclosure's words", () => {
  /**
   * The metering text moved to the ops console's `settings.video` namespace (ACA-3996: an operator-only
   * setting, drawn only on the ops platform settings screen), read back under its old dotted key the
   * way the ops catalogue loader does; a language without the file has none.
   */
  const settingsVideo = (lang: string): Record<string, string> => {
    const file = new URL(
      `../../../../../../ops/assets/lang/${lang}/settings.video.json`,
      import.meta.url,
    );
    if (!existsSync(file)) return {};
    const words = JSON.parse(readFileSync(file, "utf8")) as {
      cloudRunMicrosPerHour?: { description?: string };
    };
    const d = words.cloudRunMicrosPerHour?.description;
    return d ? { "setting.video.metering.cloudRunMicrosPerHour.description": d } : {};
  };
  const catalogue = (lang: string) => ({
    ...(JSON.parse(
      read(`../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
    ) as Record<string, string>),
    ...settingsVideo(lang),
  });
  const keys = [
    "console.video.processedIn.eu",
    "console.video.processedIn.us",
    "console.video.processedIn.body",
  ];
  it("are the owner's words in English", () => {
    const en = catalogue("en");
    assert.equal(en["console.video.processedIn.eu"], "Analysed on secure servers in the EU");
    assert.equal(en["console.video.processedIn.us"], "Analysed on secure servers in the US");
    assert.match(
      en["console.video.processedIn.body"] ?? "",
      /Video is hosted on Amazon Web Services in Milan, Italy, for now\. It returns to the Gulf when service there resumes\./,
    );
  });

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
  const BODY = "console.video.processedIn.body";
  const METERING = "setting.video.metering.cloudRunMicrosPerHour.description";
  /** What a reader of `lang` sees for `key`: the console's translator, English as the fallback. */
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

  it("name Milan, Italy in en and ar, never a vague region word (CTO 28 Nov; interim EU, ACA-3137)", () => {
    for (const lang of ["en", ...REVIEWED]) {
      const body = catalogue(lang)[BODY] ?? "";
      assert.match(body, /Milan|ميلانو|Милан/, lang);
      assert.doesNotMatch(body.toLowerCase(), /hosting|الاستضافة/, lang);
    }
  });

  it("are translated in ar: the titles, the body and the metering text", () => {
    const en = catalogue("en");
    for (const lang of REVIEWED) {
      const c = catalogue(lang);
      for (const k of [...keys, METERING]) {
        assert.ok(c[k], `${lang}: ${k}`);
        assert.notEqual(c[k], en[k], `${lang}: ${k} is translated`);
      }
      // ACA-3996: no CPU job runs in Doha; the operator line says "Milan, waiting for capacity".
      if (lang === "ar") {
        assert.doesNotMatch(
          c[METERING] ?? "",
          /الدوحة/,
          `${lang}: the metering text names no Doha`,
        );
        assert.match(c[METERING] ?? "", /ميلانو/, `${lang}: the metering text names Milan`);
      }
    }
    assert.doesNotMatch(en[METERING] ?? "", /\bDoha\b|me-central1/);
    assert.match(en[METERING] ?? "", /Milan, waiting for capacity/);
  });

  it("titles stay translated in the full newer catalogues (they name no place)", () => {
    const en = catalogue("en");
    for (const lang of ["fr", "es", "pt-BR", "ru"]) {
      const c = catalogue(lang);
      for (const k of ["console.video.processedIn.eu", "console.video.processedIn.us"]) {
        assert.ok(c[k], `${lang}: ${k}`);
        assert.notEqual(c[k], en[k], `${lang}: ${k} is translated`);
      }
    }
  });

  it("the thirteen other catalogues carry no body text: they fall back to English (ACA-2125)", () => {
    const en = catalogue("en");
    for (const lang of NEWER) {
      const c = catalogue(lang);
      assert.equal(BODY in c, false, `${lang}: ${BODY} falls back to English`);
      assert.equal(shown(lang, BODY), en[BODY], `${lang}: reads the English body`);
      // Plain text in every direction: the screen marks it (ACA-3020), never an isolate character.
      assert.doesNotMatch(translate(lang, BODY), /[\u2066-\u2069]/, lang);
      // ACA-3996: the metering text names no place any more, so it is ordinary operator words: a
      // language reads its own text or, without one, the English line; never Doha either way.
      assert.doesNotMatch(shown(lang, METERING), /\bDoha\b|me-central1/, lang);
    }
  });

  it("is still shown in full in de and zh-Hans: the translated title and the English body", () => {
    const en = catalogue("en");
    // Nothing in the notice depends on the language: only the server's place decides if it draws.
    assert.equal(processedAbroad("eu"), "eu");
    assert.equal(processedAbroad("us"), "us");
    assert.doesNotMatch(notice, /locale|lang|\.has\(/, "the notice never hides for a language");
    // Each while it still falls back (ACA-2624: a reviewed language reads its own body instead).
    const SHOWN_IN = (["de", "zh-Hans"] as const).filter((lang) => NEWER.includes(lang));
    for (const lang of SHOWN_IN) {
      const c = catalogue(lang);
      for (const k of ["console.video.processedIn.eu", "console.video.processedIn.us"]) {
        const title = shown(lang, k);
        assert.equal(title, c[k], `${lang}: ${k} is the ${lang} title`);
        assert.ok(title.trim().length > 0, `${lang}: ${k} is not empty`);
        assert.notEqual(title, en[k], `${lang}: ${k} is translated`);
      }
      const body = shown(lang, BODY);
      assert.equal(body, en[BODY], `${lang}: the body is the English line`);
      assert.notEqual(body, BODY, `${lang}: the body is a sentence, never the raw key`);
      assert.match(
        body,
        /Video is hosted on Amazon Web Services in Milan, Italy, for now\. It returns to the Gulf when service there resumes\./,
        lang,
      );
    }
  });
});
