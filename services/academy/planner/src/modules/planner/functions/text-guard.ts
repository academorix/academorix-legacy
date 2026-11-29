/*
 * WORDS NEVER HOLD A PERSON. The few words a plan keeps in its own words (the plan's name, an option's label, a
 * space's name, the source of the academy's figures, a waiting-list group, the period) are refused when they name
 * someone a plan could not show: a reference to a child or an athlete, an e-mail address, a link, a number that could
 * identify someone (a phone or an identity number) or a date of birth. A plan holds places, sizes, assumptions and
 * totals (PLANNER-BRIEF rule 7).
 *
 * A name cannot be recognised by a rule: the field's hint and the writer's duty stay. Pure and dependency-free, the
 * same approach as Oversight's `holdsAPerson` (`@academorix/oversight-api/privacy`, a package services do not import).
 * Facilities has no such guard: its hire contact details are personal data it stores on purpose and classifies.
 */

/** Words that say a date that follows is a person's birth. */
const BIRTH_WORD = String.raw`(?:born|dob|date\s+of\s+birth|birth\s*date|birthday|مولود[ةه]?|تاريخ\s+(?:ال)?(?:ميلاد|مولد)|ولد[تا]?)`;
/** A day-month-year or year-month-day written in digits (Latin digits: the text is normalised first). */
const NUMERIC_DATE = String.raw`(?:(?:0?[1-9]|[12]\d|3[01])[./\-](?:0?[1-9]|1[0-2])[./\-](?:19|20)?\d\d|(?:19|20)\d\d[./\-](?:0?[1-9]|1[0-2])[./\-](?:0?[1-9]|[12]\d|3[01]))`;

/** What names a person or gives a way to reach one, whatever is around it. */
const PERSON_AS_WRITTEN = [
  // an athlete reference as the Oversight contract writes it, and any public id of ours (`ath_…`, `per_…`, `usr_…`)
  /\bATH-/i,
  /\b[a-z]{2,4}_[0-9a-hjkmnp-tv-z]{26}\b/i,
  // an e-mail address, a link, a messaging handle
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /\b(?:https?:\/\/|www\.)\S+/i,
  /(?:^|\s)@[\p{L}\d_.]{3,}/u,
  // the words of a birth
  /\b(?:date of birth|born on|dob)\b/i,
];

/** Parts of a plan's wording that are not a person: removed before the digits are counted. */
const NOT_A_PERSON = [
  // A date outside a birth context: 2026-11-20, 20/11/2026.
  new RegExp(`(?<!\\d)${NUMERIC_DATE}(?![\\d])`, "g"),
  // A season or a year: 2026, 2026 2027, 2026-2027, 2026/27.
  /(?<!\d)(?:19|20)\d\d(?:\s*[/\-–]\s*(?:(?:19|20)\d\d|\d\d)|(?:\s+(?:19|20)\d\d)+)?(?!\d)/g,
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
 * Whether the wording holds a person: a reference to a child or an athlete, an e-mail address, a link, a number that
 * could identify someone (six digits or more across spaces, hyphens, dots, slashes and brackets, in any script: a
 * phone or an identity number) or a date of birth (the words, or a numeric date after a birth word). A year, a season
 * (2026 2027), a date outside a birth context and a run of ages (12 13 14) are not a person.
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
