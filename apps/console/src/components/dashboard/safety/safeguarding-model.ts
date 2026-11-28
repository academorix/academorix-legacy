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

/**
 * The consent is in force: a yes to the current wording (an ask-again yes is not), and not past the
 * end the server set on it (`graceUntil`: R4, CTO ruling 28 Nov, an unconfirmed legacy tick of any
 * kind but emergency treatment and medical sharing (R6) counts only through its grace, then as not
 * given; the server sets no end on those two).
 */
export function consentInForce(
  s: { granted: boolean; askAgain?: boolean; graceUntil?: string | null },
  now: Date = new Date(),
): boolean {
  if (!s.granted || s.askAgain) return false;
  return !s.graceUntil || now.getTime() < Date.parse(s.graceUntil);
}

/** ACA-2584: who stands behind a Consent Centre decision (`ConsentState.basis`). */
export type ConsentBasisWord = "person" | "paper" | "paper_legacy";

/**
 * ACA-2584 (CTO ruling, FIG-88): a yes in force reads "granted" ("Given by guardian") ONLY when the
 * person gave it (`basis: "person"`). A paper form staff put on file reads "paper" ("Paper form on
 * file"); a staff-recorded yes from before the ruling, migrated with no form, reads "paperLegacy".
 * A yes with no basis at all can't be attributed, so it reads "paperLegacy" too (fail closed: never
 * "Given by guardian"). Paper counts for the feature, but every screen shows it apart from the
 * guardian's own yes and never adds them together.
 */
export type ConsentStandingWord = ConsentWord | "paper" | "paperLegacy" | "unconfirmed" | "pending";

export function consentStandingWord(s: {
  granted: boolean;
  at: string | null;
  askAgain?: boolean;
  basis?: ConsentBasisWord;
  paperForm?: { unattributed?: boolean } | null;
  /** The form waiting for the guardian (safety), or whether there is one (people's summary). */
  pendingPaper?: { id: string } | boolean | null;
}): ConsentStandingWord {
  const word = consentWord(s);
  // R2: a paper form received after the guardian's own no: not a yes, waiting for the guardian.
  if (!s.granted && s.pendingPaper) return "pending";
  if (word !== "granted") return word;
  if (s.basis === "person") return "granted";
  if (s.basis === "paper") return "paper";
  // R4: a migrated tick nobody's name was recorded with: "Recorded by the academy, not confirmed".
  if (s.paperForm?.unattributed) return "unconfirmed";
  return "paperLegacy";
}

/**
 * The guardian (or the adult athlete) said YES themselves, so a paper form adds nothing: the
 * server answers `safety_consent_decided_by_guardian`. After their own no a form can still be put
 * on file, but it waits for the guardian to confirm it (CTO rule R2); no decision, or a paper one,
 * stays open.
 */
export function decidedByPerson(s: {
  granted: boolean;
  at: string | null;
  basis?: ConsentBasisWord;
}): boolean {
  return s.at !== null && s.granted && (s.basis ?? "person") === "person";
}

/** The paper form drawer's fields while they are filled in. */
export interface PaperFormDraft {
  kind: string | null;
  formTemplateId: string | null;
  formVersion: number | null;
  file: { id: string } | null;
  /** The staff attestation: unticked until the person ticks it. */
  attest: boolean;
}

/**
 * What is still missing before a paper form can be put on file: the consent (when the record has
 * more than one), the academy's consent form, the version signed, the scan and the attestation.
 */
export function paperFormProblems(
  d: PaperFormDraft,
  opts: { needsKind: boolean },
): Record<"kind" | "form" | "version" | "scan" | "attest", boolean> {
  return {
    kind: opts.needsKind && d.kind === null,
    form: d.formTemplateId === null,
    version: d.formVersion === null || !Number.isInteger(d.formVersion) || d.formVersion < 1,
    scan: d.file === null,
    attest: !d.attest,
  };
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
