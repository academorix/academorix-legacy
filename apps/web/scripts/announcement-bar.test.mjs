/**
 * The announcement bar never shows on the page its own link points at (owner, 2026-11-16: the
 * founding bar is hidden on /founding, /ar/founding and /ru/founding), and still shows elsewhere.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { linkPath, linksToPage, pageOf } =
  await import("../components/land/shell/announcement-path.ts");

test("the page path drops the language prefix and the trailing slash", () => {
  assert.equal(pageOf("/founding"), "/founding");
  assert.equal(pageOf("/ar/founding"), "/founding");
  assert.equal(pageOf("/ru/founding/"), "/founding");
  assert.equal(pageOf("/ar"), "/");
  assert.equal(pageOf(null), "/");
});

test("a link path is read from a site address, never from an external one", () => {
  assert.equal(linkPath("/ar/founding?x=1#top"), "/founding");
  assert.equal(linkPath("https://example.com/founding"), null);
  assert.equal(linkPath("//example.com/founding"), null);
});

test("no bar on the page its link targets, in any language", () => {
  for (const [path, href] of [
    ["/founding", "/founding"],
    ["/founding", "/ar/founding"],
    ["/founding", "/ru/founding/"],
    ["/founding", "/founding#places"],
  ])
    assert.equal(linksToPage(path, href), true, `${path} vs ${href}`);
});

test("the bar stays on every other page", () => {
  for (const path of ["/", "/pricing", "/sports", "/founding/terms"])
    assert.equal(linksToPage(path, "/ar/founding"), false, path);
  assert.equal(linksToPage("/founding", "https://example.com/founding"), false);
});

const { barWordsIn } = await import("../components/land/shell/announcement-price.ts");

test("the bar's price follows the visitor's currency, with the cards' USD fallback (ACA-2364)", () => {
  const bar = {
    text: "Pro free for a year, then AED 449.00 a month.",
    places: "12 places left",
    inCurrency: {
      AED: { text: "Pro free for a year, then AED 449.00 a month.", places: "12 places left" },
      SAR: { text: "Pro free for a year, then SAR 459.00 a month.", places: "12 places left" },
      USD: { text: "Pro free for a year, then USD 125.00 a month.", places: "12 places left" },
    },
  };
  assert.equal(barWordsIn(bar, "SAR").text, "Pro free for a year, then SAR 459.00 a month.");
  assert.equal(barWordsIn(bar, "AED").text, "Pro free for a year, then AED 449.00 a month.");
  // a currency the table has no amount for reads as USD, never a conversion (home/plan-price.tsx)
  assert.equal(barWordsIn(bar, "QAR").text, "Pro free for a year, then USD 125.00 a month.");
  assert.equal(barWordsIn(bar, "QAR").places, "12 places left");
});

test("a bar without prices per currency keeps the words the server drew", () => {
  const bar = { text: "Book a demo this week.", places: null };
  assert.deepEqual(barWordsIn(bar, "SAR"), { text: "Book a demo this week.", places: null });
  assert.deepEqual(barWordsIn({ ...bar, inCurrency: {} }, "USD"), bar);
});
