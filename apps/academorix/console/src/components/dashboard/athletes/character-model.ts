// Academorix file contract:
// Purpose: the athlete record's character line (ACA-3346, board AthleteCharactersConsole): "Character chosen by <name>, <date>", the family fallback, or "No character yet".
// Boundary: pure; the server says who chose it and when (`characterChoice`), the console only words it. Nobody's permission is worked out here.
// Runtime: node --test

/** The server's answer (`AdminAthleteDetail.characterChoice`). */
export interface CharacterChoice {
  byName: string | null;
  at: string | null;
}

/** The catalogue keys of the line (people namespace, read by their dotted keys). */
export type CharacterLineKey =
  | "console.people.athleteCharacter.chosenBy"
  | "console.people.athleteCharacter.chosenByFamily"
  | "console.people.athleteCharacter.chosenByFamilyOn"
  | "console.people.athleteCharacter.noneYet";

/** One line: the key and what it fills in. `date` is the ISO day, formatted by the caller. */
export interface CharacterLine {
  key: CharacterLineKey;
  vars: { name?: string; date?: string };
}

/**
 * The record's character line.
 *
 * @param choice - The server's `characterChoice`; null while no character is chosen.
 * @returns "No character yet" for null; the chooser's name and day where the server knows them;
 *   "chosen by the family" (with the day where known) where it no longer knows the name.
 */
export function characterLine(choice: CharacterChoice | null): CharacterLine {
  if (!choice) return { key: "console.people.athleteCharacter.noneYet", vars: {} };
  const date = choice.at ? choice.at.slice(0, 10) : null;
  if (choice.byName && date)
    return { key: "console.people.athleteCharacter.chosenBy", vars: { name: choice.byName, date } };
  if (date) return { key: "console.people.athleteCharacter.chosenByFamilyOn", vars: { date } };
  return { key: "console.people.athleteCharacter.chosenByFamily", vars: {} };
}

/** Who may change a child's character, as the record's note lists it (the server enforces it). */
export const CHARACTER_CHANGERS = [
  { who: "console.people.athleteCharacter.whoGuardians", canChange: true },
  { who: "console.people.athleteCharacter.whoAthlete", canChange: true },
  { who: "console.people.athleteCharacter.whoCoaches", canChange: false },
  { who: "console.people.athleteCharacter.whoStaff", canChange: false },
  { who: "console.people.athleteCharacter.whoOwners", canChange: false },
] as const;
