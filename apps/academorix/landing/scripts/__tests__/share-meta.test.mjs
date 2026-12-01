import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { defineShareMeta } = await import("../../src/functions/marketing/share-meta.function.ts");

test("public page: canonical, hreflang, twitter card, ar locale", () => {
  const m = defineShareMeta({
    path: "/pricing",
    locale: "ar",
    title: "T",
    description: "D",
    alternates: true,
    image: { url: "https://x/i.png" },
  });
  assert.match(m.alternates.canonical, /\/ar\/pricing$/);
  assert.ok(m.alternates.languages["x-default"]);
  assert.equal(m.openGraph.locale, "ar_AE");
  assert.deepEqual(m.twitter.images, ["https://x/i.png"]);
  assert.equal(m.robots, undefined);
});

test("personal share: noindex, no hreflang", () => {
  const m = defineShareMeta({
    path: "/s/abc",
    locale: "en",
    title: "T",
    description: "D",
    noIndex: true,
  });
  assert.equal(m.robots.index, false);
  assert.equal(m.alternates.languages, undefined);
});
