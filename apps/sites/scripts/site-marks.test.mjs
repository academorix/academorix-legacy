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

import { HOW_VERIFIED_PATH, howVerifiedLink, landingOrigin } from "../lib/app-links.ts";
import { markDay } from "../lib/intl.ts";
import { LOCALES } from "../lib/locales.ts";
import { fill } from "../lib/words.ts";
import { SEED_ENTRIES, W } from "./fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const coaches = code(read("components", "site", "sections", "coaches.tsx"));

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
  // Marks come from the live data only.
  assert.match(coaches, /ctx\.live\?\.marks\?\.academy\.verified/);
  assert.match(coaches, /ctx\.live\?\.marks\?\.coaches\[item\.key\]\?\.verified === true/);
  // The academy chip and panel lead the Coaches page, never the home page.
  assert.match(coaches, /ctx\.page\.path !== "\/"/);
  assert.match(coaches, /<aside aria-label=\{c\.verifiedPanel\} className="st-card w10-panel"/);
  assert.match(coaches, /aria-label=\{c\.verifiedAcademyAria\} className="st st-ok w10-ac"/);
  // The coach mark and chip only for a marked coach; the old approved-photo tick is gone here.
  assert.match(coaches, /\{verified \? \(\s*<span aria-hidden="true" className="w10-vm">/);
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
  const files = ["app", "components", "lib"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.equal(FORBIDDEN.test(code(read(f))), false, f);
  // Neither the shape nor the words the site carries can name them.
  const shape = read("..", "..", "packages", "academorix", "domain", "src", "site-marks.ts");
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
    assert.deepEqual(e.where, ["sections/coaches"], k);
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
  const part = read("styles", "v3", "57-marks.css");
  const css = part.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.w10-vm \{[^}]*clip-path: var\(--w10-s\)/);
  assert.equal(/scaleX|\[dir|:dir\(|rotate|scale\(-/i.test(css), false);
  // Logical position only: it sits at the photo's end corner on both sides.
  assert.match(css, /inset-inline-end: -3px/);
  assert.equal(/(?:^|[\s;{])(?:left|right)\s*:/m.test(css), false);
  // The built sheet carries it, in the mark colours (lime on dark, grass on light).
  const built = read("public", "v3", "site.css");
  assert.match(built, /\.ax \.w10-vm\{/);
  assert.match(built, /\.ax\.dark \.w10-vm::before\{background:var\(--volt\)\}/);
  // The check inside is the plain `check` glyph, which is not a directional icon.
  const icons = read("components", "site", "icons.tsx");
  assert.match(icons, /DIRECTIONAL = new Set<IconName>\(\[[^\]]*\]\)/);
  assert.equal(/DIRECTIONAL = new Set<IconName>\(\[[^\]]*"check"/.test(icons), false);
});

test("no mark is the academy's to set: the section reads no field of the document for one", () => {
  // The console's own check lives with its tests; here only that no setting for a mark exists in the
  // document model (the public document carries no field for a mark).
  const view = read("components", "site", "sections", "coaches.tsx");
  assert.equal(/s\.(verified|mark)/.test(view), false);
});
