/** JSON-LD builders emit well-formed schema.org nodes. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { breadcrumbLd, faqLd, mobileAppLd, websiteLd } from "../lib/marketing/ld.ts";

test("breadcrumb positions are 1-based and ordered", () => {
  const ld = breadcrumbLd([
    { name: "Home", url: "https://a.test/" },
    { name: "Pricing", url: "https://a.test/pricing" },
  ]);
  assert.equal(ld["@type"], "BreadcrumbList");
  assert.deepEqual(
    ld.itemListElement.map((i) => i.position),
    [1, 2],
  );
  assert.equal(ld.itemListElement[1].item, "https://a.test/pricing");
});

test("website carries context, type and language", () => {
  const ld = websiteLd({ name: "A", url: "https://a.test", inLanguage: "ar" });
  assert.equal(ld["@context"], "https://schema.org");
  assert.equal(ld["@type"], "WebSite");
  assert.equal(ld.inLanguage, "ar");
});

test("mobile app drops non-https store links", () => {
  const app = (stores) => mobileAppLd({ name: "A", description: "d", stores });
  assert.equal(app([undefined, "http://x"]).installUrl, undefined);
  assert.equal(app(["https://s.test/a"]).installUrl, "https://s.test/a");
});

/**
 * Required properties per schema.org type (Google rich-result rules). A builder whose node
 * lacks one fails CI here instead of silently dropping out of search results.
 */
const REQUIRED = {
  WebSite: ["name", "url"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name", "item"],
  MobileApplication: ["name", "operatingSystem", "applicationCategory"],
  FAQPage: ["mainEntity"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
};

/** Every problem in a JSON-LD tree: unknown types, missing or empty required properties. */
function schemaErrors(node, path = "$") {
  if (Array.isArray(node)) return node.flatMap((n, i) => schemaErrors(n, `${path}[${i}]`));
  if (!node || typeof node !== "object") return [];
  const errors = [];
  const type = node["@type"];
  if (type !== undefined) {
    const required = REQUIRED[type];
    if (!required) errors.push(`${path}: unvalidated @type ${type}`);
    for (const key of required ?? []) {
      const v = node[key];
      if (v === undefined || v === "" || (Array.isArray(v) && !v.length))
        errors.push(`${path}: ${type} needs ${key}`);
    }
  }
  for (const [k, v] of Object.entries(node)) errors.push(...schemaErrors(v, `${path}.${k}`));
  return errors;
}

test("every builder emits schema.org nodes with their required properties", () => {
  const nodes = [
    websiteLd({ name: "A", url: "https://a.test", inLanguage: "en" }),
    breadcrumbLd([{ name: "Home", url: "https://a.test/" }]),
    mobileAppLd({ name: "A", description: "d", stores: [] }),
    faqLd([{ q: "Why?", a: "Because." }]),
  ];
  for (const n of nodes) assert.equal(n["@context"], "https://schema.org");
  assert.deepEqual(schemaErrors(nodes), []);
});

test("the validator catches a missing required property", () => {
  assert.deepEqual(schemaErrors(faqLd([{ q: "Why?", a: "" }])), [
    "$.mainEntity[0].acceptedAnswer: Answer needs text",
  ]);
  assert.deepEqual(schemaErrors(breadcrumbLd([])), ["$: BreadcrumbList needs itemListElement"]);
});
