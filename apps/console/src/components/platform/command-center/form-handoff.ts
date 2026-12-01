/*
 * K1 (ACA-703): the command center's hand-off to a create form. "New athlete: “Sara Ali”" puts the
 * typed words here, in memory and never in the address (ui.md 5g.3: addresses carry ids only), and
 * opens the form; the form reads them once when it opens, starts from them and forgets them.
 * Nothing is saved until the person finishes the form. Pure: one slot per form, like the
 * announcement hand-off (notifications/announcement-handoff.ts).
 */

/** How long a hand-off waits for its form to open. */
export const FORM_HANDOFF_KEEP_MS = 60_000;

/** The longest name a hand-off carries (the forms' own rules still apply). */
export const HANDOFF_NAME_MAX = 80;

export interface AthleteNamePrefill {
  firstName: string;
  lastName: string;
}

export interface TeamNamePrefill {
  name: string;
}

let athlete: { prefill: AthleteNamePrefill; at: number } | null = null;
let team: { prefill: TeamNamePrefill; at: number } | null = null;

/** Typed words as a name: spaces folded, at most HANDOFF_NAME_MAX characters. */
export function cleanName(text: string): string {
  return text.trim().split(/\s+/).join(" ").slice(0, HANDOFF_NAME_MAX).trim();
}

/** "Sara Al Ali" → first "Sara", last "Al Ali"; one word is a first name only. */
export function splitName(text: string): AthleteNamePrefill {
  const name = cleanName(text);
  const space = name.indexOf(" ");
  return space < 0
    ? { firstName: name, lastName: "" }
    : { firstName: name.slice(0, space), lastName: name.slice(space + 1) };
}

/** "New athlete": these words are for the registration form that opens next. */
export function handOffAthleteName(text: string, now = Date.now()): void {
  const prefill = splitName(text);
  athlete = prefill.firstName ? { prefill, at: now } : null;
}

/** The athlete name handed over in the last minute, or null (never consumed here). */
export function peekAthleteNameHandOff(now = Date.now()): AthleteNamePrefill | null {
  return athlete && now - athlete.at <= FORM_HANDOFF_KEEP_MS ? athlete.prefill : null;
}

/** Forget the athlete name (the form took it). */
export function clearAthleteNameHandOff(): void {
  athlete = null;
}

/** "New team": this name is for the team form that opens next. */
export function handOffTeamName(text: string, now = Date.now()): void {
  const name = cleanName(text);
  team = name ? { prefill: { name }, at: now } : null;
}

/** The team name handed over in the last minute, or null (never consumed here). */
export function peekTeamNameHandOff(now = Date.now()): TeamNamePrefill | null {
  return team && now - team.at <= FORM_HANDOFF_KEEP_MS ? team.prefill : null;
}

/** Forget the team name (the form took it). */
export function clearTeamNameHandOff(): void {
  team = null;
}
