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

/** Words that say a date or a name that follows is a person's birth. */
const BIRTH_WORD = String.raw`(?:born|dob|date\s+of\s+birth|birth\s*date|birthday|مولود[ةه]?|تاريخ\s+(?:ال)?(?:ميلاد|مولد)|ولد[تا]?)`;
/** A day-month-year or year-month-day written in digits (Latin digits: the text is normalised first). */
const NUMERIC_DATE = String.raw`(?:(?:0?[1-9]|[12]\d|3[01])[./\-](?:0?[1-9]|1[0-2])[./\-](?:19|20)?\d\d|(?:19|20)\d\d[./\-](?:0?[1-9]|1[0-2])[./\-](?:0?[1-9]|[12]\d|3[01]))`;

/** What names a person whatever is around it. */
const PERSON_AS_WRITTEN = [
  /\bATH-/i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /\b(?:date of birth|born on|dob)\b/i,
];

/** Parts of a record this app writes that are not a person: stripped before the digits are counted. */
const NOT_A_PERSON = [
  // A record code as the contract carries it: `CC-2026-027`, `REQ-2026-0115`, `SP-AUH-2024-0618`, `C-2026-014`.
  /(?<![\p{L}\d-])[A-Z]{1,6}(?:-(?:[A-Z][A-Z0-9]{1,5}|20\d\d))*-\d{3,6}(?![\p{L}\d-])/gu,
  // A date outside a birth context: 2026-11-20, 20/11/2026.
  new RegExp(`(?<!\\d)${NUMERIC_DATE}(?![\\d])`, "g"),
  // A season: 2024 2025, 2024-2025, 2024/25.
  /(?<!\d)(?:19|20)\d\d(?:\s*[/\-–]\s*(?:(?:19|20)\d\d|\d\d)|(?:\s+(?:19|20)\d\d)+)(?!\d)/g,
];

/** The value of any Unicode decimal digit, so every script is counted the same way. */
function latinDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (ch) => {
    let start = ch.codePointAt(0)!;
    const at = start;
    while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start -= 1;
    return String((at - start) % 10);
  });
}

/** "12 13 14 15 16 17": three or more small numbers counting up by one are ages or places, not a phone. */
function withoutCountingRuns(text: string): string {
  return text.replace(/(?<!\d)\d{1,2}(?: \d{1,2}){2,}(?!\d)/g, (run) => {
    const n = run.split(" ").map(Number);
    return n.every((x, i) => i === 0 || x === n[i - 1]! + 1) ? " " : run;
  });
}

/**
 * What the server recognises as a person in a note: a reference to a child, an email address, a
 * number that could identify someone (six digits or more across spaces, hyphens, dots, slashes and
 * brackets, in any script: a phone or an identity number) or a date of birth (the words, or a
 * numeric date after a birth word). The records this app writes (`CC-2026-027`, `REQ-2026-0115`),
 * a date outside a birth context (2026-11-20), a season (2024 2025) and a run of ages (12 13 14) are
 * not a person. A name cannot be recognised: the field's hint and the official's duty stay.
 */
export function holdsAPerson(text: string): boolean {
  if (PERSON_AS_WRITTEN.some((re) => re.test(text))) return true;
  const latin = latinDigits(text);
  if (new RegExp(`${BIRTH_WORD}[^\\d]{0,24}${NUMERIC_DATE}`, "iu").test(latin)) return true;
  let rest = latin;
  for (const re of NOT_A_PERSON) rest = rest.replace(re, " ");
  rest = withoutCountingRuns(rest);
  return /\d(?:[\s()./-]{0,2}\d){5,}/.test(rest);
}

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
