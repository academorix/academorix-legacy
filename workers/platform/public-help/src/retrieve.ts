/**
 * Retrieval (ADR 0083 A1): AI Search over the public corpus, retrieval only. The instance's own
 * answer generation and query rewriting are not used, so the question reaches no model before
 * Claude. A chunk whose key the corpus could not have written is dropped (defence in depth: only
 * allow-listed public pages in a corpus locale, en or ar, become context or a source link).
 */

import type { AiSearchBinding } from "./env.ts";
import { isCorpusLocale } from "./locales.ts";
import { titleOfUrl, urlOfKey, type SourceLink } from "./sources.ts";

/** Chunks asked for per question (recall@5 is what the A2 eval scores). */
export const MAX_RESULTS = 5;

/** A retrieved public chunk and the page it came from. */
export interface PublicChunk {
  text: string;
  url: string;
  title: string;
}

/** The retrieved chunks and their distinct source pages, best first. */
export interface Retrieval {
  chunks: PublicChunk[];
  sources: SourceLink[];
}

const titleOf = (metadata: Record<string, unknown> | undefined, url: string): string => {
  const t = metadata?.title;
  return typeof t === "string" && t.trim() ? t.trim().slice(0, 120) : titleOfUrl(url);
};

/** Retrieve the public chunks for a (scrubbed) question. */
export async function retrieve(search: AiSearchBinding, question: string): Promise<Retrieval> {
  const res = await search.search({
    query: question,
    ai_search_options: {
      retrieval: { max_num_results: MAX_RESULTS },
      query_rewrite: { enabled: false },
    },
  });
  const chunks: PublicChunk[] = [];
  for (const c of res.chunks ?? []) {
    const key = c.item?.key ?? "";
    const url = isCorpusLocale(key.split("/", 1)[0]) ? urlOfKey(key) : null;
    if (!url || typeof c.text !== "string" || !c.text.trim()) continue;
    chunks.push({ text: c.text, url, title: titleOf(c.item.metadata, url) });
    if (chunks.length === MAX_RESULTS) break;
  }
  const seen = new Set<string>();
  const sources: SourceLink[] = [];
  for (const c of chunks) {
    if (seen.has(c.url)) continue;
    seen.add(c.url);
    sources.push({ url: c.url, title: c.title });
  }
  return { chunks, sources };
}
