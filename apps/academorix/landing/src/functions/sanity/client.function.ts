import { createClient } from "next-sanity";

import { apiVersion, dataset, projectId, studioUrl } from "./env.function";

/**
 * Published-content client (CDN). Fails fast — one attempt, short timeout — because every
 * build-time caller falls back to the bundled snapshot when Sanity is unreachable (`snapshot.ts`).
 */
export const client = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: true,
  perspective: "published",
  maxRetries: 0,
  timeout: 8_000,
  stega: { studioUrl },
});
