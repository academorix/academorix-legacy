import { createClient } from "next-sanity";

import { apiVersion, dataset, projectId, studioUrl } from "./env";

/**
 * Published-content client (CDN). Fails fast — one attempt, short timeout — because every
 * caller falls back to the local TS content when Sanity is unreachable (offline builds).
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
