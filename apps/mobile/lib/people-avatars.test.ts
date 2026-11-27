/**
 * A person never gets an initials tile (CTO, 27 Nov 2026; docs/standards/ui.md "J PersonAvatar").
 * Source guard over the app's people lists: each draws a person through the kit's face (`Face`,
 * `Avatar`, `StaffAvatar`, `AuthorAvatar`) or `PersonAvatar` itself, all of which end in
 * `components/ui/person-avatar.tsx`; nothing in the app draws letters for a person: a whole-tree
 * scan finds a name's first letters in any spelling (the r3 verifier's D1, presence avatars drawing
 * `firstName.charAt(0)`, could not pass again). The bundled cast heads are the landing's files,
 * byte for byte, one per `CAST_IDS`. Pure: reads files only.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CAST_IDS, defaultCastId } from "@academorix/ui/person";
import { describe, expect, it } from "vitest";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(app, p), "utf8");

/** Every people list: athletes, families and guardians, staff, pickers, a community's people. */
const PEOPLE_LISTS = [
  "app/medical/team.tsx",
  "app/checklist/[athleteId].tsx",
  "app/staff/clearance/[athleteId].tsx",
  "app/safety/tracker/[athleteId].tsx",
  "app/safety/pickup/[athleteId].tsx",
  "app/safety/verify/[eventId].tsx",
  "app/front-desk/visitors.tsx",
  "app/community/live/index.tsx",
  "app/community/live/[id].tsx",
  "components/community/post-card.tsx",
  "components/onboarding/character-picker.tsx",
  "components/presence/presence-avatars.tsx",
  "components/event-card.tsx",
];

const PERSON_FACE =
  /import \{[^}]*\b(Face|Avatar|StaffAvatar|AuthorAvatar|PersonAvatar)\b[^}]*\} from "(@\/components\/(ui\/(staff-avatar|avatar|person-avatar)|community\/post-card)|\.\/(staff-avatar|avatar|person-avatar|post-card))";/;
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
    const avatar = read("components/ui/avatar.tsx");
    expect(avatar).toMatch(/<PersonAvatar\b/);
    expect(avatar).not.toMatch(/<RoleAvatar\b|InitialsTile|face\?:/);
    expect(read("components/ui/staff-avatar.tsx")).not.toMatch(LETTERS);
    for (const f of [...walk("app"), ...walk("components")])
      expect(read(f), f).not.toMatch(/face="initials"|\bInitialsTile\b/);
  });

  it("letters stay only for things that are not one person, from the shared rule", () => {
    // The academy crest: one letter of initialsOf (@academorix/ui/names), never charAt(0).
    const crest = read("components/brand/crest.tsx");
    expect(crest).toMatch(/import \{ initialsOf \} from "@academorix\/ui\/names";/);
    expect(crest).not.toMatch(/charAt\(0\)/);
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
  "components/brand/crest.tsx": "the academy's crest",
};

/** Not read by the scan, on purpose (`@academorix/ui/names` header, ui.md "Avatars"). */
const NOT_SCANNED: Record<string, string> = {
  "components/studio/": "Coach Studio's board tokens: a shirt number or the token's own label",
  "components/ui/role-avatar.tsx": "the lettered tile for a team; a person is PersonAvatar (above)",
  "components/coach/team-detail.tsx": 'a short name in text ("Omar H."), not a picture',
};

describe("no screen draws a person's letters, in any spelling", () => {
  const files = [...walk("app"), ...walk("components"), ...walk("lib")].filter(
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
});

describe("the bundled cast heads", () => {
  const web = join(app, "..", "web", "public", "cast");
  const bundled = join(app, "assets", "cast");

  it("one per CAST_IDS, byte-equal to the landing's, each in the require table", () => {
    const files = readdirSync(bundled).filter((f) => f.endsWith(".webp"));
    expect(files.sort()).toEqual(CAST_IDS.map((id) => `${id}.webp`).sort());
    for (const f of files)
      expect(readFileSync(join(bundled, f)).equals(readFileSync(join(web, f))), f).toBe(true);
    const table = read("components/ui/cast-heads.ts");
    for (const id of CAST_IDS)
      expect(table).toContain(`"${id}": require("@/assets/cast/${id}.webp")`);
  });

  it("the default is picked from the public id, the same on every call", () => {
    expect(CAST_IDS).toContain(defaultCastId("ath_000001"));
    expect(defaultCastId("usr_42")).toBe(defaultCastId("usr_42"));
  });
});
