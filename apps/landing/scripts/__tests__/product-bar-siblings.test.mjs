/*
 * Markup pin for the product bar's sibling links (src/components/land/shell/product-bar-client.tsx).
 * They were a render-time helper function inside the bar, which oxlint react/refs read as touching
 * refs while rendering (it hands the press handler, which closes the menu through refs, to the
 * links). They are now a component of their own. The expected markup below was produced by the old
 * helper with the same stand-ins for the links, the status chip and the arrow, so this proves the
 * markup is unchanged: the same elements, order, classes, the current page marked, the Coming chip
 * and the optional group label. The component text is cut out of the source, compiled with
 * TypeScript's JSX transform and rendered by the real React server renderer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const src = readFileSync(
  new URL("../../src/components/land/shell/product-bar-client.tsx", import.meta.url),
  "utf8",
);
const at = src.indexOf("function SiblingLinks(");
const end = src.indexOf("\n}\n", at);
assert.ok(at > 0 && end > at, "SiblingLinks was not found in the product bar");
const js = ts.transpileModule(src.slice(at, end + 2), {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
}).outputText;

const Link = ({ children, ...p }) => createElement("a", p, children);
const Status = ({ kind, children }) => createElement("b", { "data-kind": kind }, children);
const ArrowRight = (p) => createElement("svg", p);
const React = { createElement, Fragment: Symbol.for("react.fragment") };
const SiblingLinks = new Function(
  "React",
  "Link",
  "Status",
  "ArrowRight",
  js + "\nreturn SiblingLinks;",
)(React, Link, Status, ArrowRight);

const bar = {
  href: "/product/a",
  groupLabel: "Products",
  seeAll: { href: "/products", name: "See all" },
  siblings: [
    { href: "/product/a", name: "A" },
    { href: "/product/b", name: "B", coming: true },
    { href: "/product/c", name: "C" },
  ],
};
const copy = { coming: "Coming" };
const render = (props) =>
  renderToStaticMarkup(createElement(SiblingLinks, { bar, copy, ...props }));

const WITH_LABEL =
  '<span aria-hidden="true" class="lk-pbar-ml">Products</span><ul class="lk-pbar-mlist"><li><a aria-current="page" class="lk-pbar-mi" href="/product/a"><span class="lk-pbar-tl">A</span></a></li><li><a class="lk-pbar-mi" href="/product/b"><span class="lk-pbar-tl">B</span><b data-kind="coming">Coming</b></a></li><li><a class="lk-pbar-mi" href="/product/c"><span class="lk-pbar-tl">C</span></a></li></ul><a class="lk-pbar-mall" href="/products">See all<svg aria-hidden="true" class="rtl:-scale-x-100"></svg></a>';
const WITHOUT_LABEL =
  '<ul class="lk-pbar-mlist"><li><a aria-current="page" class="lk-pbar-mi" href="/product/a"><span class="lk-pbar-tl">A</span></a></li><li><a class="lk-pbar-mi" href="/product/b"><span class="lk-pbar-tl">B</span><b data-kind="coming">Coming</b></a></li><li><a class="lk-pbar-mi" href="/product/c"><span class="lk-pbar-tl">C</span></a></li></ul><a class="lk-pbar-mall" href="/products">See all<svg aria-hidden="true" class="rtl:-scale-x-100"></svg></a>';

describe("the product bar's sibling links", () => {
  it("draw the group label, every sibling and See all, as before", () => {
    assert.equal(render({ onPick() {} }), WITH_LABEL);
    assert.equal(render({}), WITH_LABEL);
  });

  it("leave the group label out in the phone sheet, which has its own heading", () => {
    assert.equal(render({ label: false, onPick() {} }), WITHOUT_LABEL);
  });

  it("mark the current page and the Coming sibling", () => {
    const html = render({});
    assert.match(html, /aria-current="page" class="lk-pbar-mi" href="\/product\/a"/);
    assert.match(html, /<b data-kind="coming">Coming<\/b>/);
  });
});
