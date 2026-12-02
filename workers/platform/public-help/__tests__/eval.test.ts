/**
 * The retrieval eval (ADR 0083, S4 addendum A2): the fixed query set's shape, the addendum's bars
 * and pick rule, the scoring, and the eval Worker's door to Workers AI. Fakes only; no test calls
 * Cloudflare.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { specialTerms } from "../../../../services/platform/service-kit/special-terms.ts";
import { fakeEmbed, fakeVector } from "../eval/fake-embed.ts";
import { EVAL_INTENTS, evalQueries, missingExpectedKeys } from "../eval/queries.ts";
import {
  EMBEDDING_MODEL_KEYS,
  EMBEDDING_MODELS,
  EMBEDDINGGEMMA_PREFIXES,
  PICKED_MODEL,
  chunkCorpus,
  cosine,
  evaluateModel,
  isEmbeddingModelKey,
  pickModel,
  rankPages,
  reportMarkdown,
  scoreModel,
  thresholdFor,
  type Embedder,
  type QueryResult,
} from "../eval/score.ts";
import { handleEval, MAX_TEXTS, type EvalEnv } from "../eval/handler.ts";
import { PUBLIC_LOCALES, type PublicLocale } from "../src/locales.ts";
import { findPersonalData } from "../src/scrub.ts";
import { urlOfKey } from "../src/sources.ts";

test("the query set is 10 questions in each of the 15 locales", () => {
  assert.equal(EVAL_INTENTS.length, 10);
  assert.equal(new Set(EVAL_INTENTS.map((i) => i.id)).size, 10);
  const queries = evalQueries(PUBLIC_LOCALES);
  assert.equal(queries.length, 150);
  for (const locale of PUBLIC_LOCALES)
    assert.equal(queries.filter((q) => q.locale === locale).length, 10, locale);
  for (const intent of EVAL_INTENTS) {
    const texts = PUBLIC_LOCALES.map((l) => intent.queries[l]);
    assert.ok(
      texts.every((t) => t.trim().length > 5),
      intent.id,
    );
    assert.equal(new Set(texts).size, 15, `${intent.id}: each language has its own wording`);
  }
});

test("every expected id is a corpus key of a public page", () => {
  for (const intent of EVAL_INTENTS) {
    assert.ok(intent.expected.length > 0, intent.id);
    for (const key of intent.expected) assert.ok(urlOfKey(key), `${intent.id}: ${key}`);
  }
  const all = new Set(EVAL_INTENTS.flatMap((i) => i.expected));
  assert.deepEqual(missingExpectedKeys(all), []);
  const less = new Set([...all].filter((k) => k !== "en/academorix.com/pricing.md"));
  assert.deepEqual(missingExpectedKeys(less), ["en/academorix.com/pricing.md"]);
});

test("no query carries personal data or a special-category word", () => {
  for (const q of evalQueries(PUBLIC_LOCALES)) {
    assert.deepEqual(findPersonalData(q.text), [], q.id);
    assert.deepEqual(specialTerms(q.text), [], q.id);
  }
});

test("the bars are the addendum's: 0.8 for ar, ur, ml, zh-Hans; 0.7 for the rest", () => {
  const strict: PublicLocale[] = ["ar", "ur", "ml", "zh-Hans"];
  for (const l of PUBLIC_LOCALES) assert.equal(thresholdFor(l), strict.includes(l) ? 0.8 : 0.7, l);
  assert.equal(EMBEDDING_MODELS.embeddinggemma.id, "@cf/google/embeddinggemma-300m");
  assert.equal(EMBEDDING_MODELS["bge-m3"].id, "@cf/baai/bge-m3");
});

test("the candidates: the addendum's two plus EmbeddingGemma 2, and the pick is bge-m3", () => {
  assert.deepEqual([...EMBEDDING_MODEL_KEYS], ["embeddinggemma", "bge-m3", "embeddinggemma-2"]);
  assert.deepEqual(Object.keys(EMBEDDING_MODELS).sort(), [...EMBEDDING_MODEL_KEYS].sort());
  for (const key of EMBEDDING_MODEL_KEYS) {
    assert.equal(EMBEDDING_MODELS[key].key, key);
    assert.ok(isEmbeddingModelKey(key), key);
  }
  assert.equal(isEmbeddingModelKey("embeddinggemma-3"), false);
  assert.equal(EMBEDDING_MODELS["embeddinggemma-2"].id, "@cf/google/embeddinggemma-2");
  assert.deepEqual(EMBEDDING_MODELS["embeddinggemma-2"].taskPrefixes, EMBEDDINGGEMMA_PREFIXES);
  assert.equal(EMBEDDING_MODELS["bge-m3"].taskPrefixes, undefined);
  assert.equal(EMBEDDING_MODELS.embeddinggemma.taskPrefixes, undefined);
  assert.equal(PICKED_MODEL, "bge-m3");
});

test("task prefixes go before every query and chunk only when the run asks for them", async () => {
  const chunks = [{ key: "en/academorix.com/pricing.md", text: "# Pricing\nplans" }];
  const queries = evalQueries(["en"]).slice(0, 2);
  const seen: string[] = [];
  const recording: Embedder = async (model, texts) => {
    seen.push(...texts);
    return fakeEmbed(model, texts);
  };
  const gemma2 = EMBEDDING_MODELS["embeddinggemma-2"];

  const plain = await evaluateModel(gemma2, chunks, queries, recording);
  assert.equal(plain.prefixed, false);
  assert.deepEqual(seen, [chunks[0]!.text, ...queries.map((q) => q.text)]);

  seen.length = 0;
  const prefixed = await evaluateModel(gemma2, chunks, queries, recording, undefined, {
    prefixes: true,
  });
  assert.equal(prefixed.prefixed, true);
  assert.deepEqual(seen, [
    `title: none | text: ${chunks[0]!.text}`,
    ...queries.map((q) => `task: search result | query: ${q.text}`),
  ]);
  assert.equal(
    prefixed.embedded.characters,
    seen.reduce((s, t) => s + t.length, 0),
  );
  assert.match(
    reportMarkdown([plain, prefixed], pickModel([plain, prefixed])),
    /embeddinggemma-2 \+ prefixes recall@5/,
  );

  seen.length = 0;
  const bge = await evaluateModel(
    EMBEDDING_MODELS["bge-m3"],
    chunks,
    queries,
    recording,
    undefined,
    {
      prefixes: true,
    },
  );
  assert.equal(bge.prefixed, false);
  assert.deepEqual(seen, [chunks[0]!.text, ...queries.map((q) => q.text)]);
});

test("chunks keep their page's title and stay near the length", () => {
  const body = [
    "# Refunds",
    "",
    "Source: https://help.academorix.com/en/x",
    "",
    "a".repeat(700),
    "b".repeat(700),
    "c".repeat(2500),
  ].join("\n");
  const chunks = chunkCorpus([{ key: "en/help.academorix.com/en/x.md", body }], 1000);
  assert.ok(chunks.length >= 4);
  for (const c of chunks) {
    assert.equal(c.key, "en/help.academorix.com/en/x.md");
    assert.ok(c.text.startsWith("# Refunds\n"));
    assert.ok(c.text.length <= "# Refunds".length + 1 + 1000, String(c.text.length));
  }
  const linkOnly = chunkCorpus([{ key: "k", body: "# Privacy policy\n" }]);
  assert.deepEqual(linkOnly, [{ key: "k", text: "# Privacy policy" }]);
});

test("pages are ranked by their best chunk, each page once", () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([0, 0], [1, 0]), 0);
  const top = rankPages(
    [1, 0],
    [
      { key: "a", vector: [0, 1] },
      { key: "a", vector: [1, 0.1] },
      { key: "b", vector: [1, 0.5] },
      { key: "c", vector: [-1, 0] },
    ],
    2,
  );
  assert.deepEqual(top, ["a", "b"]);
});

const result = (locale: PublicLocale, hit: boolean, i: number): QueryResult => ({
  id: `q${i}.${locale}`,
  intent: `q${i}`,
  locale,
  hit,
  top: [],
});
const run = (hitsPer: (l: PublicLocale) => number) =>
  PUBLIC_LOCALES.flatMap((l) => Array.from({ length: 10 }, (_, i) => result(l, i < hitsPer(l), i)));
const embedded = { chunks: 1, queries: 150, characters: 1, calls: 1 };

test("a model passes only when every locale reaches its bar", () => {
  const gemma = scoreModel(
    EMBEDDING_MODELS.embeddinggemma,
    run(() => 8),
    embedded,
  );
  assert.equal(gemma.pass, true);
  assert.ok(Math.abs(gemma.meanRecall - 0.8) < 1e-9);
  const bge = scoreModel(
    EMBEDDING_MODELS["bge-m3"],
    run((l) => (l === "ml" ? 7 : 10)),
    embedded,
  );
  assert.equal(bge.pass, false);
  assert.deepEqual(bge.failing, ["ml"]);
  const pick = pickModel([gemma, bge]);
  assert.equal(pick.model, "embeddinggemma");
  assert.match(reportMarkdown([gemma, bge], pick), /\| ml \| 0\.8 \| 0\.80 pass \| 0\.70 UNDER \|/);
});

test("several passing: the higher mean recall@5 is picked; none passing: nothing is switched on", () => {
  const gemma = scoreModel(
    EMBEDDING_MODELS.embeddinggemma,
    run(() => 8),
    embedded,
  );
  const bge = scoreModel(
    EMBEDDING_MODELS["bge-m3"],
    run(() => 9),
    embedded,
  );
  assert.equal(pickModel([gemma, bge]).model, "bge-m3");
  // The CTO's 1 Dec run: EmbeddingGemma 2 under on ur (plain) and on ur and fr (prefixes).
  const gemma2 = scoreModel(
    EMBEDDING_MODELS["embeddinggemma-2"],
    run((l) => (l === "ur" ? 7 : 9)),
    embedded,
  );
  assert.deepEqual(gemma2.failing, ["ur"]);
  const three = pickModel([gemma2, bge, gemma]);
  assert.equal(three.model, "bge-m3");
  assert.match(three.reason, /^2 pass; bge-m3/);
  const low = scoreModel(
    EMBEDDING_MODELS["bge-m3"],
    run(() => 7),
    embedded,
  );
  const none = pickModel([low]);
  assert.equal(none.model, null);
  assert.match(none.reason, /nothing is switched on/);
  assert.match(none.reason, /ar, ur, ml, zh-Hans/);
  // A run with task prefixes is named as such, with and without a pass (ACA-2997).
  const lowPrefixed = scoreModel(
    EMBEDDING_MODELS["embeddinggemma-2"],
    run(() => 7),
    embedded,
    true,
  );
  assert.match(pickModel([low, lowPrefixed]).reason, /embeddinggemma-2 \+ prefixes under on/);
  const goodPrefixed = scoreModel(
    EMBEDDING_MODELS["embeddinggemma-2"],
    run(() => 9),
    embedded,
    true,
  );
  assert.match(pickModel([goodPrefixed]).reason, /^embeddinggemma-2 \+ prefixes is the only model/);
  assert.equal(pickModel([goodPrefixed]).model, "embeddinggemma-2");
});

test("a model run embeds in batches and scores each query against its expected pages", async () => {
  const chunks = [
    {
      key: "en/help.academorix.com/en/payments-and-invoices/refunds.md",
      text: "# Refunds\nrefund a parent wallet credit",
    },
    { key: "en/academorix.com/pricing.md", text: "# Pricing\nplans and prices per month" },
  ];
  const queries = evalQueries(["en"]);
  const calls: number[] = [];
  const counting: Embedder = async (model, texts) => {
    calls.push(texts.length);
    return fakeEmbed(model, texts);
  };
  const report = await evaluateModel(EMBEDDING_MODELS["bge-m3"], chunks, queries, counting, 4);
  assert.deepEqual(calls, [2, 4, 4, 2]);
  assert.equal(report.embedded.calls, 4);
  assert.equal(report.queries.length, 10);
  const refunds = report.queries.find((q) => q.id === "refunds.en")!;
  assert.equal(refunds.hit, true);
  assert.ok(refunds.top.length <= 5);
  assert.equal(report.locales.length, 1);
  assert.equal(report.locales[0]!.threshold, 0.7);
});

test("a short answer from the embedder fails the run", async () => {
  const short: Embedder = async () => [fakeVector("x")];
  await assert.rejects(
    evaluateModel(
      EMBEDDING_MODELS.embeddinggemma,
      [
        { key: "k", text: "a" },
        { key: "k", text: "b" },
      ],
      [],
      short,
    ),
    /1 vectors for 2 texts/,
  );
});

function fakeAi(data: (texts: string[]) => unknown = (t) => t.map(() => [0.1, 0.2])) {
  const seen: Array<{ model: string; text: string[] }> = [];
  const env: EvalEnv = {
    AI: {
      async run(model, input) {
        seen.push({ model, text: input.text });
        return { shape: [input.text.length, 2], data: data(input.text) };
      },
    },
  };
  return { env, seen };
}
const post = (body: unknown) =>
  new Request("http://127.0.0.1:8799/embed", { method: "POST", body: JSON.stringify(body) });

test("the eval Worker embeds with the candidates only", async () => {
  const { env, seen } = fakeAi();
  assert.equal((await handleEval(new Request("http://127.0.0.1:8799/health"), env)).status, 200);
  const ok = await handleEval(post({ model: "@cf/baai/bge-m3", text: ["a", "b"] }), env);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    data: [
      [0.1, 0.2],
      [0.1, 0.2],
    ],
  });
  assert.deepEqual(seen, [{ model: "@cf/baai/bge-m3", text: ["a", "b"] }]);

  const other = await handleEval(
    post({ model: "@cf/meta/llama-3.1-8b-instruct", text: ["a"] }),
    env,
  );
  assert.equal(other.status, 400);
  const tooMany = await handleEval(
    post({ model: "@cf/baai/bge-m3", text: Array.from({ length: MAX_TEXTS + 1 }, () => "a") }),
    env,
  );
  assert.equal(tooMany.status, 400);
  const empty = await handleEval(post({ model: "@cf/baai/bge-m3", text: [] }), env);
  assert.equal(empty.status, 400);
  const notFound = await handleEval(
    new Request("http://127.0.0.1:8799/run", { method: "POST" }),
    env,
  );
  assert.equal(notFound.status, 404);
  assert.equal(seen.length, 1);

  for (const key of EMBEDDING_MODEL_KEYS) {
    const res = await handleEval(post({ model: EMBEDDING_MODELS[key].id, text: ["a"] }), env);
    assert.equal(res.status, 200, key);
  }
  assert.deepEqual(
    seen.slice(1).map((s) => s.model),
    ["@cf/google/embeddinggemma-300m", "@cf/baai/bge-m3", "@cf/google/embeddinggemma-2"],
  );
});

test("the eval Worker refuses a malformed model answer", async () => {
  const { env } = fakeAi(() => [[0.1]]);
  const res = await handleEval(
    post({ model: "@cf/google/embeddinggemma-300m", text: ["a", "b"] }),
    env,
  );
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { code: "bad_ai_output" });
});
