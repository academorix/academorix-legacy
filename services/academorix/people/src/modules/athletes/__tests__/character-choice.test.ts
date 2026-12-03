/**
 * @file character-choice.test.ts
 * @description The console athlete record's character line (ACA-3346, character-choice.function.ts):
 * nothing while no character is chosen (the default cast character shows), the guardian or the
 * athlete who chose it by people's own records, and no name or date where none was recorded.
 * Runtime: plain Vitest (no Encore, no database).
 */
import { AVATAR_CHARACTERS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  characterChoiceOf,
  type CharacterChoiceAthlete,
} from "../functions/character-choice.function";

const CHARACTER = AVATAR_CHARACTERS[0];
const GUARDIAN = "usr_guardian";
const SELF = "usr_athlete";
const AT = new Date("2026-11-12T09:30:00.000Z");

const athlete = (over: Partial<CharacterChoiceAthlete> = {}): CharacterChoiceAthlete => ({
  firstName: "Zayd",
  lastName: "Haddad",
  avatar: { character: CHARACTER },
  userId: SELF,
  avatarChosenByUserId: GUARDIAN,
  avatarChosenAt: AT,
  ...over,
});

const guardians = new Map([[GUARDIAN, { firstName: "Fatima", lastName: "Haddad" }]]);

describe("characterChoiceOf", () => {
  it("is null with no avatar: the default character shows", () => {
    expect(characterChoiceOf(athlete({ avatar: null }), guardians)).toBeNull();
  });

  it("is null for an avatar without a library character", () => {
    expect(characterChoiceOf(athlete({ avatar: { skin: "tone-1" } }), guardians)).toBeNull();
    expect(
      characterChoiceOf(athlete({ avatar: { character: "not-a-character" } }), guardians),
    ).toBeNull();
  });

  it("names the guardian who chose it, with the date", () => {
    expect(characterChoiceOf(athlete(), guardians)).toEqual({
      byName: "Fatima Haddad",
      at: AT.toISOString(),
    });
  });

  it("names the athlete when they chose it themself", () => {
    expect(characterChoiceOf(athlete({ avatarChosenByUserId: SELF }), guardians)).toEqual({
      byName: "Zayd Haddad",
      at: AT.toISOString(),
    });
  });

  it("gives no name for a chooser people no longer holds", () => {
    expect(characterChoiceOf(athlete({ avatarChosenByUserId: "usr_gone" }), guardians)).toEqual({
      byName: null,
      at: AT.toISOString(),
    });
  });

  it("gives neither name nor date for a choice saved before it was recorded", () => {
    expect(
      characterChoiceOf(athlete({ avatarChosenByUserId: null, avatarChosenAt: null }), guardians),
    ).toEqual({ byName: null, at: null });
  });

  it("never reads the athlete's own login as a guardian", () => {
    const noLogin = athlete({ userId: null, avatarChosenByUserId: SELF });
    expect(characterChoiceOf(noLogin, guardians)).toEqual({ byName: null, at: AT.toISOString() });
  });
});
