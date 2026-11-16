import type { AcademyActivity } from "../contracts/academies";
import { ApiError } from "../core/errors";
import { LOCAL_NOW, type OfficialKey } from "./base";
import type { FixtureState } from "./runtime";
import type { World } from "./world";

/*
 * Notes for the authority's officials on an academy's activity (board CcAcademy, "Add a note for
 * officials"). They are kept in `FixtureState.academyNotes`, oldest first, and shown among the
 * academy's activity to every official who can open the page; the academy never sees them, and
 * "Reset demo data" clears them. A note is the official's own words: it never holds a child.
 */

/** A note as it is kept in storage. */
export interface StoredAcademyNote {
  id: string;
  /** The id of the academy it is on (a sample academy or one added in the demo). */
  academy: string;
  by: OfficialKey;
  /** Local instant of the sample world. */
  at: string;
  text: string;
}

export const NOTE_LENGTH = { min: 3, max: 500 } as const;

type Stored = Pick<FixtureState, "academyNotes">;

export const notesOf = (state: Stored, academyId: string): readonly StoredAcademyNote[] =>
  (state.academyNotes ?? []).filter((n) => n.academy === academyId);

/** One second after the last note, so new notes stay newest first. */
export function nextNoteInstant(state: Stored): string {
  const base = new Date(`${LOCAL_NOW}Z`).getTime();
  return new Date(base + ((state.academyNotes ?? []).length + 1) * 1000).toISOString().slice(0, 19);
}

/** The note as an entry of the academy's activity. */
export function noteActivity(world: World, n: StoredAcademyNote): AcademyActivity {
  return {
    id: n.id,
    kind: "official_note",
    at: world.at(n.at),
    params: {},
    by: world.officialRef(n.by),
    note: n.text,
  };
}

/**
 * What the server recognises as a person in a note: a reference to a child, an email address, a
 * number that could identify someone (six digits or more, in any script: Latin, Arabic-Indic or
 * Persian digits, a phone or an identity number) or a date of birth. A name cannot be recognised:
 * the field's hint and the official's duty stay.
 */
const PERSON = [
  /\bATH-/i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /\p{Nd}(?:[\s-]?\p{Nd}){5,}/u,
  /\b(?:date of birth|born on|dob)\b/i,
];

export const holdsAPerson = (text: string) => PERSON.some((re) => re.test(text));

/**
 * The answer to free text that holds a person, for EVERY field an official or an academy writes in
 * its own words (a note, a ground, a reason, a question, a description): `invalid_argument` on that
 * field with the reason `person_in_text`. Nothing is kept. Call it after the length is checked.
 */
export function refuseAPerson(field: string, text: string | undefined | null): void {
  if (!text || !holdsAPerson(text)) return;
  throw new ApiError(
    "invalid_argument",
    "Words never hold a person.",
    [
      {
        field,
        message:
          "Never write a child's name, a reference to a child or a number that identifies someone.",
      },
    ],
    "person_in_text",
  );
}
