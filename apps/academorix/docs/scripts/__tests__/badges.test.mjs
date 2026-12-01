// `pnpm --filter @academorix/docs test`: the status and "Updated" badges (ACA-2691, Help canvas v3
// "states" board) and what they promise beyond the pill itself.
//   - the badge on every article and in the rail: the status from flags.ts, the `updated` day
//   - "Beta, by invitation: these pages are not in search engines": a by-invitation product's
//     articles, tab and sections are noindex, out of the sitemap and noindex as Markdown
//   - the `updated` day is the link preview's modified time and the sitemap's last-modified day
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pageFacts, pageNoindex } from "../../src/functions/page-facts.ts";
import {
  frontedProduct,
  keptOutOfSearch,
  pageStatus,
  PRODUCT_STAGES,
  ROLE_PAGE_PRODUCTS,
} from "../../src/functions/products.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(app, path), "utf8");

test("only a by-invitation product stays out of search engines, as its badge says", () => {
  assert.equal(keptOutOfSearch("oversight"), true);
  for (const product of [
    "academorix",
    "start",
    "pay",
    "studio",
    "developers",
    "planner",
    "nowhere",
  ])
    assert.equal(keptOutOfSearch(product), false, product);
  // The same answer as the badge: every product whose status is "Beta, by invitation", and no other.
  for (const product of Object.keys(PRODUCT_STAGES)) {
    const status = pageStatus(product, "none");
    assert.equal(keptOutOfSearch(product), status?.kind === "invitation", product);
    assert.equal(keptOutOfSearch(product), status?.noindex ?? false, product);
  }
});

test("an article, a tab and a section of a by-invitation product are all kept out", () => {
  assert.equal(pageNoindex({ product: "oversight" }, ["oversight", "cases", "open-a-case"]), true);
  assert.equal(pageNoindex(null, ["oversight"]), true, "the product's own page (its tab)");
  assert.equal(pageNoindex(null, ["oversight", "inspections"]), true, "a section's own page");
  assert.equal(pageNoindex({ product: "oversight" }, undefined), true, "the frontmatter decides");
  assert.equal(pageNoindex({ product: "academorix" }, ["academorix", "attendance"]), false);
  assert.equal(pageNoindex({ product: "studio" }, ["studio"]), false, "plain Beta is indexed");
  assert.equal(pageNoindex(null, undefined), false, "the home");
  assert.equal(pageNoindex(undefined, []), false);
});

test("a role page that fronts a product takes its stage: the Authority's is Beta, by invitation", () => {
  const authority = ["start", "choose-your-role", "authority"];
  assert.equal(frontedProduct(authority), "oversight");
  const data = { product: "start", status: "none", permission: "none" };
  assert.deepEqual(pageFacts(data, "en", authority)?.status, {
    kind: "invitation",
    words: "Beta, by invitation",
  });
  assert.equal(pageNoindex(data, authority), true, "kept out of search engines like Oversight");
  // Every other role page, and the same page name elsewhere, stays a Start here page.
  for (const slug of [
    ["start", "choose-your-role", "operator"],
    ["start", "choose-your-role", "owner"],
    ["start", "sign-in", "authority"],
    ["start", "choose-your-role"],
    ["start", "choose-your-role", "authority", "more"],
    undefined,
  ]) {
    assert.equal(frontedProduct(slug), undefined, String(slug));
    assert.equal(pageNoindex(data, slug), false, String(slug));
    assert.equal(pageFacts(data, "en", slug)?.status?.kind, "live", String(slug));
  }
  // Each fronted product is a real one; an inherited key is never read as a role.
  for (const product of Object.values(ROLE_PAGE_PRODUCTS)) assert.ok(product in PRODUCT_STAGES);
  assert.equal(frontedProduct(["start", "choose-your-role", "toString"]), undefined);
  assert.match(
    read("src/app/[lang]/[[...slug]]/page.tsx"),
    /pageFacts\(page\.data, lang, slug\)/,
    "the article's badge asks with its address",
  );
});

test("the page metadata, the sitemap and the Markdown keep the promise", () => {
  const page = read("src/app/[lang]/[[...slug]]/page.tsx");
  assert.match(page, /noindex: pageNoindex\(null, slug\)/, "a tab or section page asks");
  assert.match(page, /noindex: pageNoindex\(page\.data, slug\)/, "an article asks");
  assert.match(page, /updated: slug\?\.length \? page\.data\.updated : undefined/);

  const seo = read("src/functions/seo.function.ts");
  assert.match(seo, /INDEXABLE && written && !noindex/, "noindex wins over production");
  assert.match(seo, /modifiedTime: updated/, "the Updated day is the preview's modified time");

  const sitemap = read("src/app/sitemap.ts");
  assert.equal(sitemap.match(/!pageNoindex\(/g)?.length, 2, "sections and articles both filtered");
  assert.match(sitemap, /lastModified: page\.data\.updated/, "each language's own Updated day");

  const md = read("src/app/md/[lang]/[...slug]/route.ts");
  assert.match(md, /pageNoindex\(page\.data, slug\) \? \{ "X-Robots-Tag": "noindex" \}/);
});

test("every article shows its status and Updated badges at the top and the day in the rail", () => {
  const page = read("src/app/[lang]/[[...slug]]/page.tsx");
  assert.match(page, /<StatusBadge kind=\{facts\?\.status\?\.kind\} lang=\{lang\} \/>/);
  assert.match(page, /<UpdatedBadge day=\{page\.data\.updated\} lang=\{lang\} \/>/);
  assert.match(page, /updated: page\.data\.updated,/, "the rail's Updated line");
  const badge = read("src/components/brand-illustration/status-badge.tsx");
  // An icon and a word every time, never colour alone (the states board).
  assert.match(badge, /<LineIcon name=\{icon\} \/>\s*\{children\}/);
  assert.match(badge, /<time dateTime=\{day\}>/);
});
