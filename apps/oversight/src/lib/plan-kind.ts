import type { ClockTime, NoticeRule } from "@academorix/oversight-api";

/*
 * What a kind of visit asks of the planner, read from its rule (`VISIT_KIND_RULES`, the one place "announced or
 * not" is decided) and from what the academy has (open findings, a measure in force). Pure: the rule is passed
 * in, so the same function serves the sheet and its test. The server decides; this only says what to ask.
 */

/** The part of a kind's rule that decides what is asked. */
export interface KindRuleLike {
  notice: NoticeRule;
  noticeWorkingDays: number | null;
  fromOpenFindings: boolean;
}

export interface KindAsks {
  /**
   * `told`: the academy is always told before; `not_told`: never; `choose`: the planner says (a measure in force).
   */
  announce: "told" | "not_told" | "choose";
  /** Working days of notice an announced visit gives; `null` when the kind sets none. */
  days: number | null;
  /** The visit is built from the academy's open findings (a follow-up). */
  rechecks: boolean;
}

export function kindAsks(rule: KindRuleLike): KindAsks {
  return {
    announce:
      rule.notice === "announced" ? "told" : rule.notice === "unannounced" ? "not_told" : "choose",
    days: rule.noticeWorkingDays,
    rechecks: rule.fromOpenFindings,
  };
}

/** What is sent for the notice: nothing unless the planner chooses (the server refuses a choice for a fixed kind). */
export function noticeToSend(
  asks: KindAsks,
  choice: "announced" | "unannounced",
): "announced" | "unannounced" | undefined {
  return asks.announce === "choose" ? choice : undefined;
}

/** Whether the academy is told, as the sheet shows it before the press. */
export function academyIsTold(asks: KindAsks, choice: "announced" | "unannounced"): boolean {
  return asks.announce === "told" || (asks.announce === "choose" && choice === "announced");
}

export type KindNote = "no_open_findings" | "no_measure";

/**
 * What the planner should know about the choice, a note and never a refusal: a follow-up with nothing open
 * has nothing to re-check; a visit for a measure in force at an academy with none checks nothing.
 */
export function kindNotes(
  kind: string,
  asks: KindAsks,
  academy: { openFindings: number; measureInForce: boolean },
): KindNote[] {
  const notes: KindNote[] = [];
  if (asks.rechecks && academy.openFindings === 0) notes.push("no_open_findings");
  if (kind === "measure_in_force" && !academy.measureInForce) notes.push("no_measure");
  return notes;
}

/** Minutes of the day of a "HH:MM" time. */
export const minutesOfDay = (time: ClockTime): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
