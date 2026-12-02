/**
 * The Arabic home hero (ACA-2794, owner 29 Nov: "an Arabic page is Arabic throughout"), checked
 * without a browser or a screenshot:
 *
 * 1. The mockups on /ar carry no Latin text: the hero's working board in Arabic (hero-board-data
 *    `boardCopy("ar")`, its labels in hero-board-words) and every Arabic screen made from a capture
 *    (kit/live-shot-arabic.ts) leave no Latin letter but the allowed names (`LATIN_ALLOWED`:
 *    currency codes and plan tier names); the Arabic board is the English one's data (ids,
 *    figures, amounts, times), drawn right to left.
 * 2. The hero's highlighted clause ("ومن سيستلم؟") is one line at 1440, 1024, 768 and 390: the
 *    marker never wraps (rtl.css) and the phrase, measured with Changa ExtraBold's own advance
 *    widths (src/assets/og/changa-extra-bold.ttf, shaped by the OG Arabic shaper) at the hero's
 *    font size for that width (home.css, phone/home.css), fits the column with the slab's margins.
 * 3. The eyebrow is visible: the hero draws it, Arabic has its words, nothing clips, hides or
 *    shrinks it, and on /ar it paints above the headline with room for the Arabic marks.
 *
 * Run: `pnpm --filter @academorix/landing test` (run-node-tests.mjs: TypeScript sources).
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { heroBoardWords } from "../../src/functions/marketing/hero-board-words.function.ts";
import { rtlWords } from "../../src/functions/marketing/og/arabic-shape.function.ts";
import {
  ARABIC_WORDS,
  LATIN_ALLOWED,
  arabicSrc,
  inArabic,
} from "../../src/components/land/kit/live-shot-arabic.ts";
import {
  CURRENCY,
  VENUES,
  boardCopy,
} from "../../src/components/land/sections/home/hero-board-data.ts";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(WEB, p), "utf8");

/** The Latin words of a text, the allowed names and `{placeholders}` aside. */
function latinIn(text) {
  const allowed = new Set(LATIN_ALLOWED);
  return (text.replace(/\{[a-z]+\}/gi, "").match(/[A-Za-z]+/g) ?? []).filter(
    (w) => !allowed.has(w),
  );
}

/** Every text the Arabic board shows: its words, the academy, the time, the venues and the rows. */
function boardTexts(board) {
  const out = [...Object.values(board.screen), board.academy, board.time];
  for (const v of board.venues) {
    out.push(v.label, v.running);
    for (const r of v.sessions) out.push(r.name, r.place, r.coach, r.time);
    for (const r of v.money) out.push(r.family, r.item, r.sub);
    for (const r of v.collecting) out.push(r.child, r.collector, r.relation, r.note, r.time);
  }
  return out;
}

/** A capture's text nodes, entities decoded. */
const textNodes = (html) =>
  [...html.matchAll(/>([^<>]+)</g)]
    .map((m) =>
      m[1]
        .replaceAll("&nbsp;", " ")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&")
        .trim(),
    )
    .filter(Boolean);

const capture = async (key) =>
  (
    await import(
      pathToFileURL(join(WEB, "src/constants/marketing/live-shots/generated", `${key}.constant.ts`))
        .href
    )
  ).default;

describe("/ar mockups carry no Latin text but the allowed names", () => {
  const ar = boardCopy("ar");

  test("the hero board's Arabic words, names, places and dates are Arabic", () => {
    const left = boardTexts(ar).flatMap((t) => latinIn(t).map((w) => `${w} in "${t}"`));
    assert.deepEqual(left, []);
    assert.ok(LATIN_ALLOWED.includes(CURRENCY), "the board's currency code may stay Latin");
  });

  test("the board's labels and detail words on /ar are Arabic", () => {
    const left = Object.values(heroBoardWords("ar")).flatMap((t) => latinIn(t));
    assert.deepEqual(left, []);
  });

  test("the Arabic board is the English board's data, drawn right to left", () => {
    assert.equal(ar.dir, "rtl");
    assert.equal(ar.lang, "ar");
    assert.match(ar.keys, /^ar\b/);
    const en = boardCopy("en");
    assert.equal(en.dir, "ltr");
    assert.equal(boardCopy("ru").dir, "ltr", "the other languages keep the English board");
    const facts = (venues) =>
      venues.map((v) => ({
        id: v.id,
        n: [v.inCount, v.expected, v.overdueMinor, v.invoices, v.pickups],
        s: v.sessions.map((r) => [r.id, r.tone, r.time, r.present, r.expected, Boolean(r.next)]),
        m: v.money.map((r) => [r.id, r.amountMinor, Boolean(r.paid)]),
        c: v.collecting.map((r) => [r.id, r.head, r.time, Boolean(r.waiting)]),
      }));
    assert.deepEqual(facts(ar.venues), facts(VENUES));
    assert.deepEqual(facts(en.venues), facts(VENUES));
    // every row of every venue has its Arabic words (none fell back to the English row)
    const enTexts = new Set(
      boardTexts(en).filter((t) => /[A-Za-z]/.test(t.replace(/\{[a-z]+\}/gi, ""))),
    );
    assert.deepEqual(
      boardTexts(ar).filter((t) => enTexts.has(t)),
      [],
    );
  });

  test("the Arabic screens made from captures leave no Latin letter and no stale word", async () => {
    const keys = Object.keys(ARABIC_WORDS);
    assert.ok(keys.length > 0);
    for (const key of keys) {
      const shot = await capture(key);
      const texts = textNodes(shot.html);
      for (const [en] of ARABIC_WORDS[key])
        assert.ok(texts.includes(en), `${key}: "${en}" is no longer in its capture`);
      const out = inArabic(key, shot);
      assert.equal(out.dir, "rtl", key);
      assert.equal(out.lang, "ar", key);
      const left = textNodes(out.html).flatMap((t) => latinIn(t).map((w) => `${w} in "${t}"`));
      assert.deepEqual(left, [], key);
      assert.equal(arabicSrc(`/shots/${key}.webp`), `/shots/${key}-ar.webp`);
    }
    assert.equal(arabicSrc("/shots/home/hero-today.webp"), undefined);
  });

  test("the hero draws its board and its three callouts in the page's language", () => {
    const hero = read("src/components/land/sections/home/hero.tsx");
    assert.match(hero, /<HeroBoardShot locale=\{site\.locale\}/);
    assert.match(hero, /<ShotScreen shot=\{shotForLocale\(l\.shot, site\.locale\)\}/);
    const docs = read("src/constants/marketing/content/docs/land/home.constant.ts");
    for (const key of ["hero-lift-register", "hero-lift-paid", "hero-lift-pickup"]) {
      assert.match(docs, new RegExp(`shot\\(\\s*"${key}"`), key);
      assert.ok(Object.hasOwn(ARABIC_WORDS, `home/${key}`), key);
    }
    const client = read("src/components/land/sections/home/hero-board-client.tsx");
    assert.match(client, /dir=\{board\.dir\}/);
    assert.match(client, /<I18nProvider locale=\{board\.keys\}>/);
    assert.match(client, /className="ic dir"/);
    const rtl = read("src/styles/land/rtl.css");
    assert.match(rtl, /\.hhb\[dir="rtl"\] \.axl \.ic\.dir \{\s*transform: scaleX\(-1\);/);
    assert.match(rtl, /\.axl\[lang="ar"\] \{\s*--font-sans: var\(--font-arabic\);/);
  });
});

/* ------------------------------------------------------------------- font metrics, no browser */

/** Changa ExtraBold's advance width of each code point, in em (cmap format 12 or 4, hmtx). */
function fontMetrics(buf) {
  const tables = {};
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const o = 12 + 16 * i;
    tables[buf.toString("latin1", o, o + 4)] = buf.readUInt32BE(o + 8);
  }
  const upem = buf.readUInt16BE(tables.head + 18);
  const metrics = buf.readUInt16BE(tables.hhea + 34);
  const advance = (g) => buf.readUInt16BE(tables.hmtx + 4 * Math.min(g, metrics - 1));
  const c = tables.cmap;
  let f12;
  let f4;
  for (let i = 0; i < buf.readUInt16BE(c + 2); i++) {
    const at = c + buf.readUInt32BE(c + 8 + 8 * i);
    const format = buf.readUInt16BE(at);
    if (format === 12) f12 ??= at;
    if (format === 4) f4 ??= at;
  }
  const glyph = (cp) => {
    if (f12 !== undefined) {
      for (let i = 0; i < buf.readUInt32BE(f12 + 12); i++) {
        const g = f12 + 16 + 12 * i;
        const start = buf.readUInt32BE(g);
        if (cp >= start && cp <= buf.readUInt32BE(g + 4))
          return buf.readUInt32BE(g + 8) + cp - start;
      }
      return 0;
    }
    const seg2 = buf.readUInt16BE(f4 + 6);
    for (let i = 0; i < seg2 / 2; i++) {
      const end = buf.readUInt16BE(f4 + 14 + 2 * i);
      const start = buf.readUInt16BE(f4 + 16 + seg2 + 2 * i);
      if (cp < start || cp > end) continue;
      const delta = buf.readInt16BE(f4 + 16 + 2 * seg2 + 2 * i);
      const rangeAt = f4 + 16 + 3 * seg2 + 2 * i;
      const range = buf.readUInt16BE(rangeAt);
      if (range === 0) return (cp + delta) & 0xffff;
      const g = buf.readUInt16BE(rangeAt + range + 2 * (cp - start));
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
  return (cp) => {
    const g = glyph(cp);
    assert.notEqual(g, 0, `Changa ExtraBold has no glyph for U+${cp.toString(16)}`);
    return advance(g) / upem;
  };
}

/** The phrase's width in em, shaped as the page draws it (contextual forms, the spaces between). */
function phraseEm(phrase, em) {
  const words = rtlWords(phrase);
  let w = em(0x20) * (words.length - 1);
  for (const pieces of words)
    for (const p of pieces) for (const ch of p) w += em(ch.codePointAt(0));
  return w;
}

const gutter = (vw) => Math.min(Math.max(20, 0.05 * vw), 80); // land.css --ld-gutter
/** The hero's column: the wrap (1320 px) inside the gutters, less a desktop scrollbar. */
const column = (vw) => Math.min(1320, vw - 2 * gutter(vw) - (vw >= 768 ? 16 : 0));

describe("the hero's highlighted clause stays on one line", () => {
  const home = read("src/styles/land/home.css");
  const phone = read("src/styles/land/phone/home.css");
  const rtl = read("src/styles/land/rtl.css");
  const desktop = /\.hh-t \{\s*font-size: clamp\((\d+)px, ([\d.]+)vw, (\d+)px\);/.exec(home);
  const narrow =
    /\.hh-t \{\s*font-size: min\((\d+)px, calc\(\(100vw - 2 \* var\(--ld-gutter\)\) \/ ([\d.]+)\)\);/.exec(
      phone,
    );
  const size = (vw) =>
    vw <= 767
      ? Math.min(Number(narrow[1]), (vw - 2 * gutter(vw)) / Number(narrow[2]))
      : Math.min(Math.max(Number(desktop[1]), (Number(desktop[2]) / 100) * vw), Number(desktop[3]));

  const ar = read("src/constants/marketing/content/ar/land/home.constant.ts");
  const mark =
    /"Who's in, who's paid, who's collecting\?": "([^"]+)",\s*"Everything an academy runs"/.exec(
      ar,
    )?.[1];
  const title = /^\s*"Who's in, who's paid, who's collecting\?": "([^"]+)",$/m.exec(ar)?.[1];

  test("the hero's sizes and the Arabic title are where this test reads them", () => {
    assert.ok(desktop, "home.css .hh-t font-size: clamp(…px, …vw, …px)");
    assert.ok(narrow, "phone/home.css .hh-t font-size: min(…px, calc((100vw - 2 * gutter) / …))");
    assert.equal(mark, "ومن سيستلم؟");
    // the mark is the whole last clause, so one line of the marker is one line of the clause
    assert.equal(title?.split(/(?<=[,،])\s+/).at(-1), mark);
  });

  test("the marker never wraps on a right-to-left page, nor does the sweep's copy", () => {
    const rule =
      /\[dir="rtl"\] \.hh-t \.ld-hl,\s*:root\[data-motion-ready\]\[dir="rtl"\]\s*\.hh-t\s*:is\(\[data-motion~="mark"\] \.ld-hl, \.ld-hl\[data-motion~="mark"\]\)\[data-t\]::after \{([^}]*)\}/.exec(
        rtl,
      );
    assert.ok(rule, "rtl.css: the hero marker's one-line rule");
    assert.match(rule[1], /white-space: nowrap;/);
    assert.match(rule[1], /text-wrap: nowrap;/);
    assert.match(rule[1], /overflow-wrap: normal;/);
    assert.match(rule[1], /max-inline-size: none;/);
    // it comes after the general marker rule it overrides
    assert.ok(rtl.indexOf(rule[0]) > rtl.indexOf('[dir="rtl"] .ld-hl {'));
  });

  const em = fontMetrics(readFileSync(join(WEB, "src/assets/og/changa-extra-bold.ttf")));
  for (const vw of [1440, 1024, 768, 390])
    test(`"ومن سيستلم؟" fits the column on one line at ${vw}px`, () => {
      const fs = size(vw);
      // the slab's padding (0.06em each side) and margins (0.16em each side), rtl.css
      const need = (phraseEm(mark, em) + 2 * 0.06 + 2 * 0.16) * fs;
      assert.ok(
        need <= column(vw),
        `${vw}px: the phrase needs ${need.toFixed(1)}px at ${fs.toFixed(1)}px, the column is ${column(vw)}px`,
      );
    });
});

/* ------------------------------------------------------------------------------- the eyebrow */

/** Every rule of the landing's own stylesheets (the generated screens' sheets aside). */
function rules() {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(WEB, dir))) {
      const p = `${dir}/${name}`;
      if (statSync(join(WEB, p)).isDirectory()) walk(p);
      else if (name.endsWith(".css") && !/live-shots/.test(name)) files.push(p);
    }
  };
  walk("src/styles");
  return files.flatMap((f) =>
    [
      ...read(f)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].map((m) => ({
      file: f,
      sel: m[1].trim(),
      body: m[2],
    })),
  );
}

describe("the hero's eyebrow is visible", () => {
  test("the hero draws it and Arabic has its words", () => {
    const hero = read("src/components/land/sections/home/hero.tsx");
    assert.match(hero, /<Eyebrow className="hh-eb">\{section\.eyebrow\}<\/Eyebrow>/);
    assert.match(
      read("src/constants/marketing/content/ar/land/home.constant.ts"),
      /"Software for sports academies": "برنامج للأكاديميات الرياضية"/,
    );
  });

  test("nothing clips, hides or shrinks it", () => {
    const bad =
      /(?:^|;)\s*(?:overflow(?:-[xy])?\s*:\s*(?:hidden|clip|scroll|auto)|clip-path|(?:max-)?height\s*:|visibility\s*:\s*hidden|opacity\s*:\s*0\b|margin-(?:top|block-start|block)\s*:\s*-)/;
    // a selector whose subject (its last compound) is the eyebrow itself, not its mark or a child
    const eyebrow = (sel) =>
      sel
        .split(",")
        .map((s) => s.trim())
        .some(
          (s) =>
            /(?:\.hh-eb|\.ld-eyebrow)(?![\w-])[^\s>+~]*$/.test(s) && !/::?(?:before|after)/.test(s),
        );
    const hits = rules()
      .filter((r) => eyebrow(r.sel))
      .filter((r) => bad.test(r.body))
      .map((r) => `${r.file}: ${r.sel}`);
    assert.deepEqual(hits, []);
  });

  test("on /ar it paints above the headline with room for the Arabic marks", () => {
    const rtl = read("src/styles/land/rtl.css");
    const rule = /\[lang="ar"\] \.hh-eb \{([^}]*)\}/.exec(rtl);
    assert.ok(rule, "rtl.css: the Arabic eyebrow rule");
    assert.match(rule[1], /position: relative;/);
    assert.match(rule[1], /z-index: 1;/);
    assert.match(rule[1], /padding-block: 0\.2em;/);
    // the hero keeps its own air above the eyebrow (the header is in the flow above it)
    for (const css of [read("src/styles/land/home.css"), read("src/styles/land/phone/home.css")]) {
      const pad =
        /\.hh-hero \{\s*padding-block(?:-start)?: calc\(var\(--lk-pbar-h, 0px\) \+ (\d+)px\)/.exec(
          css,
        );
      assert.ok(pad && Number(pad[1]) >= 24, "the hero's top padding");
    }
  });
});
