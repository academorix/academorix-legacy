/**
 * A person never gets an initials tile (CTO, 27 Nov 2026; apps/academorix/docs/src/internal/standards/ui.md "J PersonAvatar").
 * Source guard over the app's people lists: each draws a person through the kit's face (`Face`,
 * `Avatar`, `StaffAvatar`, `AuthorAvatar`) or `PersonAvatar` itself, all of which end in
 * `src/components/ui/person-avatar.tsx`; nothing in the app draws letters for a person: a whole-tree
 * scan finds a name's first letters in any spelling (the r3 verifier's D1, presence avatars drawing
 * `firstName.charAt(0)`, could not pass again). The bundled cast heads are the landing's files,
 * byte for byte, one per `CAST_IDS`. Pure: reads files only.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CAST_IDS, defaultCastId } from "@academorix/ui/person";
import { describe, expect, it } from "vitest";

const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p: string) => readFileSync(join(app, p), "utf8");

/** Every people list: athletes, families and guardians, staff, pickers, a community's people. */
const PEOPLE_LISTS = [
  "src/app/medical/team.tsx",
  "src/app/checklist/[athleteId].tsx",
  "src/app/staff/clearance/[athleteId].tsx",
  "src/app/safety/tracker/[athleteId].tsx",
  "src/app/safety/pickup/[athleteId].tsx",
  "src/app/safety/verify/[eventId].tsx",
  "src/app/front-desk/visitors.tsx",
  "src/app/community/live/index.tsx",
  "src/app/community/live/[id].tsx",
  "src/components/community/post-card.tsx",
  "src/components/onboarding/character-picker.tsx",
  "src/components/presence/presence-avatars.tsx",
  "src/components/event-card/event-card.tsx",
];

const PERSON_FACE =
  /import \{[^}]*\b(Face|Avatar|StaffAvatar|AuthorAvatar|PersonAvatar)\b[^}]*\} from "(@\/src\/components\/(ui\/(staff-avatar|avatar|person-avatar)|community\/post-card)|\.\/(staff-avatar|avatar|person-avatar|post-card))";/;
const LETTERS = /face="initials"|\bInitialsTile\b|\binitials=|\binitialsOf\(/;

/** Every .ts / .tsx file under a folder. */
function walk(dir: string): string[] {
  return readdirSync(join(app, dir)).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(join(app, p)).isDirectory()) return walk(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("people lists draw PersonAvatar, never the initials tile", () => {
  it.each(PEOPLE_LISTS)("%s", (p) => {
    const s = read(p);
    expect(s, p).toMatch(PERSON_FACE);
    expect(s, p).toMatch(/<(Face|Avatar|StaffAvatar|AuthorAvatar|PersonAvatar)\b/);
    expect(s, p).not.toMatch(LETTERS);
  });

  it("the kit's face is PersonAvatar, and no screen asks for letters for a person", () => {
    const avatar = read("src/components/ui/avatar.tsx");
    expect(avatar).toMatch(/<PersonAvatar\b/);
    expect(avatar).not.toMatch(/<RoleAvatar\b|InitialsTile|face\?:/);
    expect(read("src/components/ui/staff-avatar.tsx")).not.toMatch(LETTERS);
    for (const f of [...walk("src/app"), ...walk("src/components")])
      expect(read(f), f).not.toMatch(/face="initials"|\bInitialsTile\b/);
  });

  it("letters stay only for things that are not one person, from the shared rule", () => {
    // The academy crest: one letter of initialsOf (@academorix/ui/names), never charAt(0).
    const crest = read("src/components/brand/crest.tsx");
    expect(crest).toMatch(/import \{ initialsOf \} from "@academorix\/ui\/names";/);
    expect(crest).not.toMatch(/charAt\(0\)/);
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
const code = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

/** What a source draws as a person's letters: the forms above, by name. */
function personLetters(s: string, { helperAllowed = false } = {}): string[] {
  const c = code(s);
  const hits = FIRST_LETTERS.filter((re) => re.test(c)).map(String);
  if (!helperAllowed && LETTERS_HELPER.test(c)) hits.push("initialsOf / initialOf");
  return hits;
}

/** Lettered marks for things that are not one person, each through the shared helper. */
const NON_PERSON_MARKS: Record<string, string> = {
  "src/components/brand/crest.tsx": "the academy's crest",
};

/** Not read by the scan, on purpose (`@academorix/ui/names` header, ui.md "Avatars"). */
const NOT_SCANNED: Record<string, string> = {
  "src/components/studio/": "Coach Studio's board tokens: a shirt number or the token's own label",
  "src/components/ui/role-avatar.tsx":
    "the lettered tile for a team; a person is PersonAvatar (above)",
  "src/components/coach/team-detail.tsx": 'a short name in text ("Omar H."), not a picture',
};

describe("no screen draws a person's letters, in any spelling", () => {
  const files = [...walk("src")].filter(
    (p) => !Object.keys(NOT_SCANNED).some((x) => p.startsWith(x)),
  );

  it("the scan reads the whole app", () => {
    expect(files.length).toBeGreaterThan(300);
    for (const p of PEOPLE_LISTS) expect(files, p).toContain(p);
  });

  it("no first letters of a name, no initials builder, no stored initials drawn", () => {
    const found = files.flatMap((p) =>
      personLetters(read(p), { helperAllowed: p in NON_PERSON_MARKS }).map((h) => `${p}: ${h}`),
    );
    expect(found).toEqual([]);
  });

  it("a mark for a thing that is not one person uses the shared helper", () => {
    for (const p of Object.keys(NON_PERSON_MARKS)) {
      const s = read(p);
      expect(s, p).toMatch(/import \{[^}]*\binitials?Of\b[^}]*\} from "@academorix\/ui\/names";/);
      expect(code(s), p).toMatch(LETTERS_HELPER);
    }
  });

  it("the scan catches the regressions it is for (D1 form and its spellings)", () => {
    for (const bad of [
      "<Text>{firstName.charAt(0)}{lastName.charAt(0)}</Text>",
      "{p.name.trim()[0]}",
      '([...firstName.trim()][0] ?? "?").toLocaleUpperCase()',
      "{user.displayName.slice(0, 2).toUpperCase()}",
      'name.split(/\\s+/).map((w) => w[0]).join("")',
      "<Text>{initialsOf(guardian.name)}</Text>",
      "<Text>{m.initials}</Text>",
    ])
      expect(personLetters(bad), bad).not.toEqual([]);
    expect(personLetters("// initialsOf(name) is for teams\n/* {r.initials} */")).toEqual([]);
  });

  it("the scan catches every way of taking a first letter (r5 G1)", () => {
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
      expect(personLetters(bad), bad).not.toEqual([]);
  });

  it("the scan leaves a list's first item and a cut-off text alone", () => {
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
      expect(personLetters(ok), ok).toEqual([]);
  });
});

describe("the bundled cast heads", () => {
  const web = join(app, "..", "landing", "public", "cast");
  const bundled = join(app, "src", "assets", "cast");

  it("one per CAST_IDS, byte-equal to the landing's, each in the require table", () => {
    const files = readdirSync(bundled).filter((f) => f.endsWith(".webp"));
    expect(files.sort()).toEqual(CAST_IDS.map((id) => `${id}.webp`).sort());
    for (const f of files)
      expect(readFileSync(join(bundled, f)).equals(readFileSync(join(web, f))), f).toBe(true);
    const table = read("src/components/ui/cast-heads.ts");
    for (const id of CAST_IDS)
      expect(table).toContain(`"${id}": require("@/src/assets/cast/${id}.webp")`);
  });

  it("the default is picked from the public id, the same on every call", () => {
    expect(CAST_IDS).toContain(defaultCastId("ath_000001"));
    expect(defaultCastId("usr_42")).toBe(defaultCastId("usr_42"));
  });
});
