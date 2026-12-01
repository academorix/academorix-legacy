/**
 * The retrieval eval's scoring, the pure part (ADR 0083, S4 addendum A2): chunk the corpus, embed
 * chunks and queries with a candidate model, rank the corpus pages for each query by their best
 * chunk, and score recall@5 per locale against the addendum's thresholds.
 *
 * The embedder is passed in, so the tests (and `--fake`) run it with no cloud call; the runner
 * (scripts/eval-retrieval.ts) passes the eval Worker's Workers AI binding for the real run.
 */

import { PUBLIC_LOCALES, type PublicLocale } from "../src/locales.ts";
import type { EvalQuery } from "./queries.ts";

/** A candidate embedding model, by its short name. */
export type EmbeddingModelKey = "embeddinggemma" | "bge-m3" | "embeddinggemma-2";

/**
 * The task prefixes a model is trained with: prepended to every query and every corpus chunk
 * when the run asks for them (`--prefixes`), never otherwise.
 */
export interface TaskPrefixes {
  /** Put before each query. */
  query: string;
  /** Put before each corpus chunk. */
  document: string;
}

/** A candidate embedding model on Workers AI. */
export interface EmbeddingModel {
  key: EmbeddingModelKey;
  /** The Workers AI model id. */
  id: string;
  /** The model's recommended task prefixes, when it has them. */
  taskPrefixes?: TaskPrefixes;
}

/**
 * EmbeddingGemma's retrieval prompts from its model card: "task: search result | query: " before
 * a query, "title: none | text: " before a document (the chunk already starts with its title).
 */
export const EMBEDDINGGEMMA_PREFIXES: TaskPrefixes = {
  query: "task: search result | query: ",
  document: "title: none | text: ",
};

/**
 * The candidates. The addendum named the first two; AI Search then refused
 * `@cf/google/embeddinggemma-300m` for new instances (deprecated, pointing to
 * `@cf/google/embeddinggemma-2`), so the third reproduces the CTO's run of its successor, plain
 * and with `--prefixes`. The outcome (ADR 0083 A2, 1 Dec 2026): `@cf/baai/bge-m3`.
 */
export const EMBEDDING_MODELS: Readonly<Record<EmbeddingModelKey, EmbeddingModel>> = {
  embeddinggemma: { key: "embeddinggemma", id: "@cf/google/embeddinggemma-300m" },
  "bge-m3": { key: "bge-m3", id: "@cf/baai/bge-m3" },
  "embeddinggemma-2": {
    key: "embeddinggemma-2",
    id: "@cf/google/embeddinggemma-2",
    taskPrefixes: EMBEDDINGGEMMA_PREFIXES,
  },
};

/** Every candidate's short name, in the order the report lists them. */
export const EMBEDDING_MODEL_KEYS = [
  "embeddinggemma",
  "bge-m3",
  "embeddinggemma-2",
] as const satisfies readonly EmbeddingModelKey[];

/** The model the CTO picked from the eval (ADR 0083 A2 outcome, 1 Dec 2026). */
export const PICKED_MODEL: EmbeddingModelKey = "bge-m3";

/** Whether a value is a candidate's short name. */
export function isEmbeddingModelKey(v: unknown): v is EmbeddingModelKey {
  return typeof v === "string" && Object.hasOwn(EMBEDDING_MODELS, v);
}

/** How many pages a query may retrieve (recall@K). */
export const TOP_K = 5;

/** The locales held to the higher bar (A2): Arabic, Urdu, Malayalam and Chinese. */
export const STRICT_LOCALES = [
  "ar",
  "ur",
  "ml",
  "zh-Hans",
] as const satisfies readonly PublicLocale[];

/** The higher bar, for the strict locales. */
export const STRICT_THRESHOLD = 0.8;

/** The bar for every other locale. */
export const DEFAULT_THRESHOLD = 0.7;

const STRICT: ReadonlySet<string> = new Set(STRICT_LOCALES);

/** The recall@5 a locale must reach for a model to pass. */
export function thresholdFor(locale: PublicLocale): number {
  return STRICT.has(locale) ? STRICT_THRESHOLD : DEFAULT_THRESHOLD;
}

/** One piece of a corpus object, as the embedder sees it. */
export interface Chunk {
  /** The corpus object key the chunk came from. */
  key: string;
  text: string;
}

/** A corpus object to chunk. */
export interface ChunkSource {
  key: string;
  body: string;
}

/** The default chunk length, in characters (about AI Search's default chunk in English). */
export const CHUNK_CHARS = 1000;

/**
 * Split each object into chunks on line ends: every chunk starts with the object's first line (its
 * title) so it keeps its page's subject, then takes lines while it stays within `maxChars`; the
 * last line of a chunk opens the next one when it fits (a small overlap). A line longer than
 * `maxChars` is cut first, so no chunk is longer than the title plus `maxChars`.
 *
 * @param objects - the corpus objects.
 * @param maxChars - the longest chunk, in characters.
 * @returns the chunks, object by object.
 */
export function chunkCorpus(objects: readonly ChunkSource[], maxChars = CHUNK_CHARS): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { key, body } of objects) {
    const lines = body.split("\n").filter((l) => l.trim());
    const title = lines[0] ?? "";
    const rest: string[] = [];
    for (const line of lines.slice(1)) {
      for (let i = 0; i < line.length; i += maxChars) rest.push(line.slice(i, i + maxChars));
    }
    if (!rest.length) {
      chunks.push({ key, text: title.slice(0, maxChars) });
      continue;
    }
    let current = [title];
    let size = title.length;
    let added = 0;
    for (const line of rest) {
      if (added && size + 1 + line.length > maxChars) {
        chunks.push({ key, text: current.join("\n") });
        const carry = current.at(-1)!;
        const keep = title.length + carry.length + line.length + 2 <= maxChars;
        current = keep ? [title, carry] : [title];
        size = current.join("\n").length;
        added = 0;
      }
      current.push(line);
      size += 1 + line.length;
      added++;
    }
    chunks.push({ key, text: current.join("\n") });
  }
  return chunks;
}

/** The cosine similarity of two vectors (0 when either is all zero). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** A chunk with its vector. */
export interface EmbeddedChunk {
  key: string;
  vector: readonly number[];
}

/**
 * The corpus pages a query retrieves: each page scored by its best chunk, highest first, ties by
 * key, the first `k` pages.
 *
 * @param query - the query's vector.
 * @param chunks - every chunk's vector.
 * @param k - how many pages to keep.
 * @returns the page keys.
 */
export function rankPages(
  query: readonly number[],
  chunks: readonly EmbeddedChunk[],
  k = TOP_K,
): string[] {
  const best = new Map<string, number>();
  for (const c of chunks) {
    const s = cosine(query, c.vector);
    const prev = best.get(c.key);
    if (prev === undefined || s > prev) best.set(c.key, s);
  }
  return [...best]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, k)
    .map(([key]) => key);
}

/** Embeds a batch of texts with a model; one vector per text, in order. */
export type Embedder = (model: EmbeddingModel, texts: readonly string[]) => Promise<number[][]>;

/** One query's outcome. */
export interface QueryResult {
  id: string;
  intent: string;
  locale: PublicLocale;
  /** Whether an expected key is in the top five. */
  hit: boolean;
  /** The pages retrieved, best first. */
  top: string[];
}

/** One locale's score for a model. */
export interface LocaleScore {
  locale: PublicLocale;
  queries: number;
  hits: number;
  recall: number;
  threshold: number;
  pass: boolean;
}

/** One model's whole run. */
export interface ModelReport {
  model: EmbeddingModelKey;
  modelId: string;
  /** Whether the model's task prefixes were put before the queries and chunks. */
  prefixed: boolean;
  locales: LocaleScore[];
  /** The mean of the per-locale recall@5. */
  meanRecall: number;
  /** Whether every locale reached its threshold. */
  pass: boolean;
  /** The locales under their threshold. */
  failing: PublicLocale[];
  queries: QueryResult[];
  /** What was embedded, for the cost line logged on ACA-2942. */
  embedded: { chunks: number; queries: number; characters: number; calls: number };
}

/** How a model run embeds. */
export interface EvaluateOptions {
  /** Put the model's task prefixes before every query and chunk (models without any: ignored). */
  prefixes?: boolean;
}

/** The batch size per embedding call (Workers AI takes up to 100 texts a call). */
export const EMBED_BATCH = 32;

async function embedAll(
  embed: Embedder,
  model: EmbeddingModel,
  texts: readonly string[],
  batch: number,
  count: { calls: number },
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batch) {
    const part = texts.slice(i, i + batch);
    const vectors = await embed(model, part);
    if (vectors.length !== part.length)
      throw new Error(`${model.key}: ${vectors.length} vectors for ${part.length} texts`);
    count.calls++;
    out.push(...vectors);
  }
  return out;
}

/**
 * Score the per-query outcomes into per-locale recall@5 and the model's verdict.
 *
 * @param model - the model the outcomes are for.
 * @param queries - every query's outcome.
 * @param embedded - what was embedded.
 * @param prefixed - whether the run used the model's task prefixes.
 * @returns the model's report.
 */
export function scoreModel(
  model: EmbeddingModel,
  queries: readonly QueryResult[],
  embedded: ModelReport["embedded"],
  prefixed = false,
): ModelReport {
  const locales: LocaleScore[] = [];
  for (const locale of PUBLIC_LOCALES) {
    const mine = queries.filter((q) => q.locale === locale);
    if (!mine.length) continue;
    const hits = mine.filter((q) => q.hit).length;
    const recall = hits / mine.length;
    const threshold = thresholdFor(locale);
    locales.push({
      locale,
      queries: mine.length,
      hits,
      recall,
      threshold,
      pass: recall >= threshold,
    });
  }
  const meanRecall = locales.length
    ? locales.reduce((s, l) => s + l.recall, 0) / locales.length
    : 0;
  const failing = locales.filter((l) => !l.pass).map((l) => l.locale);
  return {
    model: model.key,
    modelId: model.id,
    prefixed,
    locales,
    meanRecall,
    pass: locales.length > 0 && failing.length === 0,
    failing,
    queries: [...queries],
    embedded,
  };
}

/**
 * Run one model over the corpus chunks and the query set.
 *
 * @param model - the candidate.
 * @param chunks - the corpus chunks.
 * @param queries - the query set.
 * @param embed - the embedder (the eval Worker for the real run, a fake in tests).
 * @param batch - texts per embedding call.
 * @param options - `prefixes`: put the model's task prefixes (if it has any) before every query
 *   and chunk.
 * @returns the model's report.
 */
export async function evaluateModel(
  model: EmbeddingModel,
  chunks: readonly Chunk[],
  queries: readonly EvalQuery[],
  embed: Embedder,
  batch = EMBED_BATCH,
  options: EvaluateOptions = {},
): Promise<ModelReport> {
  const count = { calls: 0 };
  const prefixes = options.prefixes ? model.taskPrefixes : undefined;
  const chunkTexts = chunks.map((c) => (prefixes?.document ?? "") + c.text);
  const queryTexts = queries.map((q) => (prefixes?.query ?? "") + q.text);
  const chunkVectors = await embedAll(embed, model, chunkTexts, batch, count);
  const embeddedChunks = chunks.map((c, i) => ({ key: c.key, vector: chunkVectors[i]! }));
  const queryVectors = await embedAll(embed, model, queryTexts, batch, count);
  const results = queries.map((q, i): QueryResult => {
    const top = rankPages(queryVectors[i]!, embeddedChunks);
    return {
      id: q.id,
      intent: q.intent,
      locale: q.locale,
      hit: top.some((key) => q.expected.includes(key)),
      top,
    };
  });
  const characters =
    chunkTexts.reduce((s, t) => s + t.length, 0) + queryTexts.reduce((s, t) => s + t.length, 0);
  return scoreModel(
    model,
    results,
    { chunks: chunks.length, queries: queries.length, characters, calls: count.calls },
    prefixes !== undefined,
  );
}

/** The pick the CTO confirms. */
export interface Pick {
  /** The model to set on the AI Search instance; null when none passes. */
  model: EmbeddingModelKey | null;
  reason: string;
}

/**
 * The addendum's rule: among the models that pass, the higher mean recall@5 first; none passing
 * means nothing is switched on.
 *
 * @param reports - every model's report.
 * @returns the pick and why.
 */
export function pickModel(reports: readonly ModelReport[]): Pick {
  const passing = reports
    .filter((r) => r.pass)
    .sort((a, b) => b.meanRecall - a.meanRecall || (a.model < b.model ? -1 : 1));
  const first = passing[0];
  if (!first) {
    const why = reports.map((r) => `${modelLabel(r)} under on ${r.failing.join(", ")}`).join("; ");
    return {
      model: null,
      reason: `no model passes (${why || "no run"}): nothing is switched on, the revival trigger applies`,
    };
  }
  return {
    model: first.model,
    reason:
      passing.length > 1
        ? `${passing.length} pass; ${modelLabel(first)} has the higher mean recall@5 (${first.meanRecall.toFixed(3)})`
        : `${modelLabel(first)} is the only model that passes (mean recall@5 ${first.meanRecall.toFixed(3)})`,
  };
}

/** A report's name in the table: the model's short name, with "+ prefixes" when they were used. */
export function modelLabel(report: { model: EmbeddingModelKey; prefixed: boolean }): string {
  return report.prefixed ? `${report.model} + prefixes` : report.model;
}

/**
 * The scores as a Markdown table, one row per locale and a column per model, for the comment on
 * ACA-2942.
 *
 * @param reports - every model's report.
 * @param pick - the pick.
 * @returns the Markdown.
 */
export function reportMarkdown(reports: readonly ModelReport[], pick: Pick): string {
  const head = ["Locale", "Bar", ...reports.map((r) => `${modelLabel(r)} recall@5`)];
  const rows = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const locale of PUBLIC_LOCALES) {
    const cells = reports.map((r) => {
      const l = r.locales.find((x) => x.locale === locale);
      return l ? `${l.recall.toFixed(2)} ${l.pass ? "pass" : "UNDER"}` : "n/a";
    });
    if (cells.every((c) => c === "n/a")) continue;
    rows.push(`| ${locale} | ${thresholdFor(locale).toFixed(1)} | ${cells.join(" | ")} |`);
  }
  rows.push(
    `| mean | | ${reports.map((r) => `${r.meanRecall.toFixed(3)} ${r.pass ? "PASS" : "FAIL"}`).join(" | ")} |`,
  );
  const cost = reports.map(
    (r) =>
      `- ${modelLabel(r)} (\`${r.modelId}\`): ${r.embedded.chunks} chunks + ${r.embedded.queries} queries, ${r.embedded.characters} characters, ${r.embedded.calls} calls`,
  );
  return [
    ...rows,
    "",
    `**Pick:** ${pick.model ?? "none"}: ${pick.reason}.`,
    "",
    "Embedded (for the cost line):",
    ...cost,
    "",
  ].join("\n");
}
