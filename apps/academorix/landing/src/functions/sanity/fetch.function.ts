/**
 * The one way the landing reads Sanity.
 *
 * - Published content comes from the CDN with Next's data cache, tagged for on-demand
 *   revalidation (`/api/revalidate`) and a one-hour safety net.
 * - Draft mode (Presentation tool) reads drafts with the viewer token and stega-encodes prose
 *   for click-to-edit — only when `SANITY_API_READ_TOKEN` is set *and* draft mode is on.
 * - Sanity is the content source: a failure throws. The loader (`lib/marketing/content`) catches
 *   an unreachable Sanity during `next build` only and serves the bundled snapshot (`snapshot.ts`);
 *   at runtime Next keeps serving the last good cached page. Offline builds and tests set
 *   `SANITY_DISABLED=1`, and the loader never calls this then.
 */
import type { QueryParams } from "next-sanity";
import { draftMode } from "next/headers";

import { client } from "./client.function";
import { readToken, sanityDisabled, studioUrl } from "./env.function";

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
}): Promise<T> {
  if (sanityDisabled) throw new Error("[sanity] read while SANITY_DISABLED=1");
  if (await isDraft()) {
    return client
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
  return client.fetch<T>(query, params, {
    next: { revalidate: 3600, tags: [SANITY_TAG, ...tags] },
  });
}

/** Whether visual editing should mount (draft mode on and a read token configured). */
export async function visualEditingEnabled(): Promise<boolean> {
  return isDraft();
}
