#!/usr/bin/env node
/*
 * ACA-2727: the card bundles' content-security policy and the build's Stackra tree-shaking mark.
 * ACA-2952: a bundle's base64 never spells what the company-name rule refuses.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

import { FORBIDDEN } from "../../../landing/scripts/company-name-rule.mjs";
import {
  cardCsp,
  cardHtml,
  cspMatches,
  markStackraPure,
  PACK_LEVELS,
  packed,
  unpacked,
} from "../mcp-apps.mjs";

const hash = (s) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

test("the policy allows exactly the inline script and style, and nothing from outside", () => {
  const csp = cardCsp("run()", "body{}");
  assert.equal(
    csp,
    `default-src 'none'; script-src ${hash("run()")}; style-src ${hash("body{}")}; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'`,
  );
  assert.doesNotMatch(csp, /unsafe-|https?:|\*/);
});

test("a bundle is one file whose policy matches its own script and style", () => {
  const html = cardHtml('console.log("</script>")', "a{color:red}");
  assert.ok(cspMatches(html));
  assert.equal(html.match(/<script>/g)?.length, 1);
  assert.equal(html.match(/<style>/g)?.length, 1);
  assert.match(html, /<\\\/script>/);
  assert.doesNotMatch(html, /\bsrc=|\bhref=/);
});

test("a changed script or style no longer matches the policy", () => {
  const html = cardHtml("run()", "body{}");
  assert.equal(cspMatches(html.replace("run()", "steal()")), false);
  assert.equal(cspMatches(html.replace("body{}", "body{x:1}")), false);
  assert.equal(cspMatches("<html></html>"), false);
});

test("marks only Stackra's top-level initialisers pure", () => {
  const code = [
    "const Card = Object.assign(Root, { Item });",
    "export const K = Object.freeze([1]);",
    "const Ctx = createContext(null);",
    "  const inner = Object.assign(a, b);",
    "Object.assign(target, source);",
    "const other = make();",
  ].join("\n");
  assert.equal(
    markStackraPure(code),
    [
      "const Card = /* @__PURE__ */ Object.assign(Root, { Item });",
      "export const K = /* @__PURE__ */ Object.freeze([1]);",
      "const Ctx = /* @__PURE__ */ createContext(null);",
      "  const inner = Object.assign(a, b);",
      "Object.assign(target, source);",
      "const other = make();",
    ].join("\n"),
  );
});

test("ACA-2952: a bundle's base64 never spells what the company-name rule refuses", () => {
  const js = Array.from({ length: 300 }, (_, i) => `f${(i * 7919) % 1000}();`).join("");
  const html = cardHtml(js, "body{}");
  const at = (level) => gzipSync(Buffer.from(html, "utf8"), { level }).toString("base64");
  const best = at(9);
  // Clean at level 9: kept as it is, and it holds the HTML.
  assert.doesNotMatch(best, FORBIDDEN);
  assert.equal(packed(html), best);
  assert.equal(unpacked(packed(html)), html);
  // A level whose text the rule refuses is skipped for the next one down; the HTML is unchanged.
  const piece = best.slice(40, 52);
  const refuses = new RegExp(piece.replace(/[+/]/g, "\\$&"));
  const next = PACK_LEVELS.map(at).find((gz) => !refuses.test(gz));
  assert.ok(next && next !== best, "some lower level packs it another way");
  const gz = packed(html, refuses);
  assert.equal(gz, next);
  assert.doesNotMatch(gz, refuses);
  assert.equal(unpacked(gz), html);
  // Never written when every level spells a refused form.
  assert.throws(() => packed(html, /./), /every gzip level/);
});
