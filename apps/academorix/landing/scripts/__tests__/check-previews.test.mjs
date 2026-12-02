import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTags, metaTags } from "../check-previews.mjs";

const good = `<meta property="og:title" content="A"><meta content="B" property="og:description">
<meta property='og:image' content='https://x.test/i.png'><meta property="og:url" content="https://x.test/">
<meta name="twitter:card" content="summary_large_image">`;

test("parses meta in either attribute order and quote style", () => {
  assert.equal(metaTags(good)["og:description"], "B");
  assert.equal(metaTags(good)["og:image"], "https://x.test/i.png");
});

test("complete tags pass", () => assert.deepEqual(checkTags(metaTags(good)), []));

test("missing and relative values fail", () => {
  const p = checkTags(
    metaTags('<meta property="og:title" content="A"><meta property="og:image" content="/i.png">'),
  );
  assert.ok(p.includes("missing og:description"));
  assert.ok(p.includes("og:image is not an absolute https URL"));
});
