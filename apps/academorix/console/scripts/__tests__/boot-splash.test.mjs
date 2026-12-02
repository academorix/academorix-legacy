// The one loading screen (W1): index.html carries the brand package's splash verbatim, and the
// inline script shows an academy's crest and name only from a stored public Bootstrap Config.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SPLASH_BOOTSTRAP_KEY,
  SPLASH_CSS,
  SPLASH_SCRIPT,
  splashHtml,
  splashPhase,
} from "../../../../../packages/academorix/brand/src/core/splash.ts";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("index.html inlines the splash styles, markup and script verbatim", () => {
  assert.ok(html.includes(`<style>${SPLASH_CSS}</style>`));
  assert.ok(html.includes(`<div id="root">${splashHtml()}</div>`));
  assert.ok(html.includes(`<script>${SPLASH_SCRIPT}</script>`));
});

test("the splash names Academorix only: no parent-company line, no second loader", () => {
  assert.ok(!/figentra/i.test(splashHtml()));
  assert.equal(splashHtml().match(/boot-track/g)?.length, 1);
  assert.ok(SPLASH_CSS.includes("prefers-reduced-motion:reduce"));
});

/** A minimal DOM for the inline script. */
function run(stored) {
  const el = () => ({
    hidden: true,
    src: "",
    textContent: "",
    classes: new Set(),
    classList: {
      add(c) {
        this.owner.classes.add(c);
      },
    },
  });
  const nodes = { ".boot-crest-light": el(), ".boot-crest-dark": el(), ".boot-name": el() };
  for (const n of Object.values(nodes)) n.classList.owner = n;
  const attrs = new Map();
  const splash = {
    querySelector: (q) => nodes[q] ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
  };
  const window = {
    localStorage: {
      getItem: (k) => (k === SPLASH_BOOTSTRAP_KEY && stored ? JSON.stringify(stored) : null),
    },
  };
  const document = { querySelector: (q) => (q === ".boot-splash" ? splash : null) };
  new Function("window", "document", SPLASH_SCRIPT)(window, document);
  return { nodes, attrs };
}

test("nothing stored: the Academorix state stays", () => {
  const { attrs, nodes } = run(null);
  assert.equal(attrs.has("data-academy"), false);
  assert.equal(nodes[".boot-crest-light"].hidden, true);
});

test("a stored academy shows its crest and name", () => {
  const { attrs, nodes } = run({
    payload: {
      academy: {
        name: "Oryx",
        logo: { light: "https://x.test/l.png", dark: "https://x.test/d.png" },
      },
    },
  });
  assert.equal(attrs.get("data-academy"), "");
  assert.equal(attrs.get("aria-label"), "Oryx");
  assert.equal(nodes[".boot-name"].textContent, "Oryx");
  assert.equal(nodes[".boot-crest-light"].src, "https://x.test/l.png");
  assert.equal(nodes[".boot-crest-dark"].src, "https://x.test/d.png");
  assert.equal(nodes[".boot-crest-light"].classes.size, 0);
});

test("a lone logo stands in for the other mode on a tile; a non-https logo is dropped", () => {
  const lone = run({
    payload: { academy: { name: "A", logo: { light: null, dark: "https://x.test/d.png" } } },
  });
  assert.equal(lone.nodes[".boot-crest-light"].src, "https://x.test/d.png");
  assert.ok(lone.nodes[".boot-crest-light"].classes.has("boot-tile"));
  assert.equal(lone.nodes[".boot-crest-dark"].classes.size, 0);
  const unsafe = run({
    payload: { academy: { name: "A", logo: { light: "javascript:1", dark: "http://x" } } },
  });
  assert.equal(unsafe.nodes[".boot-crest-light"].hidden, true);
  assert.equal(unsafe.attrs.get("data-academy"), "");
});

test("a replaced copy carries on mid-sweep", () => {
  assert.equal(splashPhase(0), "-0ms");
  assert.equal(splashPhase(1500), "-300ms");
});
