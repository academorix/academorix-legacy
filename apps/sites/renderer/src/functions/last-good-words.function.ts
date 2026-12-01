import { hasWords, type SiteWordsData } from "./words.function.ts";

/*
 * The last good word catalogue of each host, kept for an answer that comes without words (an older
 * API, a partial answer). A host's words carry its academy's own button labels, form notes and trial
 * setting, so a fallback is per host only: a host with no good copy of its own has an outage, never
 * another academy's words. Pure, so the lookup (src/functions/site.function.ts) and a node test share it.
 */

/** Hosts remembered at most (the oldest is forgotten first); an isolate serves a bounded set. */
const MAX_HOSTS = 500;
const kept = new Map<string, SiteWordsData>();

/** The words to draw `host` with: the answer's own (remembered), else this host's last good copy, else null. */
export function wordsForHost(host: string, offered: SiteWordsData | null | undefined) {
  if (hasWords(offered)) {
    kept.delete(host);
    kept.set(host, offered);
    if (kept.size > MAX_HOSTS) kept.delete(kept.keys().next().value as string);
    return offered;
  }
  return kept.get(host) ?? null;
}

/** This host's last good words, or null. */
export const keptWordsFor = (host: string | null): SiteWordsData | null =>
  host ? (kept.get(host) ?? null) : null;

/** Forget everything (tests). */
export const forgetKeptWords = (): void => kept.clear();
