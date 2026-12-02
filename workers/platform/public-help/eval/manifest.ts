/**
 * When the retrieval eval must run again (ACA-2994), the pure part. The embedding model
 * (`@cf/baai/bge-m3`) and the per-locale bars were measured over one corpus and one query set
 * (ADR 0083 A2). When the corpus or the queries move far enough from what the last eval measured,
 * the pick may no longer hold, so the check (`scripts/eval-due.ts`,
 * `pnpm academorix check public-help-eval`) fails with the one command to run.
 *
 * The manifest is what an eval measured: pages and chunks in total and per locale, a hash of every
 * object's key and body, and a hash of the query set. `eval:retrieval` writes it with the run's
 * scores to `eval/last-eval.json` (committed); the check builds the same manifest from the current
 * corpus and compares the two.
 *
 * A re-run is due when any of these holds:
 *   - a locale is added to or removed from the corpus;
 *   - the pages or the chunks change by more than `OVERALL_CHANGE_THRESHOLD` (20%);
 *   - one locale's pages change by more than `LOCALE_CHANGE_THRESHOLD` (30%);
 *   - the query set changed (a new wording is a new run: README "The retrieval eval").
 * A content change under the thresholds is reported, never failed: small edits do not move the
 * pick, and failing on them would make the check noise.
 *
 * Needs no secret and no network.
 */

import { createHash } from "node:crypto";

import type { PublicLocale } from "../src/locales.ts";
import type { EvalQuery } from "./queries.ts";
import { CHUNK_CHARS, chunkCorpus, type ModelReport, type Pick } from "./score.ts";

/**
 * The share of the whole corpus (pages, or chunks) that may change before the eval runs again:
 * more than 20% up or down. The CTO's figure (ACA-2994, 1 Dec 2026): at 156 pages that is about
 * 31 pages, roughly a new Help Centre section, which is where retrieval starts to compete with
 * pages the eval never saw.
 */
export const OVERALL_CHANGE_THRESHOLD = 0.2;

/**
 * The share of one locale's pages that may change before the eval runs again: more than 30% up
 * or down. Looser than the overall bar because a locale is smaller (Arabic held 37 pages), so a
 * few articles move it further; tighter would fail on every Help Centre batch.
 */
export const LOCALE_CHANGE_THRESHOLD = 0.3;

/** The one command that re-runs the eval (the CTO's, on a `wrangler login`; agents cannot). */
export const EVAL_COMMAND = "pnpm --filter @academorix/public-help-worker eval:retrieval";

/** The record's path inside the package (committed beside the eval). */
export const EVAL_RECORD_PATH = "eval/last-eval.json";

/** The note a baseline carries until an eval run replaces it. */
export const NOT_RECORDED = "eval not yet recorded";

/** One locale's size in the corpus. */
export interface LocaleCounts {
  pages: number;
  chunks: number;
}

/** What an eval measured: the corpus and the query set. */
export interface CorpusManifest {
  /** The manifest format. */
  version: 1;
  pages: number;
  /** Chunks at `chunkChars` (the eval's default chunk length). */
  chunks: number;
  chunkChars: number;
  /** Per corpus locale (a record read back may name any locale, so the key is a string). */
  locales: Record<string, LocaleCounts>;
  /** SHA-256 over every object's key and body, in key order. */
  contentHash: string;
  /** SHA-256 over the query set (id, text and expected keys). */
  queriesHash: string;
}

/** One model's scores, as the record keeps them. */
export interface EvalModelSummary {
  model: string;
  modelId: string;
  prefixed: boolean;
  meanRecall: number;
  pass: boolean;
  /** recall@5 per locale. */
  recall: Record<string, number>;
}

/** The scores of the run that measured the manifest. */
export interface EvalSummary {
  ranAt: string;
  /** The picked model's short name; null when none passed. */
  pick: string | null;
  reason: string;
  chunkChars: number;
  models: EvalModelSummary[];
}

/** `eval/last-eval.json`: the manifest of the last eval and its scores (null before any record). */
export interface EvalRecord {
  manifest: CorpusManifest;
  eval: EvalSummary | null;
  /** Why `eval` is null (a baseline written from the corpus, not by a run). */
  note?: string;
}

/** A corpus object, as the manifest reads it. */
export interface ManifestObject {
  key: string;
  body: string;
  locale: PublicLocale;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * The manifest of a corpus and a query set.
 *
 * @param objects - the built corpus objects.
 * @param queries - the eval's query set.
 * @param chunkChars - the chunk length (the eval's default).
 * @returns the counts per locale and the two hashes.
 */
export function corpusManifest(
  objects: readonly ManifestObject[],
  queries: readonly EvalQuery[],
  chunkChars = CHUNK_CHARS,
): CorpusManifest {
  const sorted = [...objects].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const locales: Record<string, LocaleCounts> = {};
  let chunks = 0;
  for (const o of sorted) {
    const n = chunkCorpus([o], chunkChars).length;
    const counts = (locales[o.locale] ??= { pages: 0, chunks: 0 });
    counts.pages++;
    counts.chunks += n;
    chunks += n;
  }
  return {
    version: 1,
    pages: sorted.length,
    chunks,
    chunkChars,
    locales: Object.fromEntries(Object.entries(locales).sort(([a], [b]) => (a < b ? -1 : 1))),
    contentHash: sha256(sorted.map((o) => `${o.key}\n${o.body}`).join("\0")),
    queriesHash: sha256(JSON.stringify(queries.map((q) => [q.id, q.text, q.expected]))),
  };
}

/** The scores of an eval run, for the record. */
export function evalSummary(
  reports: readonly ModelReport[],
  pick: Pick,
  ranAt: string,
  chunkChars: number,
): EvalSummary {
  return {
    ranAt,
    pick: pick.model,
    reason: pick.reason,
    chunkChars,
    models: reports.map((r) => ({
      model: r.model,
      modelId: r.modelId,
      prefixed: r.prefixed,
      meanRecall: r.meanRecall,
      pass: r.pass,
      recall: Object.fromEntries(r.locales.map((l) => [l.locale, l.recall])),
    })),
  };
}

/**
 * How far a count moved, as a share of what was recorded (0.25 = 25%). From zero, any growth is
 * an infinite change.
 */
export function relativeChange(recorded: number, current: number): number {
  if (recorded === current) return 0;
  if (recorded === 0) return Number.POSITIVE_INFINITY;
  return Math.abs(current - recorded) / recorded;
}

const pct = (x: number) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : "new");

/**
 * Why the eval must run again; empty when the recorded measurement still holds.
 *
 * @param recorded - the manifest of the last eval (or the baseline).
 * @param current - the manifest of the corpus now.
 * @returns one line per reason.
 */
export function evalRerunReasons(recorded: CorpusManifest, current: CorpusManifest): string[] {
  const reasons: string[] = [];
  const before = Object.keys(recorded.locales);
  const now = Object.keys(current.locales);
  for (const l of now)
    if (!before.includes(l)) reasons.push(`locale ${l} added (${current.locales[l]?.pages} pages)`);
  for (const l of before) if (!now.includes(l)) reasons.push(`locale ${l} removed`);
  const pages = relativeChange(recorded.pages, current.pages);
  if (pages > OVERALL_CHANGE_THRESHOLD)
    reasons.push(
      `pages ${recorded.pages} -> ${current.pages} (${pct(pages)}, over ${pct(OVERALL_CHANGE_THRESHOLD)})`,
    );
  const chunks = relativeChange(recorded.chunks, current.chunks);
  if (chunks > OVERALL_CHANGE_THRESHOLD)
    reasons.push(
      `chunks ${recorded.chunks} -> ${current.chunks} (${pct(chunks)}, over ${pct(OVERALL_CHANGE_THRESHOLD)})`,
    );
  for (const l of now) {
    const was = recorded.locales[l];
    const is = current.locales[l];
    if (!was || !is) continue;
    const change = relativeChange(was.pages, is.pages);
    if (change > LOCALE_CHANGE_THRESHOLD)
      reasons.push(
        `${l} pages ${was.pages} -> ${is.pages} (${pct(change)}, over ${pct(LOCALE_CHANGE_THRESHOLD)})`,
      );
  }
  if (recorded.queriesHash !== current.queriesHash)
    reasons.push("the query set changed (eval/queries.ts)");
  return reasons;
}

const isCounts = (v: unknown): v is LocaleCounts =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as LocaleCounts).pages === "number" &&
  typeof (v as LocaleCounts).chunks === "number";

/**
 * The record read back from `eval/last-eval.json`, or null when it is not one.
 *
 * @param raw - the parsed JSON.
 */
export function parseEvalRecord(raw: unknown): EvalRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { manifest, eval: run } = raw as { manifest?: unknown; eval?: unknown };
  if (typeof manifest !== "object" || manifest === null) return null;
  const m = manifest as Partial<CorpusManifest>;
  if (
    m.version !== 1 ||
    typeof m.pages !== "number" ||
    typeof m.chunks !== "number" ||
    typeof m.contentHash !== "string" ||
    typeof m.queriesHash !== "string" ||
    typeof m.locales !== "object" ||
    m.locales === null ||
    !Object.values(m.locales).every(isCounts)
  )
    return null;
  if (run !== null && typeof run !== "object") return null;
  return raw as EvalRecord;
}

/** The check's answer. */
export interface EvalDueResult {
  /** False when the eval must run again, or the record is missing or unreadable. */
  ok: boolean;
  /** What to print (the command on a failure). */
  message: string;
}

/**
 * Compare the current corpus with the record of the last eval.
 *
 * @param raw - the parsed `eval/last-eval.json`, or null when the file is missing.
 * @param current - the manifest of the corpus now.
 * @param where - the record's path, for the messages.
 * @returns ok with a summary, or a failure that ends with the one command to run.
 */
export function checkEvalDue(
  raw: unknown,
  current: CorpusManifest,
  where = EVAL_RECORD_PATH,
): EvalDueResult {
  if (raw === null || raw === undefined)
    return {
      ok: false,
      message:
        `public-help eval: no eval manifest at ${where}, so nothing says what the last retrieval eval measured.\n` +
        `Run the eval (it writes the file; commit it):\n  ${EVAL_COMMAND}\n` +
        `Only if no eval record exists at all, write a baseline from the current corpus instead:\n` +
        `  pnpm --filter @academorix/public-help-worker eval:due -- --write-baseline`,
    };
  const record = parseEvalRecord(raw);
  if (!record)
    return {
      ok: false,
      message: `public-help eval: ${where} is not an eval record (manifest version 1 with pages, chunks, locales and both hashes); re-run the eval to rewrite it:\n  ${EVAL_COMMAND}`,
    };
  const reasons = evalRerunReasons(record.manifest, current);
  const measured = record.eval
    ? `the eval of ${record.eval.ranAt}`
    : `the baseline (${NOT_RECORDED})`;
  if (reasons.length)
    return {
      ok: false,
      message:
        `public-help eval: the corpus moved too far from ${measured}; the retrieval eval must run again:\n` +
        reasons.map((r) => `  - ${r}`).join("\n") +
        `\nRun (the CTO, with wrangler login; commit the ${where} it writes):\n  ${EVAL_COMMAND}`,
    };
  const counts = Object.entries(current.locales)
    .map(([l, c]) => `${l} ${c.pages}`)
    .join(", ");
  const drift =
    record.manifest.contentHash === current.contentHash
      ? "content unchanged"
      : "content changed within the thresholds";
  return {
    ok: true,
    message: `public-help eval: current against ${measured}: ${current.pages} pages (${counts}), ${current.chunks} chunks; ${drift}.`,
  };
}
