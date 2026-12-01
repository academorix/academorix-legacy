/**
 * robots.txt rules of the marketing site (SEO / GEO audit L12). Dependency-free.
 *
 * AI crawlers are named on purpose and allowed: answer engines can only describe Academorix
 * correctly if they may read academorix.com. (A Cloudflare zone setting that blocks AI bots at
 * the edge overrides this file; the owner keeps the two in step.) Academy sites keep their own
 * copy of this list in apps/sites/renderer/src/functions/seo.function.ts, where it follows each academy's "don't index" switch.
 */
export const AI_CRAWLERS: readonly string[] = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "Bingbot",
  "CCBot",
];

/** Paths no crawler needs: API routes (form posts, webhooks). */
const PRIVATE_PATHS = ["/api/"];

export interface RobotsFile {
  rules: { userAgent: string | string[]; allow?: string; disallow?: string | string[] }[];
  sitemap?: string;
}

/**
 * Production: everyone may crawl, the AI crawlers by name, with the sitemap. Any other origin
 * (staging, previews): everything is disallowed for everyone, the AI crawlers by name too.
 */
export function robotsFile(o: { indexable: boolean; sitemap: string }): RobotsFile {
  const agents = [...AI_CRAWLERS];
  if (!o.indexable)
    return {
      rules: [
        { userAgent: "*", disallow: "/" },
        { userAgent: agents, disallow: "/" },
      ],
    };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      { userAgent: agents, allow: "/", disallow: PRIVATE_PATHS },
    ],
    sitemap: o.sitemap,
  };
}
