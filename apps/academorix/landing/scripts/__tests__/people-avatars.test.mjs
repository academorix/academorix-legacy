#!/usr/bin/env node
/*
 * A person never gets initials on the landing (CTO, 27 Nov 2026; apps/academorix/docs/src/internal/standards/ui.md "J
 * PersonAvatar"; the r3 verifier's D3). A sample person on a picture is `LandPerson`
 * (`src/components/land/kit/land-person.tsx`): PersonAvatar with their cast character from a demo id
 * (`kit/demo-people.ts`, numbered in the order people appear, never seeded by a name). The Studio's
 * `initials` fields stay, hidden, for stored content; nothing draws them. A whole-tree scan over the
 * landing's components and pages finds a person's letters in any other spelling. Pure: reads files.
 *
 *   node scripts/run-node-tests.mjs scripts/__tests__/people-avatars.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { demoPeople } from "../../src/components/land/kit/demo-people.ts";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(join(WEB, p), "utf8");

/*
 * The letters a person must never get, in any spelling (CTO, 27 Nov; the r3 verifier's D5, the r5
 * verifier's G1): a name's first letter(s) however they are taken (`charAt(0)` / `?.charAt(0)`,
 * `[0]` / `?.[0]`, `.at(0)`, `slice` / `substring` / `substr` to 1-3 letters), straight on the
 * name or after `.trim()`, a `?? ""` default or a `)` (`(p.name ?? "").charAt(0)`,
 * `String(name)[0]`), after a name-like function's call (`nameOf(p).charAt(0)`, `fullName(p)[0]`),
 * on a chain the formatter wraps onto new lines, or by `codePointAt(0)` / `split("")[0]`;
 * `[...name][0]` and `Array.from(name)[0]`, the classic initials builder
 * (words split, then each word's first letter), a stored `initials` field drawn as text, and the
 * shared letters helper (`initialsOf` / `initialOf`)
 * anywhere it is not listed below as a mark for something that is not one person. Comments are not
 * read. A new lettered mark for a team, a branch, an academy or a venue is added to
 * NON_PERSON_MARKS with what it marks; a person gets PersonAvatar.
 */
const NAMEISH = String.raw`[\w.?]*(?:name|Name|first|First|last|Last|label|Label|who|Who|person|Person|coach|Coach|guardian|Guardian|author|Author|member|Member|staff|Staff|owner|Owner|athlete|Athlete|player|Player|user|User|family|Family)\w*`;
/** A name or label held as one text (`p.name`, `user?.displayName`, `nameAr`; never `names` or `pathname`). */
const TEXT_NAME = String.raw`\b(?:[\w?]+\.)*(?:name|label|who|\w*(?:Name|Label|Who))(?:[A-Z_]\w*)?\b`;
/** A call on a name-like function itself (`nameOf(p)`, `displayName?.(p)`), if any: its result is the name. */
const CALL = String.raw`(?:(?:\?\.)?\((?:[^()]|\([^()]*\))*\))?`;
/** A method that keeps text text: `.trim()`, `?.toUpperCase()`, `.normalize("NFC")` … (wrapped too). */
const TEXT_METHOD = String.raw`\s*\??\.(?:trim|trimStart|trimEnd|to(?:Locale)?(?:Upper|Lower)Case|normalize|toString)\([^()]*\)`;
/** A default that is text (`?? ""`, `|| "?"`), or any default (`?? other`). */
const TEXT_DEFAULT = String.raw`\s*(?:\?\?|\|\|)\s*(?:"[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60)`;
const ANY_DEFAULT = String.raw`${TEXT_DEFAULT}|\s*(?:\?\?|\|\|)\s*[\w.?]+`;
/** Between the name and the letter taken: text methods, a default closed by ")", a ")". */
const THEN = String.raw`(?:${TEXT_METHOD}|(?:${ANY_DEFAULT})\s*\)|\s*\))*`;
/** The same without a bare ")", which could close a call the name is handed to. */
const THEN_NO_CALL = String.raw`(?:${TEXT_METHOD}|(?:${ANY_DEFAULT})\s*\))*`;
const IN_BRACKETS = String.raw`(?:${TEXT_METHOD}|${ANY_DEFAULT})*`;
/**
 * A first letter by a method only text has (`?.` and `?.(` too, a wrapped chain too): charAt,
 * substring / substr to 1-3, slice to 1-2 (a text name's slice to 3 is ANY_TAKE), split("")[0].
 */
const TEXT_TAKE = String.raw`\s*\??\.(?:charAt(?:\?\.)?\(\s*(?:0\s*)?\)|(?:substring|substr)(?:\?\.)?\(\s*0\s*,\s*[1-3]\s*\)|slice(?:\?\.)?\(\s*0\s*,\s*[12]\s*\)|split(?:\?\.)?\(\s*(?:""|''|\x60\x60)\s*\)(?:\?\.)?\[\s*0\s*\])`;
/** The first letter's code (`name.codePointAt(0)`), read only on a name: a character list maps to codes too. */
const FIRST_CODE = String.raw`\s*\??\.codePointAt(?:\?\.)?\(\s*(?:0\s*)?\)`;
/** A first letter by a way a list has too: [0], ?.[0], .at(0), .slice(0, 1-3). */
const ANY_TAKE = String.raw`(?:\?\.)?\[\s*0\s*\]|\s*\??\.at(?:\?\.)?\(\s*0\s*\)|\s*\??\.slice(?:\?\.)?\(\s*0\s*,\s*[1-3]\s*\)|${TEXT_TAKE}`;
const FIRST_LETTERS = [
  // A text-only method on a name, a person or a label (or a call of one), after text methods,
  // defaults or ")".
  new RegExp(String.raw`\b${NAMEISH}${CALL}${THEN}(?:${TEXT_TAKE}|${FIRST_CODE})`),
  // [0], .at(0), .slice(0, N) on a name held as text, or on what a name-like function returns.
  new RegExp(String.raw`${TEXT_NAME}${CALL}${THEN_NO_CALL}(?:${ANY_TAKE})`),
  // The same on anything person-ish once it is plainly text (a text method or a text default).
  new RegExp(
    String.raw`\b${NAMEISH}${CALL}${THEN}(?:${TEXT_METHOD}|(?:${TEXT_DEFAULT})\s*\))${THEN}(?:${ANY_TAKE})`,
  ),
  // The name spread, Array.from'd or String()'d, then its first.
  new RegExp(
    String.raw`(?:\[\.\.\.|\bArray\.from\(|\bString\()\s*\(?\s*${NAMEISH}${CALL}${IN_BRACKETS}\s*\)?\s*[\])]${THEN_NO_CALL}(?:${ANY_TAKE})`,
  ),
  // A name in brackets of its own (not a call's arguments), then its first.
  new RegExp(
    String.raw`(?<![\w$)\]])\(\s*${TEXT_NAME}${CALL}${IN_BRACKETS}\s*\)${THEN_NO_CALL}(?:${ANY_TAKE})`,
  ),
  // The classic initials builder: words split, then each word's first letter.
  new RegExp(
    String.raw`\.split\([^)]*\)[\s\S]{0,120}?\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1(?:${ANY_TAKE})`,
  ),
  new RegExp(String.raw`\.map\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1(?:${TEXT_TAKE})`),
  /\{\s*[\w.?]+\.(?:initials|ini)\s*\}|\{\s*\w*INITIALS\s*\}/,
];
const LETTERS_HELPER = /\binitials?Of\b/; // a call, or the helper handed on by name

/** Source without its comments (block, JSX and line comments; a `//` inside a URL is kept). */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

/** The stored `initials` field drawn as text: the last of FIRST_LETTERS. */
const STORED_INITIALS = FIRST_LETTERS[FIRST_LETTERS.length - 1];

/**
 * What a source draws as a person's letters: the forms above, by name. `helperAllowed` lets a
 * listed mark call the shared helper; `storedAllowed` lets a listed crest draw a stored `initials`
 * field it was handed (the academy's, see ACADEMY_CREST_DRAWN) and nothing else.
 */
function personLetters(s, { helperAllowed = false, storedAllowed = false } = {}) {
  const c = code(s);
  const hits = FIRST_LETTERS.filter((re) => !(storedAllowed && re === STORED_INITIALS))
    .filter((re) => re.test(c))
    .map(String);
  if (!helperAllowed && LETTERS_HELPER.test(c)) hits.push("initialsOf / initialOf");
  return hits;
}

/** Lettered marks for things that are not one person, each through the shared helper. */
const NON_PERSON_MARKS = {
  // The pay link's read builds the crest's letters from the ACADEMY's name (commerce's branding),
  // the only name that answer carries (ACA-3143: no payer, guardian or child name on /pay).
  "src/app/api/pay/view/route.ts": "the academy's crest letters on /pay (the academy's name only)",
  "src/components/land/sections/addons/email-sender/index.tsx":
    "an inbox sender that is not one person (`org`: an office, a school, a business)",
};

/**
 * Crests that DRAW a stored `initials` field they were handed, and where it comes from. Only that
 * one form is allowed there; every other spelling of a person's letters is still refused.
 */
const ACADEMY_CREST_DRAWN = {
  "src/components/pay/pay-open.tsx":
    "the academy's crest on /pay: `academy.initials` from `/api/pay/view`, built from the academy's name",
};

/** Not read by the scan, on purpose. */
const NOT_SCANNED = {
  "src/components/land/sections/home/websites-client.tsx":
    "an academy's crest (the content's letters for an academy, not a person)",
};

/** Every .ts / .tsx under a folder of the landing, tests aside, relative to apps/academorix/landing. */
function sources(dir) {
  return readdirSync(join(WEB, dir)).flatMap((name) => {
    const p = `${dir}/${name}`;
    if (statSync(join(WEB, p)).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [p] : [];
  });
}

/** The pictures that draw a sample person, each through LandPerson. */
const PEOPLE_PICTURES = [
  "src/components/land/sections/addons/background-check/index.tsx",
  "src/components/land/sections/addons/email-sender/index.tsx",
  "src/components/land/sections/addons/live-streaming/index.tsx",
  "src/components/land/sections/addons/payroll-wps/index.tsx",
  "src/components/land/sections/addons/video-analysis/index.tsx",
  "src/components/land/sections/addons/workforce/index.tsx",
  "src/components/land/sections/verification/places.tsx",
  "src/components/land/sections/pricing/addon-moments.tsx",
  "src/components/land/sections/home/ai-sidekick/demo-coach.tsx",
  "src/components/land/sections/home/ai-sidekick/demo-owner.tsx",
  "src/components/land/sections/home/hero-board-client.tsx",
];

describe("a sample person is their cast character", () => {
  test("each picture of people draws LandPerson", () => {
    for (const p of PEOPLE_PICTURES) {
      const s = read(p);
      assert.match(
        s,
        /import \{ LandPerson \} from "(?:\.\.\/)+kit\/land-person";|import \{ LandPerson \} from "@\/src\/components\/land\/kit\/land-person";/,
        p,
      );
      assert.match(s, /<LandPerson\b/, p);
    }
  });

  test("LandPerson is PersonAvatar, sized by the picture's own class", () => {
    const s = read("src/components/land/kit/land-person.tsx");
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
    assert.doesNotMatch(read("src/components/land/kit/demo-people.ts"), /charCodeAt|hash/i);
  });

  test("the inbox: a person is a face, an office keeps letters from the one rule", () => {
    const s = read("src/components/land/sections/addons/email-sender/index.tsx");
    assert.match(
      s,
      /\{r\.org \? \([\s\S]*?\{initialsOf\(r\.who\)\}[\s\S]*?\) : \([\s\S]*?<LandPerson\b/,
    );
    const docs = read("src/constants/marketing/content/docs/land/addons-pages-brand.constant.ts");
    assert.match(docs, /org: true,\s*who: "School office"/);
    assert.match(docs, /org: true,\s*who: "Riverside Library"/);
    assert.doesNotMatch(docs, /org: true,\s*who: "Hana Mahmoud"/);
  });
});

describe("no landing picture draws a person's letters, in any spelling", () => {
  const files = [...sources("src/components"), ...sources("src/app")].filter(
    (p) => !Object.keys(NOT_SCANNED).some((x) => p.startsWith(x)),
  );

  test("the scan reads the whole landing", () => {
    assert.ok(files.length > 300, `only ${files.length} files read`);
    for (const p of PEOPLE_PICTURES) assert.ok(files.includes(p), `${p}: not read`);
  });

  test("no first letters of a name, no initials builder, no stored initials drawn", () => {
    const found = files.flatMap((p) =>
      personLetters(read(p), {
        helperAllowed: p in NON_PERSON_MARKS,
        storedAllowed: p in ACADEMY_CREST_DRAWN,
      }).map((h) => `${p}: ${h}`),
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

  test("the pay link's crest is the academy's: its letters come from the academy's name only", () => {
    for (const p of Object.keys(ACADEMY_CREST_DRAWN))
      assert.ok(files.includes(p), `${p}: not read`);
    // The answer the page draws carries the academy and the invoice, no person (commerce: "the
    // amount and the academy only — no names, no lines").
    const api = read("src/functions/pay/api.function.ts");
    const view = api.match(/export interface PayLinkView \{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.match(view, /academy: \{ name: string \| null; logoUrl: string \| null;/);
    assert.doesNotMatch(
      view,
      /guardian|payer|athlete|child|player|member|coach|parent|family|person|user/i,
    );
    // The letters are built from that academy name and from nothing else.
    const route = code(read("src/app/api/pay/view/route.ts"));
    const calls = route.match(/initialsOf\([^)]*\)/g) ?? [];
    assert.deepEqual(calls, ["initialsOf(view.academy.name)"]);
    // The crest draws the field it was handed, and only as the academy's mark.
    const open = code(read("src/components/pay/pay-open.tsx"));
    assert.match(open, /\{academy\.initials\}/);
    assert.doesNotMatch(open, /\b(?:initialsOf|initialOf)\b/);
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

  test("the scan catches every way of taking a first letter (r5 G1)", () => {
    for (const bad of [
      "{p.name?.charAt(0)}",
      "{guardian?.name?.charAt(0).toUpperCase()}",
      "{athlete.firstName?.charAt()}",
      '{(p.name ?? "").charAt(0)}',
      "{String(member.name).charAt(0)}",
      "{coach.name.trim().toUpperCase().charAt(0)}",
      "{(user.name).charAt(0)}",
      "{p.name[0]}",
      "{user?.displayName?.[0]}",
      '{(user?.name || "?")[0]}',
      "{(p.name)[0]}",
      "{person.fullName.at(0)}",
      "{coach?.name?.at(0)}",
      '{(athlete.name ?? "").at(0)}',
      "{guardian.name.substr(0, 1)}",
      "{staff.displayName.substr(0, 2)}",
      "{player.name.substring(0, 1)}",
      "{name.slice(0, 1)}",
      "{owner.name.slice(0, 3)}",
      "{p.firstName?.slice(0, 1)}",
      "{member.trim().slice(0, 3)}",
      "{Array.from(user.name)[0]}",
      '{[...(p.name ?? "")][0]}',
      'name.split(" ").map((w) => w?.[0]).join("")',
      'name.split(" ").map((w) => w.at(0)).join("")',
      'name.split(" ").map((w) => w.slice(0, 1)).join("")',
      'name.split(" ").map((w) => w.substr(0, 1)).join("")',
      "words.map((w) => w?.charAt(0))",
      "{nameOf(p).charAt(0)}",
      "{displayName(p)[0]}",
      "{fullName(p).at(0)}",
      "{getLabel(x).slice(0, 1)}",
      "{nameOf?.(p).charAt(0)}",
      '{labelFor(guardian, t("role")).charAt(0)}',
      "{memberOf(x).trim()[0]}",
      "{[...displayName(p)][0]}",
      "{(fullName(p)).at(0)}",
      "{p.name\n  .trim()\n  .charAt(0)}",
      "{guardian.displayName\n  ?.charAt(0)}",
      "{fullName(p)\n  .at(0)}",
      "{user.name\n  .slice(0, 2)}",
      "{p.name?.charAt?.(0)}",
      '{name.split("")[0]}',
      "{String.fromCodePoint(p.name.codePointAt(0) ?? 63)}",
    ])
      assert.notDeepEqual(personLetters(bad), [], bad);
  });

  test("the scan leaves a list's first item and a cut-off text alone", () => {
    for (const ok of [
      "Object.values(q.label)[0]",
      "LOCALE_PREFIX.exec(pathname)?.[0]",
      "labels[0]",
      "team.members.slice(0, 3)",
      "staff.slice(0, 3)",
      "r.lastActivityAt.slice(0, 10)",
      "name.slice(0, 120)",
      "label ?? options[0]",
      "next?.branchName ?? d.today[0]",
      "last?.[0]",
      "first.slice(0, 64)",
      'const firstWord = name.split(" ")[0];',
      "rows(0)[0]",
      "items().slice(0, 3)",
      "getDate().slice(0, 10)",
      "getLabels()[0]",
      "names(team)[0]",
      "nameOf(p).slice(0, 40)",
      "useState(name)[0]",
      "team.members\n  .slice(0, 3)",
      "users.map((u) => u.id)\n  .slice(0, 10)",
      "[...word].map((ch) => ch.codePointAt(0))",
    ])
      assert.deepEqual(personLetters(ok), [], ok);
  });
});
