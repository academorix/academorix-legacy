/**
 * @file character-choice.function.ts
 * @description Who chose an athlete's character and when, as the console athlete record shows it
 * (ACA-3346, board AthleteCharactersConsole: "Character chosen by <guardian>, <date>").
 *
 * Purpose: one pure answer for `getAthlete`'s `characterChoice`, pinned by
 * __tests__/character-choice.test.ts.
 * Boundary: pure; reads only what the caller already loaded. The chooser is always one of the
 * athlete's guardians or the athlete themself (`saveAthleteAvatar` refuses anyone else), so the name
 * comes from people's own guardian record or the athlete, never from a copy stored with the choice.
 */
import { readAvatarConfig } from "@academorix/domain";

import type { AthleteCharacterChoiceWire } from "../../people/functions/wire.function";

/** The athlete fields the answer reads. */
export interface CharacterChoiceAthlete {
  firstName: string;
  lastName: string;
  avatar: unknown;
  /** The athlete's own login, for a choice they saved themself. */
  userId?: string | null;
  avatarChosenByUserId?: string | null;
  avatarChosenAt?: Date | null;
}

/** A guardian record as the bundle holds it (keyed by user id). */
export interface CharacterChoiceGuardian {
  firstName: string;
  lastName: string;
}

/**
 * The record's character line.
 *
 * @param athlete - The athlete, with the stored choice and who saved it.
 * @param guardianByUserId - The athlete's guardian records by user id (people's bundle).
 * @returns Null while no character is chosen (the default cast character shows); otherwise who
 *   chose it and when. `byName` is null when the chooser is no longer known (a choice saved before
 *   step 34, or a guardian record that is gone); `at` is null for a choice saved before step 34.
 */
export function characterChoiceOf(
  athlete: CharacterChoiceAthlete,
  guardianByUserId: ReadonlyMap<string, CharacterChoiceGuardian>,
): AthleteCharacterChoiceWire | null {
  if (!readAvatarConfig(athlete.avatar)?.character) return null;
  const by = athlete.avatarChosenByUserId;
  const at = athlete.avatarChosenAt ? athlete.avatarChosenAt.toISOString() : null;
  if (!by) return { byName: null, at };
  if (athlete.userId && by === athlete.userId)
    return { byName: `${athlete.firstName} ${athlete.lastName}`.trim(), at };
  const g = guardianByUserId.get(by);
  return { byName: g ? `${g.firstName} ${g.lastName}`.trim() || null : null, at };
}
