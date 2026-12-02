/**
 * The retrieval eval (ADR 0083, S4 addendum A2): the candidate embedding models on Workers AI
 * (EmbeddingGemma 300m, bge-m3 and EmbeddingGemma 2; the outcome on 1 Dec 2026 was bge-m3), over the
 * public corpus AI Search will index, with the fixed query set (eval/queries.ts: 10 questions x 15
 * languages). Scores recall@5 per model and per locale against the addendum's bars (0.8 for ar,
 * ur, ml, zh-Hans; 0.7 for the rest) and prints the pick.
 *
 * THE ONE COMMAND (the CTO, on a machine with `wrangler login` to the Academorix account):
 *
 *   pnpm --filter @academorix/public-help-worker eval:retrieval
 *
 * It builds the corpus in memory (scripts/corpus-pages.ts, the same pages as corpus:build), starts
 * the eval Worker under `wrangler dev` (eval/wrangler.jsonc; its AI binding is remote, so the run
 * is billed to the account, a few cents), embeds the corpus and the queries with each model,
 * stops the Worker, prints a Markdown table for ACA-2942 and writes every query's top five to a
 * JSON file. Nothing is deployed and nothing is stored on Cloudflare.
 *
 * A real run also records what it measured in eval/last-eval.json: the corpus manifest (pages and
 * chunks per locale, a content hash, the query set's hash) and the scores (ACA-2994). Commit that
 * file with the run; `eval:due` (`pnpm academorix check public-help-eval`) compares the corpus with
 * it and fails with this command when the corpus has moved too far. `--fake` and `--check` record
 * nothing.
 *
 * Options (after `--`):
 *   --check              check the query set against the corpus and stop (no embedding, offline)
 *   --fake               run the whole pipeline with an offline fake embedder (no cloud call)
 *   --endpoint <url>     use an eval Worker that is already running instead of starting one
 *   --models a,b         embeddinggemma, bge-m3, embeddinggemma-2 (default: all three)
 *   --prefixes           put each model's task prefixes before queries and chunks (only
 *                        embeddinggemma-2 has them; the others run plain)
 *   --port <n>           the wrangler dev port (default 8799)
 *   --chunk-chars <n>    chunk length (default 1000)
 *   --out <file>         where the JSON goes (default: a fresh folder under the system temp)
 *   --no-record          leave eval/last-eval.json as it is (a trial run)
 *
 * Needs no secret in the repo: Workers AI is reached only through the runner's own wrangler login.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fakeEmbed } from "../eval/fake-embed";
import { EVAL_RECORD_PATH, corpusManifest, evalSummary, type EvalRecord } from "../eval/manifest";
import { EVAL_INTENTS, evalQueries, missingExpectedKeys } from "../eval/queries";
import {
  CHUNK_CHARS,
  EMBEDDING_MODEL_KEYS,
  EMBEDDING_MODELS,
  chunkCorpus,
  evaluateModel,
  isEmbeddingModelKey,
  pickModel,
  reportMarkdown,
  type Embedder,
  type EmbeddingModelKey,
  type ModelReport,
} from "../eval/score";
import { buildCorpus } from "../src/corpus";
import { PUBLIC_LOCALES } from "../src/locales";
import { collectPublicPages } from "./corpus-pages";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, "..");
const root = resolve(here, "../../../..");

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const fail = (msg: string): never => {
  process.stderr.write(`eval-retrieval: ${msg}\n`);
  process.exit(1);
};

const models: EmbeddingModelKey[] = (option("models")?.split(",") ?? [...EMBEDDING_MODEL_KEYS]).map(
  (m) =>
    isEmbeddingModelKey(m) ? m : fail(`unknown model ${m}; use ${EMBEDDING_MODEL_KEYS.join(", ")}`),
);
const prefixes = flag("prefixes");
const port = Number(option("port") ?? 8799);
const chunkChars = Number(option("chunk-chars") ?? CHUNK_CHARS);
if (!Number.isInteger(port) || port < 1024) fail("--port must be a number from 1024");
if (!Number.isInteger(chunkChars) || chunkChars < 200) fail("--chunk-chars must be at least 200");

// 1. The corpus, as AI Search will index it, and the query set checked against it.
const corpus = buildCorpus(collectPublicPages(root));
const keys = new Set(corpus.objects.map((o) => o.key));
const missing = missingExpectedKeys(keys);
if (missing.length)
  fail(`the query set expects pages the corpus does not hold: ${missing.join(", ")}`);
const queries = evalQueries(PUBLIC_LOCALES);
const chunks = chunkCorpus(corpus.objects, chunkChars);
process.stdout.write(
  `corpus: ${corpus.objects.length} objects (${corpus.refused.length} refused), ${chunks.length} chunks; ` +
    `queries: ${EVAL_INTENTS.length} x ${PUBLIC_LOCALES.length} = ${queries.length}\n`,
);
if (flag("check")) {
  process.stdout.write("check: every expected page is in the corpus\n");
  process.exit(0);
}

// 2. The embedder: the fake, an eval Worker already running, or one started under wrangler dev.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function httpEmbed(endpoint: string): Embedder {
  return async (model, texts) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${endpoint}/embed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: model.id, text: texts }),
      });
      if (res.ok) return ((await res.json()) as { data: number[][] }).data;
      const detail = (await res.text()).slice(0, 300);
      if (attempt >= 3 || res.status < 500)
        throw new Error(`${model.key}: embed answered ${res.status} ${detail}`);
      await sleep(1000 * attempt);
    }
  };
}

async function startEvalWorker(): Promise<{ endpoint: string; child: ChildProcess }> {
  const endpoint = `http://127.0.0.1:${port}`;
  const child = spawn(
    join(pkg, "node_modules", ".bin", "wrangler"),
    ["dev", "--config", "eval/wrangler.jsonc", "--ip", "127.0.0.1", "--port", String(port)],
    { cwd: pkg, stdio: ["ignore", "inherit", "inherit"] },
  );
  let exited = false;
  child.on("exit", () => {
    exited = true;
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (exited) throw new Error("wrangler dev stopped before the eval Worker was ready");
    try {
      const res = await fetch(`${endpoint}/health`);
      if (res.ok) return { endpoint, child };
    } catch {
      // not listening yet
    }
    await sleep(1000);
  }
  child.kill("SIGTERM");
  throw new Error("the eval Worker was not ready within 3 minutes");
}

let child: ChildProcess | undefined;
let embed: Embedder;
if (flag("fake")) {
  embed = fakeEmbed;
  process.stdout.write("embedder: FAKE (offline; the scores say nothing about the models)\n");
} else if (option("endpoint")) {
  embed = httpEmbed(option("endpoint")!.replace(/\/+$/, ""));
} else {
  const started = await startEvalWorker();
  child = started.child;
  embed = httpEmbed(started.endpoint);
}

// 3. Each model, then the scores and the pick.
const reports: ModelReport[] = [];
try {
  for (const key of models) {
    const model = EMBEDDING_MODELS[key];
    const prefixed = prefixes && model.taskPrefixes !== undefined;
    process.stdout.write(`embedding with ${model.id}${prefixed ? " (task prefixes)" : ""} ...\n`);
    reports.push(
      await evaluateModel(model, chunks, queries, embed, undefined, { prefixes: prefixed }),
    );
  }
} finally {
  child?.kill("SIGTERM");
}

const pick = pickModel(reports);
const out = option("out")
  ? resolve(option("out")!)
  : join(mkdtempSync(join(tmpdir(), "public-help-eval-")), "results.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  `${JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      fake: flag("fake"),
      prefixes,
      chunkChars,
      corpus: {
        objects: corpus.objects.length,
        refused: corpus.refused.length,
        chunks: chunks.length,
      },
      pick,
      reports,
    },
    null,
    2,
  )}\n`,
);
process.stdout.write(`\n${reportMarkdown(reports, pick)}\nEvery query's top five: ${out}\n`);

// 4. The record the re-run check compares with (ACA-2994): a real run only.
if (!flag("fake") && !flag("no-record")) {
  const ranAt = new Date().toISOString();
  const record: EvalRecord = {
    manifest: corpusManifest(corpus.objects, queries),
    eval: evalSummary(reports, pick, ranAt, chunkChars),
  };
  const recordFile = join(pkg, EVAL_RECORD_PATH);
  writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
  process.stdout.write(`Recorded the corpus manifest and the scores: ${recordFile} (commit it)\n`);
}
