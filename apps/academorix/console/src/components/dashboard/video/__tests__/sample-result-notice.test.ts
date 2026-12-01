import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { anySampleResult } from "../../../../../../../../packages/academorix/api/src/core/vision/video.ts";

/*
 * "Sample result" (vision engine G-15): every console surface that shows video analysis output
 * draws `SampleResultNotice` from the server's `sample` mark, and the notice draws nothing when
 * the mark is false. Console tests run under node:test without a JSX transform, so the surfaces
 * are pinned by their source (as kit-adoption tests do) and the label's text by the catalogues.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const notice = read("../sample-result-notice.tsx");

/** Each surface and the server mark it passes. */
const SURFACES: readonly (readonly [string, RegExp])[] = [
  // Match review: identities, stats, plan against actual, events timeline and moments (one page).
  ["../match-review.tsx", /<SampleResultNotice sample=\{m\.sample\} \/>/],
  // Coach highlight queue: one notice per reel.
  ["../highlight-queue.tsx", /<SampleResultNotice[^>]*sample=\{r\.sample\}/],
  // Skills challenge: the board's mark or any attempt's.
  ["../skills.tsx", /sample=\{d\.sample \|\| anySampleResult\(d\.attempts\)\}/],
  // Trial day: the session drawer and the trialist's section (registration review too).
  ["../../trials/trial-video.tsx", /sample=\{q\.data\.trialist\.sample\}/],
  ["../../trials/trial-video.tsx", /anySampleResult\(\[\s*s\.session,\s*\.\.\.s\.trialists/],
];

describe("SampleResultNotice", () => {
  it("renders nothing unless the server marked the result a sample", () => {
    assert.match(notice, /if \(!sample\) return null;/);
    assert.doesNotMatch(notice, /runner/, "the notice never reads a runner name");
  });

  it("is the neutral Notice with an icon, a title and one line (never colour alone)", () => {
    assert.match(notice, /<Notice[\s\S]*kind="info"/);
    assert.match(notice, /icon=\{Flask\}/);
    assert.match(notice, /title=\{t\("console\.video\.sampleResult\.title"\)\}/);
    assert.match(notice, /\{t\("console\.video\.sampleResult\.body"\)\}/);
  });

  for (const [file, mark] of SURFACES)
    it(`shows on ${file.replace(/^.*\//, "")} from the server's mark`, () => {
      const src = read(file);
      assert.match(
        src,
        /import \{ SampleResultNotice \} from "(\.\/|\.\.\/video\/)sample-result-notice";/,
      );
      assert.match(src, mark);
      assert.doesNotMatch(src, /runner === "fake"/, "a screen never works the mark out itself");
    });
});

describe("anySampleResult (the server marks folded over a list)", () => {
  it("is true when any result is marked, false otherwise", () => {
    assert.equal(anySampleResult([{ sample: false }, { sample: true }]), true);
    assert.equal(anySampleResult([{ sample: false }, null, undefined]), false);
    assert.equal(anySampleResult([]), false);
    assert.equal(anySampleResult(null), false);
  });
});

describe("the label's words", () => {
  const catalogue = (lang: string) =>
    JSON.parse(
      read(`../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
    ) as Record<string, string>;
  it("are in English and every full catalogue", () => {
    const en = catalogue("en");
    assert.equal(en["console.video.sampleResult.title"], "Sample result");
    assert.equal(
      en["console.video.sampleResult.body"],
      "Made by the demo engine, not from your video.",
    );
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"]) {
      const c = catalogue(lang);
      for (const k of ["console.video.sampleResult.title", "console.video.sampleResult.body"]) {
        assert.ok(c[k], `${lang}: ${k}`);
        assert.notEqual(c[k], en[k], `${lang}: ${k} is translated`);
      }
    }
  });
});

describe("the assistant's answer (G-15 follow-up)", () => {
  it("shows the notice from the server's sample block, first", () => {
    const src = read("../../assistant/answer-blocks.tsx");
    assert.match(
      src,
      /import \{ SampleResultNotice \} from "@\/components\/dashboard\/video\/sample-result-notice";/,
    );
    assert.match(src, /const sample = blocks\.some\(\(x\) => x\.kind === "sample"\);/);
    assert.match(
      src,
      /data-testid="assistant-blocks">\s*<SampleResultNotice sample=\{sample\} \/>/,
    );
    assert.doesNotMatch(src, /runner === "fake"/);
  });
});

describe("a sample never leaves video-analysis (G-15 follow-up)", () => {
  it("sharing a sample says it isn't added to progress", () => {
    const src = read("../match-review.tsx");
    assert.match(src, /done\.sample \? t\("console\.video\.sharedSample"\)/);
    assert.match(src, /m\.sample \? \([\s\S]*t\("console\.video\.sampleNotOnProgress"\)/);
  });

  it("a sample moment previews but never opens in Coach Studio, and says why", () => {
    const src = read("../moment.tsx");
    assert.match(src, /isDisabled=\{!q\.data \|\| !q\.data\.surfaceId \|\| q\.data\.sample\}/);
    assert.match(src, /q\.data\?\.sample \? \([\s\S]*t\("console\.video\.moment\.sampleRefused"\)/);
  });

  it("accepting a sample skills score says it stays off progress", () => {
    assert.match(read("../skills.tsx"), /done\.sample\s*\? t\("console\.skills\.acceptedSample"\)/);
  });

  it("the words are in English and every full catalogue", () => {
    const catalogue = (lang: string) =>
      JSON.parse(
        read(`../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
      ) as Record<string, string>;
    const keys = [
      "console.video.sharedSample",
      "console.video.sampleNotOnProgress",
      "console.video.moment.sampleRefused",
      "console.skills.acceptedSample",
    ];
    const en = catalogue("en");
    for (const k of keys) assert.match(en[k] ?? "", /sample/i, k);
    for (const lang of ["ar", "ru", "fr", "es", "pt-BR"])
      for (const k of keys) {
        const c = catalogue(lang);
        assert.ok(c[k], `${lang}: ${k}`);
        assert.notEqual(c[k], en[k], `${lang}: ${k} is translated`);
      }
  });
});
