/** robots.txt rules (audit L12) and the search-engine verification tags (L10). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AI_CRAWLERS, robotsFile } from "../../src/functions/marketing/ai-crawlers.function.ts";
import { verificationMeta } from "../../src/functions/marketing/verification.function.ts";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

// site.ts reads the company facts from `@academorix/domain` (source, through ts-resolve).
const { isIndexableOrigin } = await import("../../src/functions/marketing/site.function.ts");

const SITEMAP = "https://academorix.com/sitemap.xml";

test("ACA-2487: only the production apex is indexable, www is not", () => {
  assert.equal(isIndexableOrigin("https://academorix.com"), true);
  assert.equal(isIndexableOrigin("https://academorix.com/"), true);
  assert.equal(isIndexableOrigin("https://www.academorix.com"), false);
  assert.equal(isIndexableOrigin("https://www.academorix.com/"), false);
  // Staging, previews, other schemes and look-alike hosts stay noindex.
  for (const origin of [
    "https://academorix.online",
    "https://www.academorix.online",
    "http://academorix.com",
    "https://staging.academorix.com",
    "https://academorix.com.evil.example",
    "https://evilacademorix.com",
    "http://localhost:3000",
  ])
    assert.equal(isIndexableOrigin(origin), false, origin);
});

test("production allows search engines and every named AI crawler", () => {
  const r = robotsFile({ indexable: true, sitemap: SITEMAP });
  assert.equal(r.sitemap, SITEMAP);
  assert.deepEqual(r.rules[0], { userAgent: "*", allow: "/", disallow: ["/api/"] });
  assert.deepEqual(r.rules[1].userAgent, [...AI_CRAWLERS]);
  assert.equal(r.rules[1].allow, "/");
  for (const bot of [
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
  ])
    assert.ok(AI_CRAWLERS.includes(bot), bot);
  assert.equal(new Set(AI_CRAWLERS).size, AI_CRAWLERS.length);
});

test("any other origin disallows everything, the AI crawlers by name too", () => {
  const r = robotsFile({ indexable: false, sitemap: SITEMAP });
  assert.equal(r.sitemap, undefined);
  assert.deepEqual(r.rules, [
    { userAgent: "*", disallow: "/" },
    { userAgent: [...AI_CRAWLERS], disallow: "/" },
  ]);
});

test("academy sites carry the same crawler list", async () => {
  const sites = readFileSync(
    new URL("../../../../sites/sites/src/functions/seo.function.ts", import.meta.url),
    "utf8",
  );
  const block = sites.slice(sites.indexOf("export const AI_CRAWLERS"));
  const list = [...block.slice(0, block.indexOf("];")).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list, [...AI_CRAWLERS]);
});

test("verification tags render only for the values that are set", () => {
  assert.equal(verificationMeta({}), undefined);
  assert.equal(verificationMeta({ google: "", bing: "  " }), undefined);
  assert.deepEqual(verificationMeta({ google: "abcDEF123_-xyz" }), { google: "abcDEF123_-xyz" });
  assert.deepEqual(verificationMeta({ bing: "0123456789ABCDEF" }), {
    other: { "msvalidate.01": "0123456789ABCDEF" },
  });
  assert.deepEqual(verificationMeta({ google: " abcDEF123_-xyz ", bing: "0123456789ABCDEF" }), {
    google: "abcDEF123_-xyz",
    other: { "msvalidate.01": "0123456789ABCDEF" },
  });
});

test("a value that is not a verification string never reaches the page", () => {
  for (const bad of ['"><script>', "has space here", "short", "x".repeat(200)])
    assert.equal(verificationMeta({ google: bad, bing: bad }), undefined, bad);
});

test("the site reads the two public variables by their literal names", () => {
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(seo, /process\.env\.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION/);
  assert.match(seo, /process\.env\.NEXT_PUBLIC_BING_SITE_VERIFICATION/);
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  assert.match(readme, /NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION/);
  assert.match(readme, /NEXT_PUBLIC_BING_SITE_VERIFICATION/);
});
