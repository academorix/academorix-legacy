/**
 * Source links in the visitor's own language (ADR 0083 A2 corpus rule): the corpus holds English
 * and Arabic only, and a link points to the visitor's locale when that page is published there,
 * otherwise to the English one (the Arabic one for an Arabic visitor). The static lists the Worker
 * uses stay in step with the landing's locales and the Help Centre's articles. No network.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { PUBLIC_LOCALES } from "../src/locales.ts";
import { HELP_ARTICLE_PATHS } from "../src/published-pages.ts";
import { retrieve } from "../src/retrieve.ts";
import { landingPrefix, localizeSources, localizedSourceUrl } from "../src/sources.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..", "..");

/** A Help Centre article published in English and Arabic. */
const BOTH = HELP_ARTICLE_PATHS.en.find((p) => p !== "/" && HELP_ARTICLE_PATHS.ar.includes(p))!;

test("the landing prefixes are the landing's fifteen locales", () => {
  const text = readFileSync(join(root, "apps/web/lib/i18n/locale.ts"), "utf8");
  const list = /export const LOCALES = \[([\s\S]*?)\] as const;/.exec(text)?.[1] ?? "";
  const landing = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(landing.length, 15);
  assert.deepEqual(
    PUBLIC_LOCALES.map((l) => landingPrefix(l)),
    landing.map((l) => (l === "en" ? "" : `/${l}`)),
  );
});

test("the Help Centre article list is up to date (published:pages -- --check)", () => {
  const run = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-transform-types",
      "--import",
      "../../../tools/scripts/ts-resolve.mjs",
      "scripts/published-pages.ts",
      "--check",
    ],
    { cwd: pkg, encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stderr);
  assert.ok(BOTH, "an article in both English and Arabic");
  for (const paths of Object.values(HELP_ARTICLE_PATHS))
    for (const p of paths) assert.match(p, /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/, p);
});

test("fr visitor: the fr landing page exists, so the link is the fr URL", () => {
  assert.equal(
    localizedSourceUrl("https://academorix.com/pricing", "fr"),
    "https://academorix.com/fr/pricing",
  );
  assert.equal(localizedSourceUrl("https://academorix.com/", "fr"), "https://academorix.com/fr");
  assert.equal(
    localizedSourceUrl("https://academorix.com/pricing", "zh-Hans"),
    "https://academorix.com/zh-hans/pricing",
  );
});

test("fr visitor: no fr Help Centre article, so the link is the English one", () => {
  assert.equal(
    localizedSourceUrl(`https://help.academorix.com/ar${BOTH}`, "fr"),
    `https://help.academorix.com/en${BOTH}`,
  );
  assert.equal(
    localizedSourceUrl(`https://help.academorix.com/en${BOTH}`, "fr"),
    `https://help.academorix.com/en${BOTH}`,
  );
  // A legal page is written in English and Arabic only.
  assert.equal(
    localizedSourceUrl("https://academorix.com/legal/privacy", "fr"),
    "https://academorix.com/legal/privacy",
  );
});

test("ar visitor: the Arabic page", () => {
  assert.equal(
    localizedSourceUrl(`https://help.academorix.com/en${BOTH}`, "ar"),
    `https://help.academorix.com/ar${BOTH}`,
  );
  assert.equal(
    localizedSourceUrl("https://academorix.com/pricing", "ar"),
    "https://academorix.com/ar/pricing",
  );
  assert.equal(
    localizedSourceUrl("https://academorix.com/legal/privacy", "ar"),
    "https://academorix.com/ar/legal/privacy",
  );
  // The Help Centre home has no Arabic page yet: the English one.
  assert.equal(
    localizedSourceUrl("https://help.academorix.com/en", "ar"),
    "https://help.academorix.com/en",
  );
});

test("en visitor: the English page; a URL outside the allow-list is left as it is", () => {
  assert.equal(
    localizedSourceUrl(`https://help.academorix.com/ar${BOTH}`, "en"),
    `https://help.academorix.com/en${BOTH}`,
  );
  assert.equal(
    localizedSourceUrl("https://academorix.com/ar/pricing", "en"),
    "https://academorix.com/pricing",
  );
  assert.equal(localizedSourceUrl("https://academorix.com/", "en"), "https://academorix.com/");
  assert.equal(
    localizedSourceUrl("https://console.academorix.com/x", "fr"),
    "https://console.academorix.com/x",
  );
});

test("the links are mapped once each, best first", () => {
  assert.deepEqual(
    localizeSources(
      [
        { url: `https://help.academorix.com/en${BOTH}`, title: "A" },
        { url: `https://help.academorix.com/ar${BOTH}`, title: "B" },
        { url: "https://academorix.com/pricing", title: "Pricing" },
      ],
      "ar",
    ),
    [
      { url: `https://help.academorix.com/ar${BOTH}`, title: "A" },
      { url: "https://academorix.com/ar/pricing", title: "Pricing" },
    ],
  );
});

test("retrieval drops a chunk from a locale outside the corpus", async () => {
  const found = await retrieve(
    {
      search: async () => ({
        chunks: [
          { text: "Prix", score: 0.9, item: { key: "fr/academorix.com/fr/pricing.md" } },
          { text: "Plans", score: 0.8, item: { key: "en/academorix.com/pricing.md" } },
          { text: "الخطط", score: 0.7, item: { key: "ar/help.academorix.com/ar/x.md" } },
        ],
      }),
    },
    "plans",
  );
  assert.deepEqual(
    found.chunks.map((c) => c.url),
    ["https://academorix.com/pricing", "https://help.academorix.com/ar/x"],
  );
});
