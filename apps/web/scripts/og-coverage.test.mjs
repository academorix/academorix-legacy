/**
 * Guardrail: every landing route has a share card and a description.
 *
 * Each `page.tsx` under `app/(en)`, `app/ar` and `app/ru` that renders a page (not a redirect, not the
 * catch-all 404) must
 *  - export `generateMetadata` (which sets the description, canonical, hreflang, Open Graph
 *    and `twitter:card` through `pathMetadata` / the share route), and
 *  - sit next to an `opengraph-image.tsx` exporting the image (`default`), `alt`, `size` and
 *    `contentType` — plus `generateStaticParams` in a dynamic segment whose page prerenders.
 * A card inherited from a parent segment doesn't count: a page that sets its own `openGraph`
 * replaces the parent's image, so every route needs its own file.
 *
 * It also checks the locale trees carry the same cards, and that the metadata helpers
 * still emit a description and a large Twitter card. Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TREES = [join(WEB, "app", "(en)"), join(WEB, "app", "ar"), join(WEB, "app", "ru")];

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

const routes = TREES.flatMap((tree) =>
  [...pages(tree)].map((page) => ({ tree, page, dir: dirname(page), src: read(page) })),
).filter((r) => !isRedirect(r.src));

test("there are routes to check", () => {
  assert.ok(routes.length > 20, `found only ${routes.length} routes`);
});

for (const { page, dir, src } of routes) {
  const name = relative(join(WEB, "app"), dir).split(sep).join("/") || "/";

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

test("every locale tree has the same cards as English", () => {
  const cards = (tree) =>
    routes
      .filter((r) => r.tree === tree)
      .map((r) => relative(tree, r.dir).split(sep).join("/"))
      .sort();
  for (const tree of TREES.slice(1)) assert.deepEqual(cards(tree), cards(TREES[0]));
});

test("metadata helpers emit a description and a large Twitter card", () => {
  const seo = read(join(WEB, "lib", "marketing", "seo.ts"));
  const fn = seo.slice(seo.indexOf("export function pathMetadata"));
  assert.match(fn, /\bdescription,/, "pathMetadata sets no description");
  assert.match(fn, /card: "summary_large_image"/);
  assert.match(fn, /canonical: url, languages: languageAlternates\(base\)/);
  const share = read(join(WEB, "components", "share", "share-route.tsx"));
  assert.match(share, /description,/);
  assert.match(share, /card: "summary_large_image"/);
  assert.match(share, /index: false/, "share pages must stay out of search");
});

test("og:locale is en_AE / ar_AE / ru_RU", () => {
  const loc = read(join(WEB, "lib", "i18n", "locale.ts"));
  assert.match(loc, /en: \{[^}]*ogLocale: "en_AE"/);
  assert.match(loc, /ar: \{[^}]*ogLocale: "ar_AE"/);
  assert.match(loc, /ru: \{[^}]*ogLocale: "ru_RU"/);
});
