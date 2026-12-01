import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * "Ask about this match" and the match moment panel follow the server's region rule, never their
 * own (ACA-2502, follow-up to ACA-1399 and ACA-1422). The server folds the rule into its
 * `videoAsk` answer: a US academy by the flag alone, any other data region only while the
 * academy's own setting `ai.video.ask.outsideUs` is on, an unknown region never. The panel shows
 * the action from that answer alone, reads no region and no setting, and no catalogue gives these
 * screens words about a US region. Console tests run under node:test without a JSX transform, so
 * the screen is pinned by its source and the words by every catalogue.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const root = "../../../../../../";
type Catalogue = Record<string, string>;
const catalogue = (file: string): Catalogue =>
  JSON.parse(read(`${root}packages/figentra/i18n/${file}`));
const screen = read("../moment.tsx");
/** The screen's code without its comments (the comments may name the rule; the code may not). */
const code = screen.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("Ask about this match follows the server's videoAsk answer only", () => {
  it("is shown from the availability answer, nothing else", () => {
    assert.match(code, /availability\.data\?\.features\?\.videoAsk === true/);
  });

  it("reads no region, no region setting and no region list itself", () => {
    for (const banned of [
      /\bregion\b/,
      /dataRegion/i,
      /academyDataRegion/,
      /outsideUs/,
      /allowedRegions/,
      /VIDEO_ASK_REGION/,
      /useAdminRegions/,
      /ai\.video\.ask\./,
      /["'](?:us|uae|ksa|bhr)["']/,
    ])
      assert.doesNotMatch(code, banned, `the screen decides by region: ${banned.source}`);
  });

  it("documents the server's rule, not the retired wording", () => {
    assert.match(screen, /`ai\.video\.ask\.outsideUs`/);
    assert.match(screen, /an unknown region is always refused/);
    assert.doesNotMatch(screen, /US-region/);
    assert.doesNotMatch(screen, /AI is on for every academy, UAE included/);
    assert.doesNotMatch(screen, /allowedRegions/);
  });
});

describe("no catalogue gives the match moment screens region words", () => {
  const config: { source: string; targets: string[]; partialTargets: string[] } = JSON.parse(
    read(`${root}packages/figentra/i18n/check.config.json`),
  );
  const files = [config.source, ...config.targets, ...config.partialTargets];
  /** The United States or a region, in each catalogue's language. */
  const REGION_WORDS =
    /\bUS\b|\bU\.S\.|\bUSA\b|United States|\bregions?\b|Vereinigten? Staaten|\bRegion|États-Unis|Etats-Unis|région|Estados Unidos|EE\. ?UU|\bEUA\b|região|región|rehiyon|\bABD\b|Amerika|bölge|США|Соединённ|Соединенн|регион|الولايات المتحدة|أمريكا|الأمريكي|منطقة|امریکہ|ریاستہائے متحدہ|آمریکا|ایالات متحده|منطقه|अमेरिका|संयुक्त राज्य|যুক্তরাষ্ট্র|আমেরিকা|অঞ্চল|അമേരിക്ക|യുഎസ്|美国|地区|区域/;
  const SCREEN_KEYS = /^(?:console|mobile)\.video\.(?:ask|moment)\./;

  it("checks all 15 catalogues", () => {
    assert.equal(new Set(files).size, 15);
  });

  for (const file of files)
    it(`${file.replace(/^.*\//, "")}: the moment and ask words name no US region`, () => {
      const named = Object.entries(catalogue(file))
        .filter(([key, words]) => SCREEN_KEYS.test(key) && REGION_WORDS.test(words))
        .map(([key]) => key);
      assert.deepEqual(named, [], file);
    });

  it("the English words are there to check (the pattern is not vacuous)", () => {
    assert.equal(catalogue(config.source)["console.video.ask.action"], "Ask about this match");
    assert.match("Only for US-region academies", REGION_WORDS);
    assert.match("Nur in den Vereinigten Staaten", REGION_WORDS);
    assert.match("Только для академий в США", REGION_WORDS);
    assert.match("متاح فقط للأكاديميات في الولايات المتحدة", REGION_WORDS);
  });
});
