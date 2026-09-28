/**
 * The one way the landing reads Sanity.
 *
 * - Published content comes from the CDN with Next's data cache, tagged for on-demand
 *   revalidation (`/api/revalidate`) and a one-hour safety net.
 * - Draft mode (Presentation tool) reads drafts with the viewer token and stega-encodes prose
 *   for click-to-edit — only when `SANITY_API_READ_TOKEN` is set *and* draft mode is on.
 * - Any failure (offline build, outage, Sanity disabled) resolves to `undefined` so the caller
 *   serves the local TS content. After a failure Sanity is skipped for a minute, so an offline
 *   build doesn't wait out one timeout per page.
 */
import type { QueryParams } from "next-sanity";
import { draftMode } from "next/headers";

import { client } from "./client";
import { readToken, sanityDisabled, studioUrl } from "./env";

/** Tag every Sanity read carries; the webhook can revalidate everything with it. */
export const SANITY_TAG = "sanity";

/**
 * Only prose is stega-encoded. Keys, slugs, hrefs, icon/pictogram names and every enum drive
 * logic in the components (`titleMark` is matched inside `title`), and invisible characters
 * would break them.
 */
const PROSE_FIELDS = new Set([
  "title",
  "eyebrow",
  "lede",
  "body",
  "summary",
  "tagline",
  "headline",
  "description",
  "label",
  "q",
  "a",
  "quote",
  "note",
  "caption",
  "text",
  "detail",
  "insight",
  "basedOn",
  "guardrail",
  "points",
  "bullets",
  "paragraphs",
  "heading",
  "pain",
  "outcome",
  "proof",
  "features",
]);

let unreachableUntil = 0;

async function isDraft(): Promise<boolean> {
  if (!readToken()) return false;
  try {
    return (await draftMode()).isEnabled;
  } catch {
    // Outside a request (generateStaticParams, sitemap at build time).
    return false;
  }
}

export async function sanityFetch<T>({
  query,
  params = {},
  tags = [],
}: {
  query: string;
  params?: QueryParams;
  tags?: string[];
}): Promise<T | undefined> {
  if (sanityDisabled || Date.now() < unreachableUntil) return undefined;
  try {
    if (await isDraft()) {
      return await client
        .withConfig({
          token: readToken(),
          perspective: "drafts",
          useCdn: false,
          stega: {
            enabled: true,
            studioUrl,
            filter: (props) => {
              const field = [...props.sourcePath].reverse().find((s) => typeof s === "string");
              return (
                typeof field === "string" && PROSE_FIELDS.has(field) && props.filterDefault(props)
              );
            },
          },
        })
        .fetch<T>(query, params, { cache: "no-store" });
    }
    return await client.fetch<T>(query, params, {
      next: { revalidate: 3600, tags: [SANITY_TAG, ...tags] },
    });
  } catch (error) {
    unreachableUntil = Date.now() + 60_000;
    console.warn(
      `[sanity] ${error instanceof Error ? error.message : String(error)} — serving the local content for a minute.`,
    );
    return undefined;
  }
}

/** Whether visual editing should mount (draft mode on and a read token configured). */
export async function visualEditingEnabled(): Promise<boolean> {
  return isDraft();
}
