#!/usr/bin/env node
/*
 * ACA-2727: the card bundles' content-security policy and the build's Stackra tree-shaking mark.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { cardCsp, cardHtml, cspMatches, markStackraPure } from "../mcp-apps.mjs";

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
