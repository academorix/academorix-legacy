/*
 * The fast-tier eval's run logic (ACA-2642): every golden case on every chosen model, through a
 * caller handed in (the real Bedrock caller in bedrock-call.ts, or the dry-run caller below), and
 * the per-model summary the CTO picks the successor from by 15 Dec:
 *
 *   quality   the mean score over all cases, with English and Arabic scored separately (by the
 *             language the model reads) and the Arabic-output cases on their own;
 *   latency   p50 and p95 of each successful call's wall time;
 *   tokens    the input and output tokens the provider reported, summed, and what they cost at
 *             the eu-north-1 Standard price (models.ts).
 *
 * Calls run one at a time, in a fixed order, so latency is not skewed by our own concurrency.
 * A failed call scores 0 and is counted, with its error class only (never the provider's text).
 * Nothing here reads a credential or the clock directly: the caller and `now` are injected, so
 * the test runs it end to end without a network. Answers are kept in the JSON result for review;
 * they hold only the synthetic set's content.
 */

import type { GoldenCase, GoldenSet, Lang } from "./cases";
import { systemOf } from "./cases";
import type { EvalModel } from "./models";
import { microUsd } from "./models";
import { percentile, scoreAnswer, type CheckResult } from "./score";

/** What one call sends. */
export interface EvalRequest {
  model: EvalModel;
  system: string;
  prompt: string;
  maxOutputTokens: number;
}

/** What one call returns. */
export interface EvalResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/** Calls a model once. Throws on a failure (the harness records the error's class). */
export type EvalCaller = (r: EvalRequest) => Promise<EvalResponse>;

/** One case on one model. */
export interface CallResult {
  caseId: string;
  model: string;
  lang: Lang;
  outLang: Lang;
  job: string;
  ok: boolean;
  /** The error class when the call failed (e.g. "AccessDeniedException"); null on success. */
  error: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  score: number;
  checks: CheckResult[];
  /** The model's answer (synthetic content only). */
  text: string;
}

/** Quality for one slice of cases. */
export interface Quality {
  cases: number;
  /** Mean score in [0, 1]; null when the slice is empty. */
  mean: number | null;
  /** Cases that scored 1.0. */
  fullMarks: number;
}

/** One model's summary row. */
export interface ModelSummary {
  model: string;
  label: string;
  calls: number;
  errors: number;
  /** The first error classes seen, most frequent first (at most 3). */
  errorKinds: string[];
  quality: { all: Quality; en: Quality; ar: Quality; arOutput: Quality };
  /** Per job (classify, triage, …). */
  byJob: Record<string, Quality>;
  p50Ms: number | null;
  p95Ms: number | null;
  inputTokens: number;
  outputTokens: number;
  /** What the run's tokens cost at the eu-north-1 Standard price, in whole micro-US$. */
  costMicroUsd: number;
}

/** A whole run. */
export interface EvalRun {
  set: string;
  version: string;
  region: string;
  dryRun: boolean;
  startedAt: string;
  repeat: number;
  maxOutputTokens: number;
  summaries: ModelSummary[];
  results: CallResult[];
}

/** The run's options. */
export interface RunOptions {
  golden: GoldenSet;
  models: readonly EvalModel[];
  call: EvalCaller;
  region: string;
  dryRun: boolean;
  /** Each case is run this many times per model (latency samples); default 1. */
  repeat?: number;
  maxOutputTokens?: number;
  /** Milliseconds now (injected; `Date.now` in the command). */
  now: () => number;
  /** ISO time the run started (injected). */
  startedAt: string;
  /** Progress, one line per model; never a prompt or an answer. */
  log?: (line: string) => void;
}

/** The output budget per call: enough for reasoning models to finish a short answer. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 1024;

/**
 * The error class of a failure: the Bedrock exception name when the SDK carries one (the
 * `x-amzn-errortype` header or `name`), else the error's name; never its message.
 */
export function errorKind(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as {
      name?: unknown;
      statusCode?: unknown;
      responseHeaders?: Record<string, string> | undefined;
    };
    const header = o.responseHeaders?.["x-amzn-errortype"];
    if (typeof header === "string" && header) return header.split(":")[0]!;
    const status = typeof o.statusCode === "number" ? ` ${o.statusCode}` : "";
    if (typeof o.name === "string" && o.name) return `${o.name}${status}`;
  }
  return "Error";
}

const quality = (rs: readonly CallResult[]): Quality => ({
  cases: rs.length,
  mean: rs.length === 0 ? null : rs.reduce((s, r) => s + r.score, 0) / rs.length,
  fullMarks: rs.filter((r) => r.score === 1).length,
});

/** The summary of one model's results. */
export function summarize(model: EvalModel, rs: readonly CallResult[]): ModelSummary {
  const ok = rs.filter((r) => r.ok);
  const latencies = ok.map((r) => r.latencyMs);
  const errorCounts = new Map<string, number>();
  for (const r of rs) if (r.error) errorCounts.set(r.error, (errorCounts.get(r.error) ?? 0) + 1);
  const inputTokens = rs.reduce((s, r) => s + r.inputTokens, 0);
  const outputTokens = rs.reduce((s, r) => s + r.outputTokens, 0);
  const jobs = [...new Set(rs.map((r) => r.job))];
  return {
    model: model.id,
    label: model.label,
    calls: rs.length,
    errors: rs.length - ok.length,
    errorKinds: [...errorCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => k),
    quality: {
      all: quality(rs),
      en: quality(rs.filter((r) => r.lang === "en")),
      ar: quality(rs.filter((r) => r.lang === "ar")),
      arOutput: quality(rs.filter((r) => r.outLang === "ar")),
    },
    byJob: Object.fromEntries(jobs.map((j) => [j, quality(rs.filter((r) => r.job === j))])),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    inputTokens,
    outputTokens,
    costMicroUsd: microUsd(inputTokens, model.priceIn) + microUsd(outputTokens, model.priceOut),
  };
}

/** Runs one case on one model, timing the call. */
async function runOne(
  o: RunOptions,
  model: EvalModel,
  c: GoldenCase,
  maxOutputTokens: number,
): Promise<CallResult> {
  const base = { caseId: c.id, model: model.id, lang: c.lang, outLang: c.outLang, job: c.job };
  const started = o.now();
  try {
    const r = await o.call({
      model,
      system: systemOf(o.golden, c),
      prompt: c.prompt,
      maxOutputTokens,
    });
    const latencyMs = o.now() - started;
    const s = scoreAnswer(r.text, c.expect);
    return {
      ...base,
      ok: true,
      error: null,
      latencyMs,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      score: s.score,
      checks: s.checks,
      text: r.text,
    };
  } catch (e) {
    return {
      ...base,
      ok: false,
      error: errorKind(e),
      latencyMs: o.now() - started,
      inputTokens: 0,
      outputTokens: 0,
      score: 0,
      checks: [],
      text: "",
    };
  }
}

/** Runs the whole eval: models in order, each case `repeat` times, one call at a time. */
export async function runEval(o: RunOptions): Promise<EvalRun> {
  const repeat = Math.max(1, Math.floor(o.repeat ?? 1));
  const maxOutputTokens = o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const results: CallResult[] = [];
  const summaries: ModelSummary[] = [];
  for (const model of o.models) {
    const mine: CallResult[] = [];
    for (let i = 0; i < repeat; i++)
      for (const c of o.golden.cases) mine.push(await runOne(o, model, c, maxOutputTokens));
    const s = summarize(model, mine);
    summaries.push(s);
    results.push(...mine);
    o.log?.(
      `${model.id}: ${s.calls} calls, ${s.errors} errors, quality ${pct(s.quality.all.mean)}, p50 ${ms(s.p50Ms)}`,
    );
  }
  return {
    set: o.golden.set,
    version: o.golden.version,
    region: o.region,
    dryRun: o.dryRun,
    startedAt: o.startedAt,
    repeat,
    maxOutputTokens,
    summaries,
    results,
  };
}

/**
 * The dry-run caller: no network. Answers each case with its hand-written reference (so a dry run
 * proves the set, the scorer and the report end to end) and counts tokens as words.
 */
export function dryRunCaller(golden: GoldenSet): EvalCaller {
  const byPrompt = new Map(golden.cases.map((c) => [`${c.system}\u0000${c.prompt}`, c]));
  const bySystemText = new Map(Object.entries(golden.systems).map(([k, v]) => [v, k]));
  return async (r) => {
    const key = `${bySystemText.get(r.system) ?? ""}\u0000${r.prompt}`;
    const c = byPrompt.get(key);
    if (!c) throw Object.assign(new Error("not in the golden set"), { name: "DryRunUnknownCase" });
    const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
    return {
      text: c.reference,
      inputTokens: words(r.system) + words(r.prompt),
      outputTokens: words(c.reference),
    };
  };
}

/**
 * An upper bound for one full run's cost, in whole micro-US$ per model: input tokens taken as one
 * token per 2 characters of system + prompt (Arabic tokenises denser than English), plus the full
 * output budget on every call (the worst case: reasoning models may spend it all).
 */
export function estimateCost(
  golden: GoldenSet,
  models: readonly EvalModel[],
  o: { repeat?: number; maxOutputTokens?: number } = {},
): { model: string; inputTokens: number; outputTokens: number; microUsd: number }[] {
  const repeat = Math.max(1, Math.floor(o.repeat ?? 1));
  const maxOut = o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const inputTokens =
    repeat *
    golden.cases.reduce(
      (s, c) => s + Math.ceil(([...systemOf(golden, c)].length + [...c.prompt].length) / 2),
      0,
    );
  const outputTokens = repeat * golden.cases.length * maxOut;
  return models.map((m) => ({
    model: m.id,
    inputTokens,
    outputTokens,
    microUsd: microUsd(inputTokens, m.priceIn) + microUsd(outputTokens, m.priceOut),
  }));
}

const pct = (v: number | null): string => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);
const ms = (v: number | null): string => (v === null ? "—" : `${Math.round(v)} ms`);
/** US$ with 4 decimals from whole micro-US$ (display only). */
export const usd = (micro: number): string => `$${(micro / 1_000_000).toFixed(4)}`;
const price = (micro: number): string => `$${(micro / 1_000_000).toFixed(3)}`;

/** The results table (Markdown), one row per model; the run fills what the research left empty. */
export function resultsTable(run: EvalRun, models: readonly EvalModel[]): string {
  const rows = run.summaries.map((s) => {
    const m = models.find((x) => x.id === s.model);
    return `| \`${s.model}\` | ${pct(s.quality.all.mean)} | ${pct(s.quality.en.mean)} | ${pct(s.quality.ar.mean)} | ${pct(s.quality.arOutput.mean)} | ${ms(s.p50Ms)} | ${ms(s.p95Ms)} | ${s.inputTokens} | ${s.outputTokens} | ${usd(s.costMicroUsd)} | ${s.errors}${s.errorKinds.length ? ` (${s.errorKinds.join(", ")})` : ""} | ${m ? `${price(m.priceIn)} / ${price(m.priceOut)}` : "—"} |`;
  });
  return [
    `Run ${run.startedAt}${run.dryRun ? " (DRY RUN: reference answers, no network)" : ""}, set ${run.set} ${run.version}, Region ${run.region}, ${run.repeat}x, max output ${run.maxOutputTokens} tokens.`,
    "",
    "| Model | Quality | EN | AR | AR output | p50 | p95 | Input tokens | Output tokens | Run cost | Errors | Price in / out per 1M |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

/** Quality per job (Markdown), one row per model. */
export function jobTable(run: EvalRun): string {
  const jobs = [...new Set(run.results.map((r) => r.job))];
  return [
    `| Model | ${jobs.join(" | ")} |`,
    `| --- | ${jobs.map(() => "---").join(" | ")} |`,
    ...run.summaries.map(
      (s) => `| \`${s.model}\` | ${jobs.map((j) => pct(s.byJob[j]?.mean ?? null)).join(" | ")} |`,
    ),
  ].join("\n");
}
