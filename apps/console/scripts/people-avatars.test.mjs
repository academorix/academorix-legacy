#!/usr/bin/env node
/*
 * A person never gets an initials tile (CTO, 27 Nov 2026; docs/standards/ui.md "J PersonAvatar").
 * Source guard over the console's people lists: each draws a person through `PersonAvatar`
 * (`@academorix/ui/web`) or `StaffAvatar` (which draws PersonAvatar itself), and none draws the
 * lettered tile (`initials=`, `initialsOf(`, `InitialsAvatar`, a bare `RoleAvatar`). The cast heads
 * PersonAvatar draws from `/cast` are the landing's own files, byte for byte. A whole-tree scan
 * then finds a person's letters in any other spelling, so a new screen or a co-edit mark (the r3
 * verifier's D1 / D2) cannot draw them either. Pure: reads files only.
 *
 *   node --test scripts/people-avatars.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const src = (p) => readFileSync(join(SRC, p), "utf8");

/** Every people list (athletes, families, guardians, staff, the People 360 header, pickers, presence). */
const PEOPLE_LISTS = [
  "components/dashboard/athletes-view.tsx",
  "components/dashboard/families/families-view.tsx",
  "components/dashboard/athletes/profile-guardians.tsx",
  "components/dashboard/athletes/character-picker.tsx",
  "components/dashboard/people/person-360.tsx",
  "components/dashboard/staff-view.tsx",
  "components/dashboard/settings/users-access-page.tsx",
  "components/dashboard/reports/schedule-reports-recipients.tsx",
  "components/dashboard/presence/presence-avatars.tsx",
  "components/website/site-presence.tsx",
  "components/auth/slides.tsx",
];

/** The person's face, through the one part. */
const PERSON_FACE =
  /import \{[^}]*\b(PersonAvatar|StaffAvatar)\b[^}]*\} from "(@academorix\/ui\/web|\.\.?\/(?:\.\.\/)?staff-avatar)";/;
/** The lettered tile, in any of its forms. */
const LETTERS = /\binitials=|\binitialsOf\(|\bInitialsAvatar\b|<RoleAvatar\b/;

describe("people lists draw PersonAvatar, never the initials tile", () => {
  for (const p of PEOPLE_LISTS)
    test(p, () => {
      const s = src(p);
      assert.match(s, PERSON_FACE, `${p}: does not import PersonAvatar or StaffAvatar`);
      assert.match(s, /<(PersonAvatar|StaffAvatar)\b/, `${p}: draws no person face`);
      assert.doesNotMatch(s, LETTERS, `${p}: still draws letters for a person`);
    });

  test("StaffAvatar is PersonAvatar inside (the photo, else the cast character)", () => {
    const s = src("components/dashboard/staff-avatar.tsx");
    assert.match(s, /import \{ PersonAvatar \} from "@academorix\/ui\/web";/);
    assert.match(s, /<PersonAvatar\b/);
    assert.doesNotMatch(s, LETTERS);
  });

  test("the console loads PersonAvatar's look", () => {
    assert.match(src("styles.css"), /@import "@academorix\/ui\/person-avatar\.css";/);
  });

  test("RoleAvatar draws an athlete with no pick as PersonAvatar, and has no initials of its own", () => {
    const s = src("components/dashboard/role-avatar.tsx");
    assert.match(s, /if \(asPerson\)\s*return \(\s*<PersonAvatar\b/);
    assert.match(s, /publicId=\{seed \?\? ""\}/);
    assert.doesNotMatch(s, /initialsOf/);
  });

  test("letters stay only for things that are not one person", () => {
    // A team, a workspace (academy), a scope (branch): the shared initialsOf, never a copy.
    for (const p of [
      "components/dashboard/programme.tsx",
      "components/dashboard/workspace/workspace-picker.tsx",
      "components/dashboard/settings/settings-shell.tsx",
      "components/dashboard/settings/branding-editor/preview-frame.tsx",
    ])
      assert.match(src(p), /import \{ initialsOf \} from "@academorix\/ui\/web";/, p);
  });
});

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

/**
 * Lettered marks for things that are not one person, each through the shared helper (so "الوصل"
 * gives "و" everywhere, never the article's "ا"). An entry that no longer draws letters fails, so
 * the list names only what is there.
 */
const NON_PERSON_MARKS = {
  "components/auth/auth-frame.tsx": "the academy on the sign-in frame, before its logo loads",
  "components/onboarding/academy-chip.tsx": "the academy being set up",
  "components/dashboard/map/venue-map.tsx": "a venue or branch pin on the map",
  "components/dashboard/community/stories.tsx":
    "a story's audience: a team, a branch or the academy",
  "components/dashboard/programme.tsx": "a team",
  "components/dashboard/workspace/workspace-picker.tsx": "an academy",
  "components/dashboard/settings/settings-shell.tsx": "a scope: a branch or the academy",
  "components/dashboard/settings/branding-editor/preview-frame.tsx": "the academy in its preview",
};

/** Not read by the scan, on purpose (`@academorix/ui/names` header, ui.md "Avatars"). */
const NOT_SCANNED = {
  "components/studio/": "Coach Studio's board tokens: a shirt number or the token's own label",
  "components/dashboard/role-avatar.tsx":
    "the lettered tile for a team; a person is PersonAvatar (above)",
};

/** Every .ts / .tsx under src, tests aside, relative to src. */
function sources(dir = "") {
  return readdirSync(join(SRC, dir)).flatMap((name) => {
    const p = dir ? `${dir}/${name}` : name;
    if (statSync(join(SRC, p)).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("no screen draws a person's letters, in any spelling", () => {
  const files = sources().filter((p) => !Object.keys(NOT_SCANNED).some((x) => p.startsWith(x)));

  test("the scan reads the whole console", () => {
    assert.ok(files.length > 500, `only ${files.length} files read`);
    for (const p of [...PEOPLE_LISTS, "components/website/preview-frame.tsx"])
      assert.ok(files.includes(p), `${p}: not read`);
  });

  test("no first letters of a name, no initials builder, no stored initials drawn", () => {
    const found = files.flatMap((p) =>
      personLetters(src(p), { helperAllowed: p in NON_PERSON_MARKS }).map((h) => `${p}: ${h}`),
    );
    assert.deepEqual(found, []);
  });

  test("a mark for a thing that is not one person uses the shared helper, nothing of its own", () => {
    for (const p of Object.keys(NON_PERSON_MARKS)) {
      const s = src(p);
      assert.match(s, /import \{[^}]*\binitials?Of\b[^}]*\} from "@academorix\/ui\/web";/, p);
      assert.match(code(s), LETTERS_HELPER, `${p}: listed, but draws no letters`);
    }
  });

  test("the scan catches the regressions it is for (D1 / D2 forms)", () => {
    for (const bad of [
      "<Text>{firstName.charAt(0)}{lastName.charAt(0)}</Text>",
      'initials: initialsOf(on[0]?.name ?? "").slice(0, 3),',
      "{p.name.trim()[0]}",
      "{[...member.name][0]}",
      "{user.displayName.slice(0, 2).toUpperCase()}",
      'name.split(/\\s+/).map((w) => w[0]).join("")',
      '<span className="av">{r.initials}</span>',
    ])
      assert.notDeepEqual(personLetters(bad), [], bad);
    // A comment that names the helper is not code.
    assert.deepEqual(personLetters("// initialsOf(name) is for teams\n/* {r.initials} */"), []);
  });
});

describe("the cast heads", () => {
  const CONSOLE_CAST = fileURLToPath(new URL("../public/cast/", import.meta.url));
  const WEB_CAST = fileURLToPath(new URL("../../web/public/cast/", import.meta.url));
  const UI_PERSON = fileURLToPath(
    new URL("../../../packages/academorix/ui/src/person.ts", import.meta.url),
  );

  test("every head the default can pick is served from /cast, byte-equal to the landing's", () => {
    const ids = [...readFileSync(UI_PERSON, "utf8").matchAll(/"(char-[a-z]+)",/g)].map((m) => m[1]);
    assert.equal(ids.length, 8, "CAST_IDS");
    const served = readdirSync(CONSOLE_CAST).filter((f) => f.endsWith(".webp"));
    assert.deepEqual(served.sort(), ids.map((id) => `${id}.webp`).sort());
    for (const f of served)
      assert.ok(
        readFileSync(join(CONSOLE_CAST, f)).equals(readFileSync(join(WEB_CAST, f))),
        `${f}: differs from apps/web/public/cast`,
      );
  });
});
