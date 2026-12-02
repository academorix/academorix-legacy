import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  countAt,
  easeOutCubic,
  formatCount,
  isKpiLike,
  parseCountable,
} from "../../src/components/land/kit/enter-format.ts";

describe("parseCountable", () => {
  it("reads a number that is the whole text, in its own format", () => {
    const money = parseCountable("AED 3,375.00");
    assert.equal(money?.target, 3375);
    assert.equal(money?.decimals, 2);
    assert.equal(money?.prefix, "AED ");
    assert.equal(parseCountable("93%")?.suffix, "%");
    assert.equal(parseCountable("+3")?.prefix, "+");
    assert.equal(parseCountable("1,180")?.group, true);
    assert.equal(parseCountable("12k")?.suffix, "k");
    assert.equal(parseCountable(" 41 ")?.lead, " ");
  });

  it("refuses everything that is not a quantity", () => {
    for (const text of [
      "",
      "0",
      "9:41",
      "16:00",
      "1:16.40",
      "13 Nov · 16:12",
      "21 Nov 2026, 08:00",
      "10-11",
      "10/12",
      "14/03/2016",
      "2026",
      "050 ••• •• 17",
      "007",
      "V-004",
      "INV-2026-1208",
      "Region 01",
      "13 of 14",
      "200 m",
      "U12 Girls",
      "1.2.3",
      "AED",
      "12345678901",
      "AED 1,234,567,890.00",
    ]) {
      assert.equal(parseCountable(text), null, `"${text}" is not countable`);
    }
  });
});

describe("countAt", () => {
  it("never changes the final text", () => {
    for (const text of [
      "41",
      "AED 3,375.00",
      "AED 214,600.00",
      "93%",
      "34.82",
      "+3",
      "1,180",
      "4.1%",
      " 7 ",
      "12k",
      "−2",
    ]) {
      const c = parseCountable(text);
      assert.ok(c, text);
      assert.equal(countAt(c, 1), text);
      assert.equal(countAt(c, 1.4), text);
      assert.equal(formatCount(c, c.target), text);
    }
  });

  it("keeps the prefix, suffix, decimals and grouping on the way", () => {
    const money = parseCountable("AED 3,375.00");
    assert.equal(countAt(money, 0), "AED 0.00");
    assert.equal(countAt(money, 0.5), "AED 1,687.50");
    const pct = parseCountable("93%");
    assert.equal(countAt(pct, 0), "0%");
    assert.equal(countAt(pct, 0.5), "47%");
    const big = parseCountable("1,180");
    assert.equal(countAt(big, 0.5), "590");
    assert.equal(countAt(big, 0.9), "1,062");
    assert.equal(countAt(parseCountable("34.82"), 0.5), "17.41");
  });

  it("rises monotonically and eases out", () => {
    const c = parseCountable("2,400");
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const n = Number(countAt(c, easeOutCubic(i / 20)).replace(/\D/g, ""));
      assert.ok(n >= last, `step ${i}`);
      last = n;
    }
    assert.ok(easeOutCubic(0.25) > 0.25, "fast first");
    assert.equal(easeOutCubic(1), 1);
  });
});

describe("isKpiLike", () => {
  const frame = (text, fontPx, extra = {}) => isKpiLike({ text, fontPx, inFrame: true, ...extra });

  it("counts big figures in a frame", () => {
    assert.equal(frame("41", 40), true);
    assert.equal(frame("AED 3,375.00", 36), true);
    assert.equal(frame("93%", 28, { className: "" }), true);
    assert.equal(frame("4.18", 22), true);
  });

  it("counts a small figure only with a KPI-like class", () => {
    assert.equal(frame("186", 14, { className: "bh-stat" }), true);
    assert.equal(frame("186", 14, { className: "row" }), false);
    assert.equal(frame("186", 11, { className: "bh-stat" }), false);
  });

  it("leaves cells, small print and non-numbers alone", () => {
    assert.equal(frame("AED 450.00", 22, { tag: "td" }), false);
    assert.equal(frame("AED 450.00", 13, { tag: "span", className: "num" }), false);
    assert.equal(frame("9:41", 30), false);
    assert.equal(frame("16:00", 30), false);
    assert.equal(frame("Region 01", 30), false);
    assert.equal(frame("2026", 40), false);
  });

  it("on the page: big plain numbers count, a price never does", () => {
    const page = (text, fontPx) => isKpiLike({ text, fontPx, inFrame: false });
    assert.equal(page("120", 48), true);
    assert.equal(page("98%", 40), true);
    assert.equal(page("AED 249.00", 48), false);
    assert.equal(page("$29", 48), false);
    assert.equal(page("120", 18), false);
  });
});

describe("the real frames", () => {
  const ROOT = resolve(
    fileURLToPath(import.meta.url),
    "../../../src/constants/marketing/live-shots/generated",
  );
  const walk = (dir) =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
    });

  it("every number any frame shows ends on its exact text, and only plain numbers parse", async () => {
    let parsed = 0;
    for (const file of walk(ROOT)) {
      const html = (await import(file)).default.html;
      // the text between tags: a leaf is what a number would sit in
      for (const m of html.matchAll(/>([^<>]+)</g)) {
        const text = m[1].replaceAll("&nbsp;", " ").replaceAll("&amp;", "&");
        const c = parseCountable(text);
        if (!c) continue;
        parsed++;
        assert.equal(countAt(c, 1), text, `${file}: "${text}"`);
        assert.equal(formatCount(c, c.target).trim(), text.trim(), `${file}: "${text}"`);
        // nothing with a colon, a slash, a dash between digits or a letter run parses
        assert.doesNotMatch(text.trim(), /\d[:/-]\d|[A-Za-z]{4,}/, `${file}: "${text}"`);
      }
    }
    assert.ok(parsed > 500, `expected many countable numbers across the frames, got ${parsed}`);
  });
});
