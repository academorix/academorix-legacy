import assert from "node:assert/strict";
import test from "node:test";

import { inertAnchors } from "../../src/components/land/kit/live-shot-html.ts";

// A live shot sits inside cards that are links: its anchors must not be anchors (nested <a> breaks
// hydration, React error 418), and must keep their classes, styles and other attributes.
test("anchors become spans, keeping classes, styles and other attributes", () => {
  const out = inertAnchors(
    `<a href="#" class="alink on" style="margin-inline: 0 -8px" aria-current="page">Open</a>`,
  );
  assert.equal(
    out,
    `<span data-a="" data-a-link="" class="alink on" style="margin-inline: 0 -8px" aria-current="page">Open</span>`,
  );
});

test("an anchor without an address is not marked as a link", () => {
  assert.equal(inertAnchors(`<a class="x">y</a>`), `<span data-a="" class="x">y</span>`);
});

test("target, rel and download go with the href; a value holding > is read whole", () => {
  const out = inertAnchors(
    `<a href="https://x.test/?a=1&amp;b=2" target="_blank" rel="noopener" download title="a > b">t</a>`,
  );
  assert.equal(out, `<span data-a="" data-a-link="" title="a > b">t</span>`);
});

test("nothing else is touched: <abbr>, <article>, <aside> and plain text stay", () => {
  const html = `<abbr title="a">x</abbr><article><aside>a</aside></article><svg><a><path/></a></svg><a>z</a>`;
  // An SVG's own anchor stays (it cannot nest in an HTML one); the HTML one after it changes.
  assert.equal(
    inertAnchors(html),
    `<abbr title="a">x</abbr><article><aside>a</aside></article><svg><a><path/></a></svg><span data-a="">z</span>`,
  );
});

test("the result has no anchor left, however many there are", () => {
  const html = `<div><a href="#">1</a><a>2</a><a href="#" class="c">3</a></div>`;
  assert.ok(!/<\/?a[\s>]/.test(inertAnchors(html)));
});
