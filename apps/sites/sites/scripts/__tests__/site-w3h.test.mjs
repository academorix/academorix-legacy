/**
 * Wave 3h on the public site (15 Nov 2026): the policy text's safe subset, and source guards for
 * the pieces the boards changed: the open day strip, the form section, the app band, the offers
 * note, and a priced trial's price on the trial page and the sticky bar.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  inline,
  plainText,
  policyBlocks,
  safeHref,
} from "../../src/functions/policy-text.function.ts";
import { W as WORDS } from "../fixtures/words.mjs";

const W = WORDS.en;

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

test("a policy's text draws headings, bold, links and lists, and nothing else", () => {
  const blocks = policyBlocks([
    "### Cancelling\nYou can cancel **at any time** by writing to [us](mailto:hello@elite.example).",
    "- Pay by card\n- Pay at the desk",
    "A plain paragraph.",
  ]);
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ["h", "p", "ul", "p"],
  );
  const ul = blocks[2];
  assert.equal(ul.kind === "ul" && ul.items.length, 2);
  const para = blocks[1];
  assert.equal(para.kind, "p");
  const kinds = para.kind === "p" ? para.parts.map((p) => p.kind) : [];
  assert.deepEqual(kinds, ["text", "bold", "text", "link", "text"]);
  assert.equal(plainText(blocks).includes("**"), false);
});

test("a link is drawn only for https, mailto, tel or a page of the site", () => {
  assert.deepEqual(safeHref("https://elite.example/terms"), {
    href: "https://elite.example/terms",
    external: true,
  });
  assert.deepEqual(safeHref("/refunds"), { href: "/refunds", external: false });
  assert.deepEqual(safeHref("mailto:a@b.example"), { href: "mailto:a@b.example", external: false });
  for (const bad of [
    "javascript:alert(1)",
    "http://elite.example",
    "//evil.example",
    "data:text/html,x",
    "ftp://x.example",
  ])
    assert.equal(safeHref(bad), null, bad);
  // A refused address leaves its words as plain text, never a link.
  assert.equal(
    inline("[click](javascript:alert(1))").some((p) => p.kind === "link"),
    false,
  );
  assert.equal(inline("[click](javascript:alert(1))")[0]?.text, "click");
});

test("the policy page draws the subset as elements and never sets HTML", () => {
  const src = read("src", "components", "site", "generated", "policy.tsx");
  assert.match(src, /policyBlocks\(/);
  assert.equal(/dangerouslySetInnerHTML/.test(src), false);
});

test("the open day strip is the board's: date block, eyebrow, title, one line, the button at the end", () => {
  const src = read("src", "components", "site", "sections", "openday.tsx");
  assert.match(src, /className="sx-od"/);
  assert.match(src, /className="st-date"/);
  assert.match(src, /openDayState\(s, ctx\.now\)/);
  // The hours and the place come from the section's own fields, the words from the catalogue.
  assert.match(src, /w\.openDayHours/);
  for (const k of ["openDay", "openDayHours", "openDayFrom", "openDayUntil"])
    assert.ok(W.kinds[k], `kinds.${k}`);
});

test("the open day band can be closed for the visit and never covers more than a small strip", () => {
  const src = read("src", "components", "site", "sections", "openday.tsx");
  // A real button (SiteButton, the sites' button primitive) with the site's own word for "Close",
  // 44 px, drawn by the server (visible without script).
  assert.match(
    src,
    /<SiteButton aria-label=\{ctx\.frame\.close\} className="sx-odx" data-st-od-x="" type="button">/,
  );
  assert.match(src, /<OpenDayEnhance id=\{s\.id\} \/>/);
  assert.ok(W.frame.close, "frame.close");
  const enhance = read("src", "components", "site", "sections", "openday-enhance.tsx");
  assert.match(enhance, /^"use client";/);
  // Kept for the visit in sessionStorage, every access in try / catch, never a cookie or localStorage.
  assert.match(enhance, /try \{\s*if \(window\.sessionStorage\.getItem\(OPENDAY_KEY\) === id\)/);
  assert.match(enhance, /try \{\s*window\.sessionStorage\.setItem\(OPENDAY_KEY, id\);/);
  assert.equal(/localStorage|document\.cookie/.test(enhance), false);
  const css = read("src", "styles", "v3", "blocks", "81-blocks.css");
  assert.match(
    css,
    /\.ax \.sx-odsec \{[^}]*max-block-size: min\(30vh, 14rem\);[^}]*overflow-y: auto;/,
  );
  assert.match(css, /\.ax \.sx-odx \{[^}]*inline-size: 44px;[^}]*block-size: 44px;/);
  // The band stays in the page's flow: never fixed or sticky over the content.
  assert.equal(/\.sx-odsec \{[^}]*position:\s*(?:fixed|sticky)/.test(css), false);
  assert.match(read("public", "v3", "generated", "blocks.css"), /max-block-size:min\(30vh,14rem\)/);
});

test("the form section names its form in the eyebrow and only offers the programmes the academy ticked", () => {
  const form = read("src", "components", "site", "sections", "form.tsx");
  assert.match(form, /w\.formTag\[kind\]/);
  assert.match(form, /doneText: t\(ctx, s\.doneText\)/);
  const eq = read("src", "components", "site", "widgets", "forms-enquiry.tsx");
  assert.match(eq, /ctx\.live\?\.forms\?\.find\(\(f\) => f\.sectionId === section\.id\)/);
  assert.match(eq, /named\?\.programmes/);
  for (const k of ["enquiry", "register", "trial"]) assert.ok(W.kinds.formTag[k], k);
});

test("the app band shows the QR card on computers only and the icon on phones only", () => {
  const css = read("src", "styles", "v3", "app", "80-app.css");
  assert.match(css, /\.ax \.sx-adicon \{\s*display: none;/);
  assert.match(css, /\.ax \.st-phone \.sx-adicon \{\s*display: block;/);
  assert.match(css, /\.ax \.st-phone \.ap-qr,/);
});

test("the academy's words about its offers are drawn under the offers title, never written by the site", () => {
  const src = read("src", "components", "site", "sections", "fees-offers.tsx");
  assert.match(src, /t\(ctx, s\.offersNote\)/);
  assert.match(src, /<p className="st-lead st-muted">\{note\}<\/p>/);
});

test("a priced trial shows its price on the trial page and in the sticky bar, a free one says nothing of money", () => {
  const start = read("src", "components", "site", "booking-forms", "trial-start.tsx");
  const frame = read("src", "components", "site", "frame.tsx");
  for (const src of [start, frame]) assert.match(src, /ctx\.terms\.trial\?\.kind === "priced"/);
  assert.ok(W.forms.trialPriceLine.includes("{price}"));
  assert.ok(W.frame.stickyPrice.includes("{price}"));
});
