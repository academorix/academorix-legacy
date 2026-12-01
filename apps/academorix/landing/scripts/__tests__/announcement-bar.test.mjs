/**
 * The announcement bar never shows on the page its own link points at (owner, 2026-11-16: the
 * founding bar is hidden on /founding, /ar/founding and /ru/founding), and still shows elsewhere.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { linkPath, linksToPage, pageOf } =
  await import("../../src/components/land/shell/announcement-path.ts");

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

const { barWordsIn } = await import("../../src/components/land/shell/announcement-price.ts");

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

const { promotionWordsByCurrency } =
  await import("../../src/components/land/shell/announcement-price.ts");

const GULF = ["USD", "SAR", "AED", "QAR", "KWD", "BHD", "OMR"];

test("an endpoint promotion's sentence per currency covers the Gulf currencies too (ACA-2488)", () => {
  const words = promotionWordsByCurrency(
    {
      AED: "Pro free for a year, then AED 449.00 a month.",
      SAR: "Pro free for a year, then SAR 449.00 a month.",
      USD: "Pro free for a year, then $126.00 a month.",
      QAR: "Pro free for a year, then QAR 449.00 a month.",
      KWD: "Pro free for a year, then KWD 38.000 a month.",
      BHD: "Pro free for a year, then BHD 46.000 a month.",
      OMR: "Pro free for a year, then OMR 47.000 a month.",
    },
    GULF,
  );
  assert.deepEqual(Object.keys(words).sort(), [...GULF].sort());
  const bar = {
    text: "Pro free for a year, then AED 449.00 a month.",
    places: null,
    inCurrency: words,
  };
  // the dinars and the rial keep their three decimals, written by the endpoint, never converted here
  assert.equal(barWordsIn(bar, "KWD").text, "Pro free for a year, then KWD 38.000 a month.");
  assert.equal(barWordsIn(bar, "BHD").text, "Pro free for a year, then BHD 46.000 a month.");
  assert.equal(barWordsIn(bar, "OMR").text, "Pro free for a year, then OMR 47.000 a month.");
  assert.equal(barWordsIn(bar, "QAR").text, "Pro free for a year, then QAR 449.00 a month.");
  for (const c of GULF) assert.equal(barWordsIn(bar, c).places, null, c);
});

test("a currency the endpoint wrote no sentence in is left out, never guessed", () => {
  const words = promotionWordsByCurrency(
    { AED: "AED 449.00 a month.", USD: "$126.00 a month.", KWD: "" },
    GULF,
  );
  assert.deepEqual(Object.keys(words).sort(), ["AED", "USD"]);
  const bar = { text: "AED 449.00 a month.", places: null, inCurrency: words };
  // no KWD sentence: the cards' rule reads the USD one, as for any currency without an amount
  assert.equal(barWordsIn(bar, "KWD").text, "$126.00 a month.");
  // a currency outside the list the bar asks for is never carried
  assert.deepEqual(promotionWordsByCurrency({ EUR: "EUR 1.00" }, GULF), {});
});

test("an older endpoint answering in AED only still gives the exact AED words", () => {
  const words = promotionWordsByCurrency({ AED: "AED 449.00 a month." }, GULF);
  assert.deepEqual(words, { AED: { text: "AED 449.00 a month.", places: null } });
  const bar = { text: "AED 449.00 a month.", places: null, inCurrency: words };
  assert.equal(barWordsIn(bar, "SAR").text, "AED 449.00 a month.");
});

test("the bar reads the endpoint once and asks for every currency the cards show", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(
    new URL("../../src/components/land/sections/founding/announcement.ts", import.meta.url),
    "utf8",
  );
  // one read in AED, no read per currency (seven reads per page would crowd the endpoint's limit)
  assert.ok(source.includes("promotionsFor(path, locale)"));
  assert.ok(!/promotionsFor\([^)]*,[^)]*,/.test(source), "no currency argument: one read");
  assert.ok(source.includes("PRICE_CURRENCIES"));
});
