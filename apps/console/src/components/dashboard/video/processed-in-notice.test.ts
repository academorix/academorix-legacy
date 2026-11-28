import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  processedAbroad,
  processedAbroadOf,
} from "../../../../../../packages/academorix/api/src/video.ts";

/*
 * "Analysed on secure servers in the EU" (ADR 0073 EU GPU addendum, owner decision 27 Nov 2026:
 * GPU processing in the EU, US fallback, always disclosed). The console draws `ProcessedInNotice`
 * from the server's `processedIn` beside every video analysis output (match review, highlight
 * reels, skills scores, trial-day results, assistant answers built from video output), and nothing
 * for Doha, the demo engine or a run that has not succeeded. Console tests run under node:test without a JSX transform, so the surfaces are
 * pinned by their source and the words by the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("./processed-in-notice.tsx");

describe("ProcessedInNotice", () => {
  it("draws only for the EU or the US, from the server's answer", () => {
    assert.match(
      notice,
      /const place = processedAbroad\(processedIn\);\s*if \(!place\) return null;/,
    );
    assert.doesNotMatch(notice, /runner/, "the notice never reads a runner name");
  });

  it("is the neutral Notice with the globe, a title and one line (never colour alone)", () => {
    assert.match(notice, /<Notice[\s\S]*kind="info"/);
    assert.match(notice, /icon=\{Globe\}/);
    assert.match(notice, /t\("console\.video\.processedIn\.eu"\)/);
    assert.match(notice, /t\("console\.video\.processedIn\.us"\)/);
    assert.match(notice, /\{t\("console\.video\.processedIn\.body"\)\}/);
  });

  it("shows on match review only beside results (review or approved), from the server's place", () => {
    const src = read("./match-review.tsx");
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
      "./highlight-queue.tsx",
      "./processed-in-notice",
      /<ProcessedInNotice className="mb-3" processedIn=\{r\.processedIn\} \/>/,
    ],
    [
      "the skills board and attempts",
      "./skills.tsx",
      "./processed-in-notice",
      /<ProcessedInNotice processedIn=\{processedAbroadOf\(\[d, \.\.\.d\.attempts\]\)\} \/>/,
    ],
    [
      "a trialist next to the outcome",
      "../trials/trial-video.tsx",
      "../video/processed-in-notice",
      /<ProcessedInNotice processedIn=\{q\.data\.trialist\.processedIn\} \/>/,
    ],
    [
      "the trial day's drawer (session, trialists, clips)",
      "../trials/trial-video.tsx",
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
    const src = read("../assistant/answer-blocks.tsx");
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
  const catalogue = (lang: string) =>
    JSON.parse(read(`../../../../../../packages/figentra/i18n/locales/${lang}.json`)) as Record<
      string,
      string
    >;
  const keys = [
    "console.video.processedIn.eu",
    "console.video.processedIn.us",
    "console.video.processedIn.body",
  ];
  it("are the owner's words in English", () => {
    const en = catalogue("en");
    assert.equal(en["console.video.processedIn.eu"], "Analysed on secure servers in the EU");
    assert.equal(en["console.video.processedIn.us"], "Analysed on secure servers in the US");
    assert.match(en["console.video.processedIn.body"] ?? "", /stays stored in Qatar \(Doha\)/);
  });

  it("name Qatar (Doha) in every catalogue, never a vague region word (CTO 28 Nov)", () => {
    for (const lang of ["en", "ar", "de", "es", "fr", "pt-BR", "ru", "tr", "zh-Hans"]) {
      const body = catalogue(lang)["console.video.processedIn.body"] ?? "";
      assert.match(body, /Doha|الدوحة|Доха|多哈/, lang);
      assert.doesNotMatch(body.toLowerCase(), /hosting|الاستضافة/, lang);
    }
  });

  it("are translated in every full catalogue", () => {
    const en = catalogue("en");
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"]) {
      const c = catalogue(lang);
      for (const k of keys) {
        assert.ok(c[k], `${lang}: ${k}`);
        assert.notEqual(c[k], en[k], `${lang}: ${k} is translated`);
      }
    }
  });
});
