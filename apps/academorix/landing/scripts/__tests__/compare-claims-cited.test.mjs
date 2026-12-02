/**
 * Guardrail (ACA-3056, ACA-3094; owner's claims rule, FIG-88, 2 Dec): a claim about a competitor on
 * the compare pages goes live only with a dated public source. What this test holds:
 *
 *   1. Every claim in `COMPETITOR_FACTS` has words, an `https://` public source and the
 *      `YYYY-MM-DD` day it was read or published there, no later than today
 *      (`uncitedCompetitorFacts` is empty).
 *   2. The check itself fails on a fixture without a date, without a source, with a plain `http://`
 *      or relative source, with a day that does not exist, and with a day in the future, and a
 *      fully cited fixture passes it.
 *   3. An uncited claim is cut, never softened: its cell is the neutral placeholder, and a page with
 *      one is not publishable.
 *   4. The connecting words of the pages, in English and Arabic, never name a competitor
 *      (they reach one only through `{name}`), so every sentence about one comes from the cited
 *      facts.
 *
 * Run: `node scripts/run-node-tests.mjs scripts/__tests__/compare-claims-cited.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const pages = await import(`${C}/compare-pages.constant.ts`);
const column = await import(`${C}/compare-column.constant.ts`);
const words = await import(`${C}/compare-words.constant.ts`);

const TODAY = "2026-12-02";

/** The gate a release runs: throws, naming each uncited claim, unless every claim is cited. */
function assertEveryClaimCited(facts) {
  const problems = pages.uncitedCompetitorFacts(facts, TODAY);
  assert.deepEqual(problems, [], `competitor claims without a dated public source: ${problems}`);
}

/** `COMPETITOR_FACTS`-shaped facts with one Spond pricing claim. */
const withPricing = (fact) => ({
  spond: { pricing: fact },
  "360player": {},
  teamsnap: {},
  tamarran: {},
});

const CITED = {
  text: "A cited sentence.",
  source: { url: "https://example.com/pricing", checkedOn: "2026-11-30" },
};

test("every competitor claim in the data has a source URL and a date", () => {
  assertEveryClaimCited(pages.COMPETITOR_FACTS);
  assert.deepEqual(pages.uncitedCompetitorFacts(), []);
});

test("the check fails on a claim without a date", () => {
  const noDate = withPricing({
    text: "A sentence.",
    source: { url: "https://example.com/pricing" },
  });
  assert.throws(() => assertEveryClaimCited(noDate), /spond pricing: no YYYY-MM-DD date/);
  assert.deepEqual(pages.citationProblems(noDate.spond.pricing, TODAY), ["no YYYY-MM-DD date"]);
});

test("the check fails on a claim without a public https source", () => {
  for (const source of [
    { checkedOn: "2026-11-30" },
    { url: "", checkedOn: "2026-11-30" },
    { url: "http://example.com/pricing", checkedOn: "2026-11-30" },
    { url: "/pricing", checkedOn: "2026-11-30" },
    { url: "https://localhost/pricing", checkedOn: "2026-11-30" },
  ])
    assert.deepEqual(
      pages.citationProblems({ text: "A sentence.", source }, TODAY),
      ["no https:// public source"],
      JSON.stringify(source),
    );
  assert.throws(() => assertEveryClaimCited(withPricing({ text: "A sentence." })), /no https/);
});

test("the check fails on a day that does not exist or has not come yet, and on no words", () => {
  const at = (checkedOn) => ({ text: "A sentence.", source: { url: CITED.source.url, checkedOn } });
  for (const day of ["2026-02-30", "30-11-2026", "2026-11", "yesterday"])
    assert.deepEqual(pages.citationProblems(at(day), TODAY), ["no YYYY-MM-DD date"], day);
  assert.deepEqual(pages.citationProblems(at("2026-12-03"), TODAY), [
    "a date after today (2026-12-03)",
  ]);
  assert.deepEqual(pages.citationProblems({ ...CITED, text: "  " }, TODAY), ["no words"]);
  assert.equal(pages.citationProblems(null, TODAY).length, 3);
});

test("a fully cited claim passes and is shown with its source", () => {
  assert.deepEqual(pages.citationProblems(CITED, TODAY), []);
  assertEveryClaimCited(withPricing(CITED));
  assert.deepEqual(pages.competitorCell("spond", "pricing", withPricing(CITED)), {
    kind: "fact",
    fact: CITED,
  });
});

test("an uncited claim is cut: its cell is the neutral placeholder, and its page cannot publish", () => {
  const noDate = withPricing({ text: "A sentence.", source: { url: CITED.source.url } });
  const noUrl = withPricing({ text: "A sentence.", source: { checkedOn: "2026-11-30" } });
  for (const facts of [noDate, noUrl]) {
    assert.deepEqual(pages.competitorCell("spond", "pricing", facts), { kind: "placeholder" });
    assert.equal(pages.isPublishable("spond", facts), false);
  }
  // Every topic cited: publishable; one topic's date taken away: not.
  const all = Object.fromEntries(column.COMPARE_TOPICS.map((t) => [t, CITED]));
  const full = { ...withPricing(CITED), spond: all };
  assert.equal(pages.isPublishable("spond", full), true);
  const gap = {
    ...full,
    spond: { ...all, video: { ...CITED, source: { url: CITED.source.url } } },
  };
  assert.equal(pages.isPublishable("spond", gap), false);
  // Nothing is published with a placeholder today.
  for (const id of pages.COMPETITOR_IDS)
    if (pages.COMPARE_PUBLISHED[id]) assert.ok(pages.isPublishable(id), `${id} published uncited`);
});

test("the connecting words never name a competitor: they reach one only through {name}", () => {
  const names = pages.COMPETITOR_IDS.map((id) => pages.COMPETITORS[id].name);
  const naming = (s, name) => new RegExp(`(?<![\\p{L}\\d])${name}(?![\\p{L}\\d])`, "iu").test(s);
  const strings = (copy) =>
    Object.entries(copy).flatMap(([k, v]) => (k === "topics" ? Object.values(v) : [v]));
  for (const locale of ["en", "ar"])
    for (const s of strings(words.COMPARE_COPY[locale]))
      for (const name of names) assert.ok(!naming(s, name), `${locale} copy names ${name}: ${s}`);
  for (const s of [
    ...Object.keys(words.COMPARE_COLUMN_AR),
    ...Object.values(words.COMPARE_COLUMN_AR),
  ])
    for (const name of names) assert.ok(!naming(s, name), `column words name ${name}`);
});
