/** JSON-LD builders emit well-formed schema.org nodes. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { breadcrumbLd, mobileAppLd, websiteLd } from "../lib/marketing/ld.ts";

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
