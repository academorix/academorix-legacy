/**
 * Guardrail: every landing route has a share card and a description.
 *
 * Each `page.tsx` under `app/[locale]` that renders a page (not a redirect, not the
 * catch-all 404) must
 *  - export `generateMetadata` (which sets the description, canonical, hreflang, Open Graph
 *    and `twitter:card` through `pathMetadata` / the share route), and
 *  - sit next to an `opengraph-image.tsx` exporting the image (`default`), `alt`, `size` and
 *    `contentType` — plus `generateStaticParams` in a dynamic segment whose page prerenders.
 * A card inherited from a parent segment doesn't count: a page that sets its own `openGraph`
 * replaces the parent's image, so every route needs its own file.
 *
 * It also checks the metadata helpers still emit a description and a large Twitter card.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOCALE_DIR = join(WEB, "src", "app", "[locale]");

function* pages(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name.startsWith("[...")) continue; // the catch-all 404
      yield* pages(path);
    } else if (name === "page.tsx") yield path;
  }
}

const read = (p) => readFileSync(p, "utf8");
const exportsName = (src, name) =>
  new RegExp(`export\\s+(?:const|async\\s+function|function)\\s+${name}\\b`).test(src);
const isRedirect = (src) =>
  /\b(?:permanentRedirect|redirect)\(/.test(src) && !exportsName(src, "generateMetadata");

const routes = [...pages(LOCALE_DIR)]
  .map((page) => ({
    page,
    dir: dirname(page),
    src: read(page),
  }))
  .filter((r) => !isRedirect(r.src));

test("there are routes to check", () => {
  assert.ok(routes.length > 20, `found only ${routes.length} routes`);
});

for (const { page, dir, src } of routes) {
  const name = relative(LOCALE_DIR, dirname(page)).split(sep).join("/") || "/";

  test(`${name}: page exports generateMetadata`, () => {
    assert.ok(
      exportsName(src, "generateMetadata") || exportsName(src, "metadata"),
      `${relative(WEB, page)} has no metadata export`,
    );
  });

  test(`${name}: has its own opengraph-image`, () => {
    const og = join(dir, "opengraph-image.tsx");
    assert.ok(existsSync(og), `missing ${relative(WEB, og)}`);
    const img = read(og);
    assert.match(img, /export default\b/, "no default export (the image)");
    for (const n of ["alt", "size", "contentType"])
      assert.ok(exportsName(img, n), `${relative(WEB, og)} doesn't export ${n}`);
    if (exportsName(src, "generateStaticParams"))
      assert.ok(
        exportsName(img, "generateStaticParams"),
        `${relative(WEB, og)} must prerender the same params as its page`,
      );
  });
}

test("metadata helpers emit a description and a large Twitter card", () => {
  // Both helpers build their tags with defineShareMeta (behaviour: share-meta.test.mjs).
  const seo = read(join(WEB, "src", "functions", "marketing", "seo.function.ts"));
  const fn = seo.slice(seo.indexOf("export function pathMetadata"));
  assert.match(
    fn,
    /defineShareMeta\(\{[\s\S]*?description: stegaClean\(seo\.description\)/,
    "pathMetadata sets no description",
  );
  // hreflang on every indexable page; a noindex page names no language versions of itself
  // (behaviour: indexing.test.mjs).
  assert.match(fn, /alternates: !indexing\.noIndex/);
  const meta = read(join(WEB, "src", "functions", "marketing", "share-meta.function.ts"));
  assert.match(meta, /card: "summary_large_image"/);
  const share = read(join(WEB, "src", "components", "share", "share-route.tsx"));
  assert.match(
    share,
    /defineShareMeta\(\{.*description.*noIndex: true/,
    "share pages must stay out of search",
  );
});

test("og:locale is en_AE / ar_AE / ru_RU", () => {
  const loc = read(join(WEB, "src", "functions", "i18n", "locale.function.ts"));
  assert.match(loc, /en: \{[^}]*ogLocale: "en_AE"/);
  assert.match(loc, /ar: \{[^}]*ogLocale: "ar_AE"/);
  assert.match(loc, /ru: \{[^}]*ogLocale: "ru_RU"/);
});
