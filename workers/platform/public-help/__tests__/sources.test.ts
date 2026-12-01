/**
 * Source links in the visitor's own language (ADR 0083 A2 corpus rule): the corpus holds English
 * and Arabic only, and a link points to the visitor's locale when that page is published there,
 * otherwise to the English one (the Arabic one for an Arabic visitor). The static lists the Worker
 * uses stay in step with the landing's locales and the Help Centre's articles. No network.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { PUBLIC_LOCALES } from "../src/locales.ts";
import {
  HELP_ARTICLE_PATHS,
  HELP_ARTICLE_TITLES,
  LANDING_PAGE_TITLES,
} from "../src/published-pages.ts";
import { retrieve } from "../src/retrieve.ts";
import {
  landingPrefix,
  localizedSourceTitle,
  localizeSources,
  localizedSourceUrl,
} from "../src/sources.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..", "..");

/** A Help Centre article published in English and Arabic. */
const BOTH = HELP_ARTICLE_PATHS.en.find((p) => p !== "/" && HELP_ARTICLE_PATHS.ar.includes(p))!;

test("the landing prefixes are the landing's fifteen locales", () => {
  const text = readFileSync(
    join(root, "apps/academorix/landing/src/functions/i18n/locale.function.ts"),
    "utf8",
  );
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
      "../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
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
      { url: `https://help.academorix.com/ar${BOTH}`, title: HELP_ARTICLE_TITLES.ar[BOTH] },
      { url: "https://academorix.com/ar/pricing", title: LANDING_PAGE_TITLES.ar["/pricing"] },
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

/** The Help Centre's article files with their language and path, read the way the generator does. */
function articleFiles(): { locale: "en" | "ar" | "ru"; path: string; optOut: boolean }[] {
  const dir = join(root, "apps/academorix/docs/src/content/docs");
  const out: { locale: "en" | "ar" | "ru"; path: string; optOut: boolean }[] = [];
  for (const rel of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const m = /^(.*?)([^/]+?)(?:\.(ar|ru))?\.mdx$/.exec(rel);
    if (!m) continue;
    const slugs = `${m[1]}${m[2] === "index" ? "" : m[2]}`.replace(/\/$/, "");
    const text = readFileSync(join(dir, rel), "utf8");
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
    if (!/^title:/m.test(front)) continue;
    out.push({
      locale: (m[3] as "ar" | "ru" | undefined) ?? "en",
      path: slugs ? `/${slugs}` : "/",
      optOut: /^assistant:\s*["']?false["']?\s*$/m.test(front),
    });
  }
  return out;
}

test("every published article is listed, the ones the assistant leaves out included", () => {
  const files = articleFiles();
  assert.ok(
    files.some((f) => f.optOut),
    "the Help Centre has an article with assistant: false",
  );
  for (const f of files) {
    assert.ok(HELP_ARTICLE_PATHS[f.locale].includes(f.path), `${f.locale} ${f.path} is listed`);
    assert.ok(HELP_ARTICLE_TITLES[f.locale][f.path], `${f.locale} ${f.path} has a title`);
  }
  for (const locale of ["en", "ar", "ru"] as const)
    assert.equal(
      HELP_ARTICLE_PATHS[locale].length,
      files.filter((f) => f.locale === locale).length,
      locale,
    );
});

test("a Russian visitor reaches the Russian article, titled in Russian", () => {
  assert.ok(HELP_ARTICLE_PATHS.ru.length > 0, "the Help Centre has Russian articles");
  const path = HELP_ARTICLE_PATHS.ru.find((p) => p !== "/")!;
  const [link] = localizeSources(
    [{ url: `https://help.academorix.com/en${path}`, title: "English title" }],
    "ru",
  );
  assert.equal(link?.url, `https://help.academorix.com/ru${path}`);
  assert.equal(link?.title, HELP_ARTICLE_TITLES.ru[path]);
  assert.notEqual(link?.title, "English title");
});

test("a link's title is the title of the page it points at, in that page's language", () => {
  // A French visitor has no French article: the English page, so the English title.
  const [en] = localizeSources(
    [{ url: `https://help.academorix.com/ar${BOTH}`, title: "kept" }],
    "fr",
  );
  assert.equal(en?.title, HELP_ARTICLE_TITLES.en[BOTH]);
  // An Arabic visitor: the Arabic title, whichever language the retrieved chunk was in.
  const [ar] = localizeSources(
    [{ url: `https://help.academorix.com/en${BOTH}`, title: "kept" }],
    "ar",
  );
  assert.equal(ar?.title, HELP_ARTICLE_TITLES.ar[BOTH]);
  // The landing: the dictionary's title in the visitor's language, English where it has none.
  const fr = LANDING_PAGE_TITLES.fr["/pricing"];
  assert.ok(fr && fr !== LANDING_PAGE_TITLES.en["/pricing"], "the fr dictionary has the title");
  assert.equal(localizedSourceTitle("https://academorix.com/fr/pricing", "Pricing"), fr);
  assert.equal(
    localizedSourceTitle("https://academorix.com/fr", "Home"),
    LANDING_PAGE_TITLES.fr["/"] ?? LANDING_PAGE_TITLES.en["/"],
  );
  // A page the lists do not know keeps the retrieved chunk's title.
  assert.equal(localizedSourceTitle("https://academorix.com/not-a-page", "Kept"), "Kept");
  assert.equal(localizedSourceTitle("https://console.academorix.com/x", "Kept"), "Kept");
});
