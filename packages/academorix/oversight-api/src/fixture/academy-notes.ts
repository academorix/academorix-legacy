import type { AcademyActivity } from "../contracts/academies";
import { ApiError } from "../core/errors";
import { holdsAPerson, refuseAPerson as pureRefuseAPerson } from "../privacy";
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
 * Free text that holds a person is refused on its field with the reason `person_in_text`
 * (`../privacy`, the rule the service shares); here it is raised as the fixture's `ApiError`.
 */
export function refuseAPerson(field: string, text: string | undefined | null): void {
  pureRefuseAPerson(field, text, (r) => {
    throw new ApiError(r.code, r.message, [...r.fields], r.reason);
  });
}

export { holdsAPerson };
