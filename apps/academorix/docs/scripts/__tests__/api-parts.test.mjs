// `pnpm --filter @academorix/docs test`: the developer parts of Help Centre style v2 (ACA-2680),
// rendered to HTML.
//   - method tags: neutral for every method, the word carries it; DELETE alone takes the danger tint
//   - the endpoint bar: the method, the path in mono, "Needs" and the key read from the iam catalogue
//   - the Night panel's response label: "Response" and the status chip, an icon and the words
//   - the stylesheet: no colour per method and no lime on a method tag
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");
const { METHODS, MethodTag, Endpoint, ApiResponse, ApiSample } =
  await import("../../src/components/brand-illustration/api-parts.tsx");

const html = (el) => renderToStaticMarkup(el);

test("method tags are neutral; only DELETE takes the danger tint", () => {
  for (const method of METHODS) {
    const markup = html(h(MethodTag, { method }));
    assert.match(markup, new RegExp(`>${method}</span>$`), `${method} is written as a word`);
    assert.equal(/data-destroys/.test(markup), method === "DELETE", method);
    assert.match(markup, /dir="ltr"/);
  }
});

test("the endpoint bar: method, path in mono, Needs and the key from the iam catalogue", () => {
  const facts = JSON.parse(
    readFileSync(join(app, "src", "functions", "product-facts.generated.json"), "utf8"),
  );
  const key = Object.keys(facts.permissions)[0];
  const markup = html(
    h(Endpoint, { lang: "en", method: "GET", path: "/v1/sessions/{id}", needs: key }),
  );
  assert.match(markup, /class="help-method"[^>]*>GET</);
  assert.match(markup, /<code class="help-endpoint-path" dir="ltr">\/v1\/sessions\/\{id\}<\/code>/);
  assert.match(markup, new RegExp(`Needs<code class="help-key">${key.replace(".", "\\.")}</code>`));
  // An unknown key never shows.
  const unknown = html(
    h(Endpoint, { lang: "ar", method: "DELETE", path: "/v1/x", needs: "no.such" }),
  );
  assert.doesNotMatch(unknown, /help-endpoint-needs/);
  assert.match(unknown, /data-destroys/);
});

test("the response label: Response and the status chip with an icon and the words", () => {
  const ok = html(h(ApiSample, null, h(ApiResponse, { lang: "en", status: "200 OK" }, "{}")));
  assert.match(ok, /<aside class="help-api-sample not-prose">/);
  assert.match(ok, /<span>Response<\/span>/);
  assert.match(ok, /class="help-api-status" data-ok="true" dir="ltr"><svg[^>]*>.*<\/svg>200 OK/);
  const bad = html(h(ApiResponse, { lang: "ar", status: "404 Not Found" }, "{}"));
  assert.doesNotMatch(bad, /data-ok/);
  assert.match(bad, /الاستجابة/);
});

test("the stylesheet gives no colour per method and no lime to a method tag", () => {
  const css = readFileSync(join(app, "src", "styles", "globals.css"), "utf8");
  const rules = [...css.matchAll(/([^{}]*\.help-method[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length >= 2);
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(selector, /GET|POST|PUT|PATCH/, "no rule per method");
    assert.doesNotMatch(body, /--volt|--accent\b|--mark/, "no lime on a method tag");
  }
});
