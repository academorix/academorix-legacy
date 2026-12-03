/*
 * The athlete record's character line and staff note (ACA-3346, board AthleteCharactersConsole):
 * the line follows the server's `characterChoice` only, the who-can-change table lists the family
 * alone as able to change it, and the staff section offers no Edit control.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CHARACTER_CHANGERS, characterLine } from "../character-model.ts";

const staff = readFileSync(new URL("../character-staff.tsx", import.meta.url), "utf8");
const profile = readFileSync(new URL("../athlete-profile.tsx", import.meta.url), "utf8");

describe("character line", () => {
  it("says no character yet while none is chosen", () => {
    assert.deepEqual(characterLine(null), {
      key: "console.people.athleteCharacter.noneYet",
      vars: {},
    });
  });

  it("names who chose it and the day", () => {
    assert.deepEqual(characterLine({ byName: "Fatima Al Zaabi", at: "2026-11-12T09:30:00.000Z" }), {
      key: "console.people.athleteCharacter.chosenBy",
      vars: { name: "Fatima Al Zaabi", date: "2026-11-12" },
    });
  });

  it("falls back to the family where the server no longer knows the name", () => {
    assert.deepEqual(characterLine({ byName: null, at: "2026-11-12T09:30:00.000Z" }), {
      key: "console.people.athleteCharacter.chosenByFamilyOn",
      vars: { date: "2026-11-12" },
    });
    assert.deepEqual(characterLine({ byName: null, at: null }), {
      key: "console.people.athleteCharacter.chosenByFamily",
      vars: {},
    });
  });
});

describe("who can change the character", () => {
  it("is the child's guardians and the athlete only", () => {
    assert.deepEqual(
      CHARACTER_CHANGERS.filter((r) => r.canChange).map((r) => r.who),
      [
        "console.people.athleteCharacter.whoGuardians",
        "console.people.athleteCharacter.whoAthlete",
      ],
    );
    assert.equal(CHARACTER_CHANGERS.length, 5);
  });

  it("gives staff no way to pick: no avatar write, no picker in the staff section", () => {
    assert.doesNotMatch(staff, /useSaveAthleteAvatar|CharacterPicker|ChoiceCards/);
    assert.match(staff, /console\.athletes\.list\.messageGuardians/);
  });

  it("is shown on the record to members who do not pick", () => {
    assert.match(profile, /mayPick \? null : <AthleteCharacterStaff/);
    assert.match(profile, /characterLine\(d\.characterChoice\)/);
  });
});
