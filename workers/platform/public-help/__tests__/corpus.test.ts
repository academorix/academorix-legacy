/**
 * The corpus builder's rules (ADR 0083 section 6, A1): public pages only, legal and privacy as a
 * link only, no personal data; and the object keys the Worker turns back into source links.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildCorpus, type CorpusPage } from "../src/corpus.ts";
import { corpusKey, isLinkOnly, urlOfKey } from "../src/sources.ts";

const page = (url: string, lines: string[] = ["Plans start with a free trial."]): CorpusPage => ({
  source: url.includes("help.") ? "help" : "landing",
  locale: "en",
  url,
  title: "A page",
  lines,
});

test("only the landing and the Help Centre enter the corpus", () => {
  const { objects, refused } = buildCorpus([
    page("https://academorix.com/pricing"),
    page("https://help.academorix.com/en/getting-started/owners"),
    page("https://console.academorix.com/people"),
    page("https://my-academy.academorix.com/"),
    page("http://academorix.com/pricing"),
    page("https://academorix.com/pricing?ref=x"),
  ]);
  assert.deepEqual(
    objects.map((o) => o.key),
    ["en/academorix.com/pricing.md", "en/help.academorix.com/en/getting-started/owners.md"],
  );
  assert.equal(refused.length, 4);
  assert.ok(refused.every((r) => r.reason === "outside_allow_list"));
});

test("legal and privacy pages enter as a title and a link only", () => {
  const { objects } = buildCorpus([
    page("https://academorix.com/legal/privacy", ["The full privacy policy text."]),
    page("https://help.academorix.com/en/privacy-and-data/your-data", ["How we keep your data."]),
  ]);
  assert.equal(objects.length, 2);
  for (const o of objects) {
    assert.equal(o.linkOnly, true);
    assert.ok(!o.body.includes("full privacy policy text"));
    assert.ok(!o.body.includes("How we keep your data"));
    assert.ok(o.body.includes(`Read it at ${o.url}`));
  }
  assert.equal(isLinkOnly("https://academorix.com/pricing"), false);
  assert.equal(isLinkOnly("https://academorix.com/trust"), true);
});

test("a page with an email, a phone number or a prefixed id is refused", () => {
  const { objects, refused } = buildCorpus([
    page("https://academorix.com/a", ["Write to coach@example.com"]),
    page("https://academorix.com/b", ["Call +971 50 123 4567"]),
    page("https://academorix.com/c", ["See athlete ath_9xYz1234"]),
    page("https://academorix.com/d", ["Founded 2026-11-27, plans from AED 1,499."]),
  ]);
  assert.deepEqual(
    refused.map((r) => [r.url, r.kinds]),
    [
      ["https://academorix.com/a", ["email"]],
      ["https://academorix.com/b", ["phone"]],
      ["https://academorix.com/c", ["id"]],
    ],
  );
  assert.deepEqual(
    objects.map((o) => o.url),
    ["https://academorix.com/d"],
  );
  assert.ok(!JSON.stringify(refused).includes("coach@example.com"), "refusals never echo values");
});

test("an empty page and a duplicate key are refused", () => {
  const { objects, refused } = buildCorpus([
    page("https://academorix.com/a", []),
    page("https://academorix.com/b"),
    page("https://academorix.com/b/"),
  ]);
  assert.equal(objects.length, 1);
  assert.deepEqual(
    refused.map((r) => r.reason),
    ["empty", "duplicate_key"],
  );
});

test("keys round-trip to their public URL; foreign keys do not", () => {
  for (const url of [
    "https://academorix.com/",
    "https://academorix.com/pricing",
    "https://help.academorix.com/ar/getting-started/owners",
  ]) {
    const key = corpusKey("ar", url)!;
    assert.equal(urlOfKey(key), url);
  }
  assert.equal(corpusKey("en", "https://academorix.com/"), "en/academorix.com/index.md");
  for (const key of [
    "en/console.academorix.com/people.md",
    "xx/academorix.com/pricing.md",
    "en/academorix.com/../secret.md",
    "en/academorix.com/pricing.txt",
  ])
    assert.equal(urlOfKey(key), null, key);
});
