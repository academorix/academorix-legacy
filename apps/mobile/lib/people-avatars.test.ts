/**
 * A person never gets an initials tile (CTO, 27 Nov 2026; docs/standards/ui.md "J PersonAvatar").
 * Source guard over the app's people lists: each draws a person through the kit's face (`Face`,
 * `Avatar`, `StaffAvatar`, `AuthorAvatar`) or `PersonAvatar` itself, all of which end in
 * `components/ui/person-avatar.tsx`; nothing in the app draws letters for a person. The bundled cast
 * heads are the landing's files, byte for byte, one per `CAST_IDS`. Pure: reads files only.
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
