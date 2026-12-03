import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * "Ask about this match" and the match-moment section on the phone follow the server's region
 * rule, never their own (ACA-2502, follow-up to ACA-1399 and ACA-1422). The server folds the rule
 * into its `videoAsk` answer: a US academy by the flag alone, any other data region only while the
 * academy's own setting `ai.video.ask.outsideUs` is on, an unknown region never. The section shows
 * the action from that answer (and the role rule) alone, reads no region and no setting, and no
 * catalogue gives these screens words about a US region. Pinned by the source, as the kit adoption
 * tests do, and by every catalogue.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const root = "../../../../../../../";
type Catalogue = Record<string, string>;
const catalogue = (file: string): Catalogue =>
  JSON.parse(read(`${root}packages/figentra/i18n/${file}`));
const screen = read("../match-moment.tsx");
/** The screen's code without its comments (the comments may name the rule; the code may not). */
const code = screen.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("Ask about this match follows the server's videoAsk answer only", () => {
  it("is shown from the availability answer and the role rule, nothing else", () => {
    expect(code).toMatch(
      /if \(availability\.data\?\.features\?\.videoAsk !== true \|\| aiNotForRole\(availability\.data\)\)/,
    );
  });

  it.each([
    /\bregion\b/,
    /dataRegion/i,
    /academyDataRegion/,
    /outsideUs/,
    /allowedRegions/,
    /VIDEO_ASK_REGION/,
    /useAdminRegions/,
    /ai\.video\.ask\./,
    /["'](?:us|uae|ksa|bhr)["']/,
  ])("reads no region, region setting or region list itself (%s)", (banned) => {
    expect(code).not.toMatch(banned);
  });

  it("documents the server's rule, not the retired wording", () => {
    expect(screen).toMatch(/`ai\.video\.ask\.outsideUs`/);
    expect(screen).toMatch(/always refused/);
    expect(screen).not.toMatch(/US-region/);
    expect(screen).not.toMatch(/AI is on for every academy, UAE included/);
    expect(screen).not.toMatch(/allowedRegions/);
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
    expect(new Set(files).size).toBe(15);
  });

  it.each(files)("%s: the moment and ask words name no US region", (file) => {
    const named = Object.entries(catalogue(file))
      .filter(([key, words]) => SCREEN_KEYS.test(key) && REGION_WORDS.test(words))
      .map(([key]) => key);
    expect(named, file).toEqual([]);
  });

  it("the words are there to check (the pattern is not vacuous)", () => {
    expect(catalogue(config.source)["mobile.video.ask.action"]).toBe("Ask about this match");
    expect("Only for US-region academies").toMatch(REGION_WORDS);
    expect("Nur in den Vereinigten Staaten").toMatch(REGION_WORDS);
    expect("Только для академий в США").toMatch(REGION_WORDS);
    expect("متاح فقط للأكاديميات في الولايات المتحدة").toMatch(REGION_WORDS);
  });
});
