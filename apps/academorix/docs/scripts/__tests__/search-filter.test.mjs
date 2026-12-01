// `pnpm --filter @academorix/docs test`: search filtered by product (ACA-2692; Help canvas v3
// HelpSearch and HelpPhoneSearch).
//   - one search across every tab: each page is tagged with its product tab, and one filter per tab
//   - an address chooses a product only when it names one of the language's tabs
//   - the `/search` page's address follows the box and the pills
//   - "nothing matches" names the chosen product and offers "Search all products"; never an
//     "Ask the Assistant" (the header's deep link is the only way to it, CTO 29 Nov)
//   - the dialog and the page both show the pills with the product's mark, "All products" first
//   - every new word exists in en, ar and ru
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(app, path), "utf8");

const { noResultWords, pickProduct, readSearch, searchHref } =
  await import("../../src/functions/search-filter.ts");
const { CHROME } = await import("../../src/functions/chrome-copy.ts");
const { SUPPORT_URL } = await import("../../src/functions/site.function.ts");
const { SearchEmpty } = await import("../../src/components/brand-illustration/search-empty.tsx");

const TAGS = [
  { name: "Academorix", value: "academorix" },
  { name: "App", value: "app" },
  { name: "Pay", value: "pay" },
];

test("an address chooses a product only when it is one of the language's tabs", () => {
  assert.equal(pickProduct("pay", TAGS), "pay");
  assert.equal(pickProduct("nowhere", TAGS), undefined);
  assert.equal(pickProduct("", TAGS), undefined);
  assert.equal(pickProduct(null, TAGS), undefined);
  assert.equal(pickProduct("pay", []), undefined, "no tabs, no filter");
  assert.deepEqual(readSearch("?q=wristband%20refund&product=pay", TAGS), {
    q: "wristband refund",
    product: "pay",
  });
  assert.deepEqual(readSearch("?q=register&product=..%2Fadmin", TAGS), {
    q: "register",
    product: undefined,
  });
  assert.deepEqual(readSearch("", TAGS), { q: "", product: undefined });
});

test("the search page's address follows the box and the pills", () => {
  assert.equal(searchHref("/en/search", "", undefined), "/en/search");
  assert.equal(searchHref("/en/search", "   ", undefined), "/en/search");
  assert.equal(searchHref("/en/search", "register", undefined), "/en/search?q=register");
  assert.equal(
    searchHref("/ar/search", "wristband refund", "pay"),
    "/ar/search?q=wristband+refund&product=pay",
  );
  assert.equal(searchHref("/en/search", "", "pay"), "/en/search?product=pay");
  // What the page writes, it reads back.
  const href = searchHref("/ru/search", "счёт & оплата", "pay");
  assert.deepEqual(readSearch(href.slice(href.indexOf("?")), TAGS), {
    q: "счёт & оплата",
    product: "pay",
  });
});

test("nothing matches: the chosen product is named and the search was narrowed to it", () => {
  const pay = TAGS[2];
  assert.deepEqual(noResultWords(CHROME.en.search, " wristband refund ", pay), {
    title: "Nothing in Pay matches “wristband refund”",
    hint: "Check the spelling or try fewer words. You searched Pay only.",
  });
  assert.deepEqual(noResultWords(CHROME.en.search, "wristband refund", undefined), {
    title: "Nothing matches “wristband refund”",
    hint: "Check the spelling or try fewer words.",
  });
  for (const lang of ["en", "ar", "ru"]) {
    const words = CHROME[lang].search;
    for (const key of ["none", "noneIn", "noneHint", "onlyIn", "searchAll"])
      assert.ok(words[key], `${lang}: search.${key}`);
    assert.match(words.none, /\{q\}/, `${lang}: none names the words`);
    assert.match(
      words.noneIn,
      /\{product\}[\s\S]*\{q\}|\{q\}[\s\S]*\{product\}/,
      `${lang}: noneIn`,
    );
    assert.match(words.onlyIn, /\{product\}/, `${lang}: onlyIn names the product`);
    const { title, hint } = noResultWords(words, "x", pay);
    assert.doesNotMatch(`${title} ${hint}`, /\{\w+\}/, `${lang}: every placeholder filled`);
    assert.ok(title.includes("Pay") && hint.includes("Pay"), `${lang}: names the product`);
  }
});

test("nothing matches offers Search all products only with a product chosen, and no Assistant", () => {
  const render = (product, lang = "en") =>
    renderToStaticMarkup(
      h(SearchEmpty, {
        words: CHROME[lang].search,
        contact: "Contact support",
        q: "wristband refund",
        product,
        onSearchAll: () => {},
      }),
    );
  const narrowed = render(TAGS[2]);
  assert.match(narrowed, /role="status"/);
  assert.match(
    narrowed,
    /<button class="help-button" type="button">.*Search all products<\/button>/,
  );
  assert.ok(narrowed.includes(`href="${SUPPORT_URL}"`), "Contact support is the support page");
  assert.match(narrowed, /Nothing in Pay matches/);
  const everywhere = render(undefined);
  assert.doesNotMatch(everywhere, /<button/, "no Search all products when nothing is chosen");
  assert.match(everywhere, /Nothing matches/);
  for (const markup of [narrowed, everywhere, render(TAGS[2], "ar"), render(TAGS[2], "ru")])
    assert.doesNotMatch(markup, /Assistant|assistant|help-ai|المساعد|Ассистент/);
  assert.match(render(TAGS[2], "ar"), /البحث في كل المنتجات/);
});

test("one search across every tab, with a filter per product tab in the dialog and on the page", () => {
  // The index tags every page with its product, which is its folder (lib/frontmatter.ts).
  assert.match(read("src/app/api/search/route.ts"), /tag: page\.data\.product/);
  // The filters are the menu's product tabs, read once for the dialog and the page.
  assert.match(
    read("src/constants/catalog.constant.ts"),
    /export function searchTags\(lang: Lang\)/,
  );
  assert.match(read("src/app/[lang]/layout.tsx"), /options: \{ tags: searchTags\(lang\) \}/);
  assert.match(read("src/app/[lang]/search/page.tsx"), /tags=\{searchTags\(lang\)\}/);
  // The dialog: "All products" first, then each tab's pill with its mark; nothing matches → §3.
  const dialog = read("src/components/search-dialog/search-dialog.tsx");
  assert.match(
    dialog,
    /\{words\.allProducts\}[\s\S]*<ProductMark product=\{t\.value\} \/>\s*\{t\.name\}/,
  );
  assert.match(dialog, /Empty=\{\(\) => \(\s*<SearchEmpty/);
  assert.match(dialog, /onSearchAll=\{\(\) => setTag\(undefined\)\}/);
  // The page: the same pills, the filter passed to the search, results grouped by product.
  const page = read("src/components/search-page/search-page.tsx");
  assert.match(page, /useStaticSearch\(\{\s*from: "\/api\/search",\s*locale: lang,\s*tag,/);
  assert.match(page, /aria-pressed=\{tag === undefined\}[\s\S]*\{words\.allProducts\}/);
  assert.match(
    page,
    /aria-pressed=\{tag === t\.value\}[\s\S]*<ProductMark product=\{t\.value\} \/>/,
  );
  assert.match(page, /readSearch\(window\.location\.search, tags\)/);
  assert.match(page, /groupByProduct\(pages, names\)/);
  assert.match(page, /<SearchEmpty/);
  // The look lives in the stylesheet.
  const css = read("src/styles/globals.css");
  for (const part of ["help-search-empty", "help-search-empty-title", "help-search-empty-link"])
    assert.match(css, new RegExp(`\\.${part} \\{`), part);
});
