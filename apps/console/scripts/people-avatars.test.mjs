#!/usr/bin/env node
/*
 * A person never gets an initials tile (CTO, 27 Nov 2026; docs/standards/ui.md "J PersonAvatar").
 * Source guard over the console's people lists: each draws a person through `PersonAvatar`
 * (`@academorix/ui/web`) or `StaffAvatar` (which draws PersonAvatar itself), and none draws the
 * lettered tile (`initials=`, `initialsOf(`, `InitialsAvatar`, a bare `RoleAvatar`). The cast heads
 * PersonAvatar draws from `/cast` are the landing's own files, byte for byte. Pure: reads files only.
 *
 *   node --test scripts/people-avatars.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
