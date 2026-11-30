/*
 * Pure rules for the safeguarding, consent and access screens (R1-57). No React, no fetching:
 * the server decides who sees what and what runs; this file only turns what it returned into
 * the words and the cost levels the screens use.
 */

export type CaseStatus = "new" | "triage" | "investigating" | "referred" | "closed";
export type ActionCostLevel = "free" | "reversible" | "people" | "irreversible";

/**
 * What moving a case to `to` costs. Referring tells an outside agency (people). Closing ends the
 * work and tells the readers (people). Both can be put back (a closed case can reopen), so
 * neither is irreversible; every other move is reversible.
 */
export function transitionCost(to: CaseStatus): ActionCostLevel {
  return to === "referred" || to === "closed" ? "people" : "reversible";
}

/** Evidence is sealed and append-only: once attached it can never be removed. */
export const EVIDENCE_COST: ActionCostLevel = "irreversible";

/** Withdrawing a consent reaches people (coaches, media, the family) at once. */
export const CONSENT_WITHDRAW_COST: ActionCostLevel = "people";

/**
 * The name to show for a case, or null when the server returned none for this reader. The list
 * and the record then lead with the reference; a name is never guessed or filled in.
 */
export function caseSubject(row: { athleteName?: string | null }): string | null {
  const name = row.athleteName?.trim();
  return name ? name : null;
}

/** The text the hold dialog asks to be typed: the reference (it is always present and never a child's name). */
export function caseTypedName(row: { reference: string }): string {
  return row.reference;
}

export interface CaseNote {
  at: string;
  by: string;
  byName: string;
  text: string;
  status: CaseStatus | null;
}

export interface CaseTimelineRow {
  id: string;
  at: string;
  /** `changes` for a status move, `notes` for a note. */
  kind: "notes" | "changes";
  userId: string;
  byName: string;
  text: string;
  status: CaseStatus | null;
}

/** The case's notes as timeline rows. Stable ids from the position, so a re-read does not remount them. */
export function caseTimelineRows(notes: readonly CaseNote[]): CaseTimelineRow[] {
  return notes.map((n, i) => ({
    id: `${n.at}#${i}`,
    at: n.at,
    kind: n.status ? "changes" : "notes",
    userId: n.by,
    byName: n.byName,
    text: n.text,
    status: n.status,
  }));
}

export type ConsentWord = "granted" | "askAgain" | "withdrawn" | "notGiven";

/**
 * Consent is opt-in: no decision is "not given". A decision that is no longer granted but has a
 * date was withdrawn. A yes given to an older wording (`askAgain`, ACA-2125) is not in force: the
 * feature is paused until the person answers again, so staff see "Ask again", never "Granted".
 */
export function consentWord(s: {
  granted: boolean;
  at: string | null;
  askAgain?: boolean;
}): ConsentWord {
  if (s.granted) return s.askAgain ? "askAgain" : "granted";
  return s.at ? "withdrawn" : "notGiven";
}

/** The consent is in force: a yes to the current wording (an ask-again yes is not). */
export function consentInForce(s: { granted: boolean; askAgain?: boolean }): boolean {
  return s.granted && !s.askAgain;
}

/** The purposes an athlete's consents can be withdrawn for: only those currently granted. */
export function withdrawableKinds<K extends string>(
  current: Readonly<Record<K, { granted: boolean }>>,
  kinds: readonly K[],
): K[] {
  return kinds.filter((k) => current[k].granted);
}

/** A reason sentence for the access log's reason cell: empty is shown as "no reason recorded". */
export function reasonOrNone(reason: string | null | undefined): string | null {
  const r = reason?.trim();
  return r ? r : null;
}
