/**
 * An offline stand-in for the embedding models: hashed character trigrams in a fixed number of
 * dimensions. It measures nothing about the candidates; it lets the tests and
 * `eval:retrieval -- --fake` run the whole pipeline (corpus, chunks, ranking, scores, report) with
 * no cloud call, so an agent can check the harness without Workers AI.
 */

import type { Embedder } from "./score.ts";

/** The fake vector's length. */
export const FAKE_DIMENSIONS = 256;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** One text's fake vector: counts of its hashed lower-case character trigrams. */
export function fakeVector(text: string, dimensions = FAKE_DIMENSIONS): number[] {
  const v = Array.from({ length: dimensions }, () => 0);
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  for (let i = 0; i + 3 <= t.length; i++) v[hash(t.slice(i, i + 3)) % dimensions]! += 1;
  return v;
}

/** The fake embedder: the same vectors whatever the model. */
export const fakeEmbed: Embedder = async (_model, texts) => texts.map((t) => fakeVector(t));
