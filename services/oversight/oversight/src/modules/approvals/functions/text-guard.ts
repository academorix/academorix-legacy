/*
 * WORDS NEVER HOLD A PERSON (ACA-1539). The words a requester or an approver writes on an approval (a note,
 * a reason) are refused when they name someone a screen could not show: a reference to a child, an email
 * address, a number that could identify someone, a date of birth. A name cannot be recognised by a rule:
 * the field's hint and the writer's duty stay.
 *
 * This is the contract package's own rule (`@academorix/oversight-api/privacy`, `person-in-text.ts`),
 * copied because services do not import that package (the planner service keeps the same copy);
 * `approvals.test.ts` runs both over the same texts, so a drift fails there. Pure and dependency free.
 */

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
 * What is recognised as a person in a note: a reference to a child, an email address, a number that could
 * identify someone (six digits or more across spaces, hyphens, dots, slashes and brackets, in any script) or
 * a date of birth (the words, or a numeric date after a birth word).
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
