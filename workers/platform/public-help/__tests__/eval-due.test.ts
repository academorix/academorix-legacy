/**
 * When the retrieval eval must run again (ACA-2994): the manifest, the thresholds and the check's
 * messages. Synthetic corpora only; nothing is embedded and nothing calls Cloudflare.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EVAL_COMMAND,
  LOCALE_CHANGE_THRESHOLD,
  OVERALL_CHANGE_THRESHOLD,
  checkEvalDue,
  corpusManifest,
  evalRerunReasons,
  parseEvalRecord,
  relativeChange,
  type EvalRecord,
  type ManifestObject,
} from "../eval/manifest.ts";
import { evalQueries } from "../eval/queries.ts";
import { PUBLIC_LOCALES, type PublicLocale } from "../src/locales.ts";

const QUERIES = evalQueries(PUBLIC_LOCALES);

/** A corpus of `n` pages per locale, each one chunk long. */
function corpus(counts: Partial<Record<PublicLocale, number>>, edit = ""): ManifestObject[] {
  const out: ManifestObject[] = [];
  for (const [locale, n] of Object.entries(counts) as [PublicLocale, number][]) {
    for (let i = 0; i < n; i++) {
      const url = `https://help.academorix.com/${locale}/page-${i}`;
      out.push({
        key: `${locale}/help.academorix.com/${locale}/page-${i}.md`,
        locale,
        body: `# Page ${i}\n\nSource: ${url}\n\nWhat page ${i} says.${i === 0 ? edit : ""}\n`,
      });
    }
  }
  return out;
}

const record = (counts: Partial<Record<PublicLocale, number>>): EvalRecord => ({
  manifest: corpusManifest(corpus(counts), QUERIES),
  eval: null,
  note: "eval not yet recorded",
});

test("the thresholds are the CTO's: 20% overall, 30% in a locale", () => {
  assert.equal(OVERALL_CHANGE_THRESHOLD, 0.2);
  assert.equal(LOCALE_CHANGE_THRESHOLD, 0.3);
  assert.equal(EVAL_COMMAND, "pnpm --filter @academorix/public-help-worker eval:retrieval");
});

test("eval due: an unchanged corpus passes", () => {
  const result = checkEvalDue(
    record({ en: 100, ar: 40 }),
    corpusManifest(corpus({ en: 100, ar: 40 }), QUERIES),
  );
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /140 pages \(ar 40, en 100\)/);
  assert.match(result.message, /content unchanged/);
  assert.match(result.message, /eval not yet recorded/);
});

test("eval due: an edit and a few pages under the thresholds pass, and say the content changed", () => {
  const result = checkEvalDue(
    record({ en: 100, ar: 40 }),
    corpusManifest(corpus({ en: 105, ar: 42 }, " New line."), QUERIES),
  );
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /content changed within the thresholds/);
});

test("eval due: a 25% change overall fails with the eval command", () => {
  // en 100 -> 125 and ar 40 -> 50: each locale moves 25% (under 30%), the whole corpus 25%.
  const result = checkEvalDue(
    record({ en: 100, ar: 40 }),
    corpusManifest(corpus({ en: 125, ar: 50 }), QUERIES),
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /pages 140 -> 175 \(25%, over 20%\)/);
  assert.doesNotMatch(result.message, /en pages|ar pages/);
  assert.ok(result.message.trimEnd().endsWith(EVAL_COMMAND), result.message);
});

test("eval due: a 35% change in one locale fails", () => {
  // ar 40 -> 54 (35%); the whole corpus moves only 10%.
  const result = checkEvalDue(
    record({ en: 100, ar: 40 }),
    corpusManifest(corpus({ en: 100, ar: 54 }), QUERIES),
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /ar pages 40 -> 54 \(35%, over 30%\)/);
  assert.doesNotMatch(result.message, /^ {2}- pages/m);
  assert.ok(result.message.trimEnd().endsWith(EVAL_COMMAND), result.message);
});

test("eval due: a manifest missing gives a clear message with the command", () => {
  const result = checkEvalDue(null, corpusManifest(corpus({ en: 1 }), QUERIES));
  assert.equal(result.ok, false);
  assert.match(result.message, /no eval manifest at eval\/last-eval\.json/);
  assert.ok(result.message.includes(EVAL_COMMAND), result.message);
  assert.match(result.message, /--write-baseline/);
});

test("eval due: an unreadable record fails and names the command", () => {
  const current = corpusManifest(corpus({ en: 1 }), QUERIES);
  for (const raw of [{ unreadable: true }, { manifest: { version: 2 } }, "x"]) {
    const result = checkEvalDue(raw, current);
    assert.equal(result.ok, false);
    assert.match(result.message, /is not an eval record/);
    assert.ok(result.message.trimEnd().endsWith(EVAL_COMMAND));
  }
});

test("eval due: a locale added or removed is due at any size", () => {
  const before = corpusManifest(corpus({ en: 100, ar: 40 }), QUERIES);
  assert.deepEqual(
    evalRerunReasons(before, corpusManifest(corpus({ en: 100, ar: 40, fr: 3 }), QUERIES)),
    ["locale fr added (3 pages)"],
  );
  assert.deepEqual(evalRerunReasons(before, corpusManifest(corpus({ en: 100 }), QUERIES)), [
    "locale ar removed",
    "pages 140 -> 100 (29%, over 20%)",
    "chunks 140 -> 100 (29%, over 20%)",
  ]);
});

test("eval due: a changed query set is due", () => {
  const objects = corpus({ en: 10 });
  const before = corpusManifest(objects, QUERIES);
  const reworded = QUERIES.map((q, i) => (i === 0 ? { ...q, text: `${q.text}?` } : q));
  assert.deepEqual(evalRerunReasons(before, corpusManifest(objects, reworded)), [
    "the query set changed (eval/queries.ts)",
  ]);
});

test("the manifest counts per locale and hashes in key order", () => {
  const objects = corpus({ en: 3, ar: 2 });
  const m = corpusManifest(objects, QUERIES);
  assert.equal(m.pages, 5);
  assert.equal(m.chunks, 5);
  assert.deepEqual(m.locales, { ar: { pages: 2, chunks: 2 }, en: { pages: 3, chunks: 3 } });
  assert.equal(corpusManifest([...objects].reverse(), QUERIES).contentHash, m.contentHash);
  assert.notEqual(
    corpusManifest(corpus({ en: 3, ar: 2 }, "!"), QUERIES).contentHash,
    m.contentHash,
  );
  assert.ok(parseEvalRecord({ manifest: m, eval: null }));
});

test("relative change: from zero any growth is new", () => {
  assert.equal(relativeChange(0, 0), 0);
  assert.equal(relativeChange(0, 1), Number.POSITIVE_INFINITY);
  assert.equal(relativeChange(40, 54), 0.35);
  assert.equal(relativeChange(100, 80), 0.2);
});
