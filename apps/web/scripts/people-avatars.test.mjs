#!/usr/bin/env node
/*
 * A person never gets initials on the landing (CTO, 27 Nov 2026; docs/standards/ui.md "J
 * PersonAvatar"; the r3 verifier's D3). A sample person on a picture is `LandPerson`
 * (`components/land/kit/land-person.tsx`): PersonAvatar with their cast character from a demo id
 * (`kit/demo-people.ts`, numbered in the order people appear, never seeded by a name). The Studio's
 * `initials` fields stay, hidden, for stored content; nothing draws them. A whole-tree scan over the
 * landing's components and pages finds a person's letters in any other spelling. Pure: reads files.
 *
 *   node scripts/run-node-tests.mjs scripts/people-avatars.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { demoPeople } from "../components/land/kit/demo-people.ts";

const WEB = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(join(WEB, p), "utf8");

/*
 * The letters a person must never get, in any spelling (CTO, 27 Nov; the r3 verifier's D5): a
 * name's first letter(s) (`charAt(0)`, `slice(0, 1 | 2)`, `substring(0, 1 | 2)`, `trim()[0]`,
 * `[...name][0]`), the classic initials builder (words split, then each word's first letter), a
 * stored `initials` field drawn as text, and the shared letters helper (`initialsOf` / `initialOf`)
 * anywhere it is not listed below as a mark for something that is not one person. Comments are not
 * read. A new lettered mark for a team, a branch, an academy or a venue is added to
 * NON_PERSON_MARKS with what it marks; a person gets PersonAvatar.
 */
const NAMEISH = String.raw`[\w.?]*(?:name|Name|first|First|last|Last|label|Label|who|Who|person|Person|coach|Coach|guardian|Guardian|author|Author|member|Member|staff|Staff|owner|Owner|athlete|Athlete|player|Player|user|User|family|Family)\w*`;
const FIRST_LETTERS = [
  new RegExp(
    String.raw`\b${NAMEISH}(?:\.trim\(\))?(?:\.charAt\(0\)|\.slice\(0,\s*[12]\)|\.substring\(0,\s*[12]\)|\.trim\(\)\[0\])`,
  ),
  new RegExp(String.raw`\[\.\.\.\s*${NAMEISH}(?:\.trim\(\))?\s*\]\[0\]`),
  /\.split\([^)]*\)[\s\S]{0,120}?\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1(?:\[0\]|\.charAt\(0\)|\.at\(0\))/,
  /\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.charAt\(0\)/,
  /\{\s*[\w.?]+\.(?:initials|ini)\s*\}|\{\s*\w*INITIALS\s*\}/,
];
const LETTERS_HELPER = /\binitials?Of\b/; // a call, or the helper handed on by name

/** Source without its comments (block, JSX and line comments; a `//` inside a URL is kept). */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

/** What a source draws as a person's letters: the forms above, by name. */
function personLetters(s, { helperAllowed = false } = {}) {
  const c = code(s);
  const hits = FIRST_LETTERS.filter((re) => re.test(c)).map(String);
  if (!helperAllowed && LETTERS_HELPER.test(c)) hits.push("initialsOf / initialOf");
  return hits;
}

/** Lettered marks for things that are not one person, each through the shared helper. */
const NON_PERSON_MARKS = {
  "components/pay/pay-route.tsx": "the academy's crest on /pay",
  "components/land/sections/addons/email-sender/index.tsx":
    "an inbox sender that is not one person (`org`: an office, a school, a business)",
};

/** Not read by the scan, on purpose. */
const NOT_SCANNED = {
  "components/land/sections/home/websites-client.tsx":
    "an academy's crest (the content's letters for an academy, not a person)",
};

/** Every .ts / .tsx under a folder of the landing, tests aside, relative to apps/web. */
function sources(dir) {
  return readdirSync(join(WEB, dir)).flatMap((name) => {
    const p = `${dir}/${name}`;
    if (statSync(join(WEB, p)).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [p] : [];
  });
}

/** The pictures that draw a sample person, each through LandPerson. */
const PEOPLE_PICTURES = [
  "components/land/sections/addons/background-check/index.tsx",
  "components/land/sections/addons/email-sender/index.tsx",
  "components/land/sections/addons/live-streaming/index.tsx",
  "components/land/sections/addons/payroll-wps/index.tsx",
  "components/land/sections/addons/video-analysis/index.tsx",
  "components/land/sections/addons/workforce/index.tsx",
  "components/land/sections/verification/places.tsx",
  "components/land/sections/pricing/addon-moments.tsx",
  "components/land/sections/home/ai-sidekick/demo-coach.tsx",
  "components/land/sections/home/ai-sidekick/demo-owner.tsx",
  "components/land/sections/home/hero-board-client.tsx",
];

describe("a sample person is their cast character", () => {
  test("each picture of people draws LandPerson", () => {
    for (const p of PEOPLE_PICTURES) {
      const s = read(p);
      assert.match(
        s,
        /import \{ LandPerson \} from "(?:\.\.\/)+kit\/land-person";|import \{ LandPerson \} from "@\/components\/land\/kit\/land-person";/,
        p,
      );
      assert.match(s, /<LandPerson\b/, p);
    }
  });

  test("LandPerson is PersonAvatar, sized by the picture's own class", () => {
    const s = read("components/land/kit/land-person.tsx");
    assert.match(s, /^"use client";/);
    assert.match(s, /import \{ PersonAvatar, type PersonKind \} from "@academorix\/ui\/web";/);
    assert.match(s, /<PersonAvatar\b[\s\S]*publicId=\{demoId\}[\s\S]*size="auto"/);
  });

  test("demo ids are numbered in the order people appear, never from the name", () => {
    const faceOf = demoPeople("workforce", ["Omar Haddad", "Sara Nasser", "Omar Haddad", ""]);
    assert.equal(faceOf("Omar Haddad"), "workforce-person-1");
    assert.equal(faceOf("Sara Nasser"), "workforce-person-2");
    assert.equal(faceOf("Someone else"), "workforce-person-0");
    // The same order in another language gives the same faces.
    const ar = demoPeople("workforce", ["عمر حداد", "سارة ناصر"]);
    assert.equal(ar("سارة ناصر"), faceOf("Sara Nasser"));
    assert.doesNotMatch(read("components/land/kit/demo-people.ts"), /charCodeAt|hash/i);
  });

  test("the inbox: a person is a face, an office keeps letters from the one rule", () => {
    const s = read("components/land/sections/addons/email-sender/index.tsx");
    assert.match(
      s,
      /\{r\.org \? \([\s\S]*?\{initialsOf\(r\.who\)\}[\s\S]*?\) : \([\s\S]*?<LandPerson\b/,
    );
    const docs = read("lib/marketing/content/docs/land/addons-pages-brand.ts");
    assert.match(docs, /org: true,\s*who: "School office"/);
    assert.match(docs, /org: true,\s*who: "Riverside Library"/);
    assert.doesNotMatch(docs, /org: true,\s*who: "Hana Mahmoud"/);
  });
});

describe("no landing picture draws a person's letters, in any spelling", () => {
  const files = [...sources("components"), ...sources("app")].filter(
    (p) => !Object.keys(NOT_SCANNED).some((x) => p.startsWith(x)),
  );

  test("the scan reads the whole landing", () => {
    assert.ok(files.length > 300, `only ${files.length} files read`);
    for (const p of PEOPLE_PICTURES) assert.ok(files.includes(p), `${p}: not read`);
  });

  test("no first letters of a name, no initials builder, no stored initials drawn", () => {
    const found = files.flatMap((p) =>
      personLetters(read(p), { helperAllowed: p in NON_PERSON_MARKS }).map((h) => `${p}: ${h}`),
    );
    assert.deepEqual(found, []);
  });

  test("a mark for a thing that is not one person uses the shared helper", () => {
    for (const p of Object.keys(NON_PERSON_MARKS)) {
      const s = read(p);
      assert.match(s, /import \{[^}]*\binitialsOf\b[^}]*\} from "@academorix\/ui\/names";/, p);
      assert.match(code(s), LETTERS_HELPER, `${p}: listed, but draws no letters`);
    }
  });

  test("the scan catches the regressions it is for", () => {
    for (const bad of [
      "<i>{s.initials}</i>",
      '<span className="ao-ops-av">{p.initials}</span>',
      "{COACH_INITIALS}",
      'name.split(/\\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0)).join("")',
      "{row.ini}",
      "{coach.name.charAt(0)}",
    ])
      assert.notDeepEqual(personLetters(bad), [], bad);
  });
});
