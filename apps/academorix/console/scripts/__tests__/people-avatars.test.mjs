#!/usr/bin/env node
/*
 * A person never gets an initials tile (CTO, 27 Nov 2026; apps/academorix/docs/src/internal/standards/ui.md "J PersonAvatar").
 * Source guard over the console's people lists: each draws a person through `PersonAvatar`
 * (`@academorix/ui/web`) or `StaffAvatar` (which draws PersonAvatar itself), and none draws the
 * lettered tile (`initials=`, `initialsOf(`, `InitialsAvatar`, a bare `RoleAvatar`). The cast heads
 * PersonAvatar draws from `/cast` are the landing's own files, byte for byte. A whole-tree scan
 * then finds a person's letters in any other spelling, so a new screen or a co-edit mark (the r3
 * verifier's D1 / D2) cannot draw them either. Pure: reads files only.
 *
 *   node --test scripts/__tests__/people-avatars.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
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
    assert.match(src("styles/styles.css"), /@import "@academorix\/ui\/person-avatar\.css";/);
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
  "components/auth/realm-academies.tsx":
    "an academy of the organization on the sign-in frame, before its logo loads",
  "routes/choose-realm.tsx":
    "a place (an academy or an organization) to sign in to, before its logo loads",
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

describe("the cast heads", () => {
  const CONSOLE_CAST = fileURLToPath(new URL("../../public/cast/", import.meta.url));
  const WEB_CAST = fileURLToPath(new URL("../../../landing/public/cast/", import.meta.url));
  const CAST_SOURCE = fileURLToPath(
    new URL("../../../../../packages/academorix/domain/src/core/site/cast.ts", import.meta.url),
  );

  test("every head the default can pick is served from /cast, byte-equal to the landing's", () => {
    const ids = [...readFileSync(CAST_SOURCE, "utf8").matchAll(/"(char-[a-z]+)",/g)].map(
      (m) => m[1],
    );
    assert.equal(ids.length, 8, "CAST_IDS");
    const served = readdirSync(CONSOLE_CAST).filter((f) => f.endsWith(".webp"));
    assert.deepEqual(served.sort(), ids.map((id) => `${id}.webp`).sort());
    for (const f of served)
      assert.ok(
        readFileSync(join(CONSOLE_CAST, f)).equals(readFileSync(join(WEB_CAST, f))),
        `${f}: differs from apps/academorix/landing/public/cast`,
      );
  });
});
