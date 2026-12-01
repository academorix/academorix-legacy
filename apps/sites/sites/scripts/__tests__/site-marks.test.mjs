/**
 * The verification marks on an academy's own site (board VerifiedMarksPublic, owner 16 Nov): only
 * "Verified academy" and "Verified coach" ever appear, both come from the server, the date is written
 * by Intl in the visitor's language with Latin digits, the link out is an external link whose address
 * is config, the shield never mirrors, and nothing beyond the mark and its date can be shown.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  HOW_VERIFIED_PATH,
  howVerifiedLink,
  landingOrigin,
} from "../../src/functions/app-links.function.ts";
import { markDay } from "../../src/functions/intl.function.ts";
import { LOCALES } from "../../src/functions/locales.function.ts";
import { fill } from "../../src/functions/words.function.ts";
import { SEED_ENTRIES, W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const coaches = code(read("src", "components", "site", "sections", "coaches.tsx"));
const marks = code(read("src", "components", "site", "marks.tsx"));

const NON_LATIN_DIGITS = /[٠-٩۰-۹०-९০-৯൦-൯]/;

test("the day a mark was checked: Intl in the visitor's language, Latin digits in every one of the fifteen", () => {
  assert.equal(markDay("2026-11-10", "en"), "10 Nov 2026");
  for (const l of LOCALES) {
    const s = markDay("2026-11-10", l);
    assert.ok(s.length > 0, l);
    assert.equal(NON_LATIN_DIGITS.test(s), false, `${l}: ${s}`);
    assert.match(s, /2026/, l);
    assert.match(s, /10/, l);
  }
  // The academy's calendar day: no time zone moves it.
  assert.equal(markDay("2026-01-01", "en"), "1 Jan 2026");
  assert.equal(markDay("2026-12-31", "en"), "31 Dec 2026");
  for (const bad of [null, undefined, "", "10 Nov", "2026-13-40", "2026-11-10T09:00:00Z"])
    assert.equal(markDay(bad, "en"), "", String(bad));
});

test("how academies are verified: the landing host of the deployment, the path in one place", () => {
  assert.equal(HOW_VERIFIED_PATH, "/how-academies-are-verified");
  assert.equal(
    howVerifiedLink(landingOrigin("production")),
    "https://academorix.com/how-academies-are-verified",
  );
  assert.equal(
    howVerifiedLink(landingOrigin("staging")),
    "https://academorix.online/how-academies-are-verified",
  );
  // No component writes the address; the section reads the env the way the app link does.
  assert.equal(/academorix\.(com|online)|how-academies-are-verified/.test(coaches), false);
  assert.match(coaches, /howVerifiedLink\(landingOrigin\(process\.env\.ACADEMORIX_APP_ENV\)\)/);
  // It leaves the site: ExtLink (new tab, the external mark, "opens in a new tab"), no raw anchor.
  assert.match(coaches, /<ExtLink[\s\S]*?className="st-link"[\s\S]*?v2=\{ctx\.v2\}/);
  assert.equal(/target="_blank"/.test(coaches), false);
  // Academorix's own page: noopener only (never the academy-typed link's ugc and nofollow).
  assert.match(coaches, /rel="noopener noreferrer"/);
});

test("the section draws the server's marks and works none out", () => {
  // Marks come from the server's answers only: the shell's academy mark (`academyMark(ctx)`, the
  // resolve answer, else the live data's) and the live data's coach marks (`isVerifiedCoach`).
  assert.match(coaches, /academyMark\(ctx\)/);
  assert.match(coaches, /isVerifiedCoach\(ctx, item\.key\)/);
  assert.match(marks, /ctx\.live\?\.marks\?\.coaches\[key\]\?\.verified === true/);
  assert.match(
    read("src", "components", "site", "ctx.ts"),
    /ctx\.mark \?\? \(ctx\.live\?\.marks\?\.academy\.verified/,
  );
  // The academy chip and panel lead the Coaches page, never the home page.
  assert.match(coaches, /ctx\.page\.path !== "\/"/);
  assert.match(coaches, /<aside aria-label=\{c\.verifiedPanel\} className="st-card w10-panel"/);
  assert.match(coaches, /aria-label=\{c\.verifiedAcademyAria\}\s+className="st st-ok w10-ac"/);
  // The coach mark and chip only for a marked coach; the old approved-photo tick is gone here.
  assert.match(coaches, /\{verified \? <PhotoMark \/> : null\}/);
  assert.match(marks, /<span aria-hidden="true" className=\{small \? "w10-vm s" : "w10-vm"\}>/);
  assert.match(coaches, /c\.verifiedCoach/);
  assert.equal(/w4-ver/.test(coaches), false);
  // No computation of a mark from a photo, a date, a count or a role.
  assert.equal(
    /Date\.now|new Date|\.length\s*[>=]|approved|official/i.test(
      coaches.replace(/officialPhoto/g, ""),
    ),
    false,
  );
});

test("only Verified academy and Verified coach ever appear: no other mark, no document, number or result", () => {
  const FORBIDDEN =
    /identity checked|guardian verified|identityChecked|guardianVerified|licen[cs]e number|checkResult|background check|trade licen|bank account|tax number|emirates id|passport|reference number/i;
  const files = ["src"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.equal(FORBIDDEN.test(code(read(f))), false, f);
  // Neither the shape nor the words the site carries can name them.
  const shape = read(
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "domain",
    "src",
    "core",
    "site",
    "site-marks.ts",
  );
  assert.match(shape, /academy: \["verified", "checkedOn"\]/);
  assert.match(shape, /coach: \["verified"\]/);
  assert.match(shape, /marks: \["academy", "coaches"\]/);
  for (const e of SEED_ENTRIES)
    for (const l of ["en", "ar", "ru"])
      assert.equal(
        /identity checked|guardian verified/i.test(e[l] ?? ""),
        false,
        `${e.key} (${l})`,
      );
  // The stand-in's sample: Elite verified with a date and two coaches, nothing else about anyone.
  const sample = read("scripts", "dev-api.mjs");
  assert.match(sample, /academy: \{ verified: true, checkedOn: "2026-11-10" \}/);
  assert.match(sample, /coaches: \{ c1: \{ verified: true \}, c2: \{ verified: true \} \}/);
});

test("the words: every phrase in en, ar and ru, the same placeholders, limits kept, nothing English left", () => {
  const keys = [
    "checkedOn",
    "verifiedAcademy",
    "verifiedAcademyAria",
    "verifiedAcademyWhat",
    "verifiedCoach",
    "verifiedHow",
    "verifiedLast",
    "verifiedPanel",
  ];
  for (const k of keys) {
    const e = SEED_ENTRIES.find((x) => x.key === `content.${k}`);
    assert.ok(e, k);
    assert.ok(e.where.includes("sections/coaches"), k);
    for (const l of ["en", "ar", "ru"]) {
      assert.ok(e[l]?.trim(), `${k} ${l}`);
      assert.ok(e[l].length <= e.limit, `${k} ${l} is ${e[l].length} of ${e.limit}`);
      assert.equal(/—|!/.test(e[l]), false, `${k} ${l}`);
      assert.deepEqual(e[l].match(/\{\w+\}/g) ?? [], e.en.match(/\{\w+\}/g) ?? [], `${k} ${l}`);
    }
    for (const l of ["ar", "ru"])
      assert.equal(/[A-Za-z]{3,}/.test(e[l].replace(/\{\w+\}/g, "")), false, `${k} ${l}`);
    assert.equal(typeof W.en.content[k], "string", k);
  }
  assert.equal(fill(W.en.content.checkedOn, { date: "10 Nov 2026" }), "Checked 10 Nov 2026");
  assert.equal(W.en.content.verifiedHow, "How academies are verified");
  assert.equal(W.en.content.verifiedCoach, "Verified coach");
  // The panel says what the mark covers, and no more.
  assert.match(W.en.content.verifiedAcademyWhat, /business, safeguarding lead and deputy/);
  assert.match(W.en.content.verifiedAcademyWhat, /every person who works with children/);
});

test("the shield never mirrors, in a right-to-left page or anywhere", () => {
  const part = read("src", "styles", "v3", "marks", "57-marks.css");
  const css = part.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.w10-vm \{[^}]*clip-path: var\(--w10-s\)/);
  assert.equal(/scaleX|\[dir|:dir\(|rotate|scale\(-/i.test(css), false);
  // Logical position only: it sits at the photo's end corner on both sides.
  assert.match(css, /inset-inline-end: -3px/);
  assert.equal(/(?:^|[\s;{])(?:left|right)\s*:/m.test(css), false);
  // The built marks sheet carries it, in the mark colours (lime on dark, grass on light).
  const built = read("public", "v3", "generated", "marks.css");
  assert.match(built, /\.ax \.w10-vm\{/);
  assert.match(built, /\.ax\.dark \.w10-vm::before\{background:var\(--volt\)\}/);
  // The check inside is the plain `check` glyph, which is not a directional icon.
  const icons = read("src", "components", "site", "icons.tsx");
  assert.match(icons, /DIRECTIONAL = new Set<IconName>\(\[[^\]]*\]\)/);
  assert.equal(/DIRECTIONAL = new Set<IconName>\(\[[^\]]*"check"/.test(icons), false);
});

test("no mark is the academy's to set: the section reads no field of the document for one", () => {
  // The console's own check lives with its tests; here only that no setting for a mark exists in the
  // document model (the public document carries no field for a mark).
  const view = read("src", "components", "site", "sections", "coaches.tsx");
  assert.equal(/s\.(verified|mark)/.test(view), false);
});

test("the Verified academy chip stands beside the name on every page, from the shell's data, drawn only when sent", () => {
  const frame = code(read("src", "components", "site", "frame.tsx"));
  // One name line for the header, the phone menu and the footer; no mark sent, the logo alone.
  assert.match(frame, /if \(!academyMark\(ctx\)\) return logo;/);
  assert.equal(frame.match(/<NameLine /g).length, 3);
  assert.equal(frame.match(/<Logo /g).length, 1);
  // A 28 px chip in the line's own flow, the summary of its popover (a native <details>, no script
  // needed to open it): the shield and the words, named for screen readers "What this means".
  assert.match(
    frame,
    /<summary aria-label=\{c\.verifiedAcademyAria\} className="st st-ok w11-vc">\s*<Ic name="shield" \/>/,
  );
  assert.match(frame, /<span className="w11-w">\{c\.verifiedAcademy\}<\/span>/);
  // The shell reads the mark from /sites/resolve (`academyMark`), cleaned by the domain, in the
  // published site's answer and the editor's preview; no page fetches anything for it.
  const site = code(read("src", "functions", "site.function.ts"));
  assert.match(site, /academyMark: v2 \? cleanAcademyMark\(found\.academyMark\) : null/);
  const ctx = code(read("src", "components", "site", "ctx.ts"));
  assert.match(ctx, /mark: site\.academyMark \?\? null/);
  assert.match(
    read("src", "functions", "preview-site.function.ts"),
    /academyMark: own\?\.academyMark \?\? null/,
  );
  assert.equal(/fetch\(/.test(frame), false);
  // Below 1280 px the bar and the menu keep the shield (the words stay for screen readers); 28 px.
  const part = read("src", "styles", "v3", "58-name-mark.css");
  assert.match(part, /@media \(max-width: 1279\.98px\)/);
  assert.match(part, /\.ax \.w11-bar \.w11-vc \{[^}]*width: 28px/);
  assert.match(part, /\.ax \.w11-bar \.w11-w \{[^}]*clip-path: inset\(50%\)/);
  assert.equal(
    /(?:^|[\s;{])(?:left|right)\s*:|margin-(?:left|right)|padding-(?:left|right)/m.test(part),
    false,
  );
});

test("a coach's mark is the server's wherever a coach shows: the card, the trial, the news author; the old tick is gone", () => {
  for (const f of walk("src")) {
    if (!/\.(tsx?|css)$/.test(f)) continue;
    assert.equal(/w4-ver/.test(read(f)), false, `${f} still draws the approved-photo tick`);
  }
  const card = code(read("src", "components", "site", "live", "programme-card.tsx"));
  assert.match(card, /const verified = !!coach && isVerifiedCoach\(ctx, coach\.key\);/);
  assert.match(card, /\{verified \? <PhotoMark small \/> : null\}/);
  const trial = code(read("src", "components", "site", "booking-forms", "trial.tsx"));
  assert.match(trial, /const verified = isVerifiedCoach\(ctx, coach\.key\);/);
  assert.match(trial, /\{verified \? <PhotoMark small \/> : null\}/);
  const news = code(read("src", "components", "site", "news", "parts.tsx"));
  assert.match(news, /\{author\.verified \? <PhotoMark small \/> : null\}/);
  // The word for screen readers is the catalogue's, after the name, only for a marked coach.
  for (const src of [card, trial, news]) assert.match(src, /ctx\.words\.content\.verifiedCoach/);
  // The news author's flag is the API's (`PublicNewsAuthor.verified`), never worked out here.
  const shape = read(
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "domain",
    "src",
    "core",
    "site",
    "site-news.ts",
  );
  assert.match(shape, /verified\?: true;/);
});

test("the marks sheet is its own and loads only where a mark is drawn; no rule of it is dead", () => {
  const site = read("public", "v3", "site.css");
  const marksCss = read("public", "v3", "generated", "marks.css");
  assert.equal(/\.w10-/.test(site), false);
  assert.ok(
    /\.w10-vm/.test(marksCss) && /\.w10-panel/.test(marksCss) && /\.w10-mrow/.test(marksCss),
  );
  // Whatever draws a mark links the sheet: the photo shield does itself, the Coaches page's chip
  // row (the only other user of the sheet) does beside the row.
  const m = code(read("src", "components", "site", "marks.tsx"));
  assert.match(m, /export function PhotoMark[\s\S]*<MarksSheet \/>/);
  const c = code(read("src", "components", "site", "sections", "coaches.tsx"));
  assert.match(c, /<div className="w10-mrow">\s*<MarksSheet \/>/);
  // Every class the sheet's source styles is drawn by some component (no dead rule).
  const src = read("src", "styles", "v3", "marks", "57-marks.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const words = ["src"]
    .flatMap(walk)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => code(read(f)))
    .join("\n");
  for (const cls of new Set(src.match(/\.w10-[a-z]+/g)))
    assert.ok(words.includes(cls.slice(1)), `${cls} is styled but never drawn`);
  // The shell's own rules are drawn as well.
  const shell = read("src", "styles", "v3", "58-name-mark.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const cls of new Set(shell.match(/\.w11-[a-z]+/g)))
    assert.ok(words.includes(cls.slice(1)), `${cls} is styled but never drawn`);
});

test("the chip's popover 'What this means': server-rendered, the catalogue's words, the checked day, closes on Escape, no chip no popover", () => {
  const frame = code(read("src", "components", "site", "frame.tsx"));
  // Drawn only for a mark the server sent; the popover is part of the chip, never separate.
  assert.match(
    frame,
    /function VerifiedChip[\s\S]*?const mark = academyMark\(ctx\);\s*if \(!mark\) return null;/,
  );
  assert.match(frame, /<details className=\{up \? "w11-vp w11-vp-up" : "w11-vp"\}>/);
  // Named, grouped, the meaning, the day from the server's mark, the link to how academies are verified.
  assert.match(
    frame,
    /<div aria-label=\{c\.verifiedAcademy\} className="pop w11-pop" role="group">/,
  );
  assert.match(frame, /\{c\.verifiedMeans\}/);
  assert.match(frame, /\{c\.verifiedAcademyWhat\}/);
  assert.match(frame, /markDay\(mark\.checkedOn, ctx\.locale\)/);
  assert.match(frame, /fill\(c\.verifiedLast, \{ date: day \}, ctx\.locale\)/);
  assert.match(frame, /howVerifiedLink\(landingOrigin\(process\.env\.ACADEMORIX_APP_ENV\)\)/);
  // The footer's opens upward; the header and the phone menu's below.
  assert.equal(frame.match(/<NameLine ctx=\{ctx\} up \/>/g).length, 1);
  // Escape closes it (only while open, so the phone menu around it stays), focus returns to the chip.
  const pop = code(read("src", "components", "site", "pop-enhance.tsx"));
  assert.match(
    pop,
    /e\.key === "Escape"[\s\S]*?if \(!details\.open\) return;[\s\S]*?close\(true\)/,
  );
  // The words: the new heading in en, ar and ru; the frame uses all of them.
  const heading = SEED_ENTRIES.find((e) => e.key === "content.verifiedMeans");
  assert.deepEqual(
    [heading.en, heading.ar, heading.ru].map((x) => !!x),
    [true, true, true],
  );
  assert.equal(W.en.content.verifiedMeans, "What this means");
  for (const k of ["verifiedAcademyAria", "verifiedAcademyWhat", "verifiedHow", "verifiedLast"])
    assert.ok(SEED_ENTRIES.find((e) => e.key === `content.${k}`).where.includes("frame"), k);
  // The popover's rules are in the marks sheet, logical only, the phone sheet over the scrim.
  const css = read("src", "styles", "v3", "marks", "57-marks.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.pop\.w11-pop \{[^}]*inset-inline-start: 0/);
  assert.match(
    css,
    /@media \(max-width: 767\.98px\) \{[\s\S]*?\.w11-vp\[open\]::before[\s\S]*?blur\(6px\)/,
  );
  assert.equal(
    /(?:^|[\s;{])(?:left|right)\s*:|margin-(?:left|right)|padding-(?:left|right)/m.test(css),
    false,
  );
});
