import type { FindingSeverity, IntegrityLine, ItemAnswer } from "@academorix/oversight-api";
import { checkItemAnswer, severityRaises } from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

import type { OutboxDraft, OutboxItem } from "../outbox/types";
import { jsonObjectOf, type JournalDraft } from "./journal";
import { answersOnPhone, type Receipt, type VisitWork } from "./work";

/*
 * WHAT THE INSPECTOR DOES ON A VISIT (M2, ACA-1329), checked on the phone before anything is kept:
 * arriving (`startVisit`), answering an item by its type (`submitItemAnswer`), recording the finding
 * of an item that is not met (`recordFinding`), a quick note (`saveQuickNote`) and the close
 * (`closeVisit`). Each plan is a journal row and the outbox draft that carries it, on the visit's own
 * record key, so the visit's writes reach the server one after another in the order they were made.
 *
 * The checks are the contract's (the answer rules, the raise-only severity, the person check of
 * every text); the server runs them again and its answer stands. A refusal here is a word for the
 * screen (`ActionProblem`), never an English sentence.
 *
 * Pure: runs in node (lib/inspect/inspect.test.ts).
 */

export const QUICK_NOTE_MAX = 500;
export const ANSWER_NOTE_MAX = 2000;
export const REASON_MAX = 300;
export const FINDING_MAX = 500;
export const DECLARATION_MAX = 300;

export type ActionProblem =
  | "no_pack"
  | "not_started"
  | "already_started"
  | "closed"
  | "not_on_phone"
  | "unknown_item"
  | "answer_invalid"
  | "reason_needed"
  | "names_person"
  | "too_long"
  | "empty"
  | "below_pack"
  | "not_met_only"
  | "close_blocked"
  | "receipt_needed"
  | "integrity_needed";

export interface PlannedAction {
  journal: JournalDraft;
  draft: OutboxDraft;
}

export type ActionCheck =
  | { ok: true; planned: PlannedAction }
  | { ok: false; problem: ActionProblem; field?: string };

export const visitRecordKey = (inspectionId: string): string => `visit:${inspectionId}`;

const refuse = (problem: ActionProblem, field?: string): ActionCheck =>
  field === undefined ? { ok: false, problem } : { ok: false, problem, field };

/** A text a person typed: trimmed, within its length, naming no one. */
export function textProblem(
  value: string,
  max: number,
  options: { required: boolean },
): ActionProblem | null {
  const t = value.trim();
  if (!t) return options.required ? "empty" : null;
  if (t.length > max) return "too_long";
  if (holdsAPerson(t)) return "names_person";
  return null;
}

function plan(
  work: VisitWork,
  journal: JournalDraft,
  call: string,
  input: Record<string, unknown>,
): ActionCheck {
  return {
    ok: true,
    planned: {
      journal,
      draft: {
        recordKey: visitRecordKey(work.inspectionId),
        call,
        input: jsonObjectOf({ inspectionId: work.inspectionId, ...input }),
      },
    },
  };
}

/** Arriving at the place. The proof of place travels as the visit's stamp when the authority asks one. */
export function planStart(work: VisitWork): ActionCheck {
  if (!work.pack) return refuse("no_pack");
  if (work.closed) return refuse("closed");
  if (work.started) return refuse("already_started");
  return plan(work, { kind: "start", itemKey: null, body: {} }, "startVisit", {});
}

const open = (work: VisitWork): ActionProblem | null => {
  if (!work.pack) return "no_pack";
  if (work.closed) return "closed";
  if (!work.started) return "not_started";
  return null;
};

export interface AnswerDraft {
  itemKey: string;
  value: ItemAnswer;
  note?: string;
}

export interface AnswerContextOnPhone {
  /** The visit's day, for a date answer. */
  today: string;
  capturedAt: string;
}

export function planAnswer(
  work: VisitWork,
  answer: AnswerDraft,
  context: AnswerContextOnPhone,
): ActionCheck {
  const closedOrNot = open(work);
  if (closedOrNot) return refuse(closedOrNot);
  const w = work.items.find((x) => x.item.key === answer.itemKey);
  if (!w) return refuse("unknown_item");
  if (!answersOnPhone(w.item)) return refuse("not_on_phone");
  const value = answer.value;
  // The words a person typed are checked first, so the screen can say which field to change.
  if (value.kind === "outcome") {
    const needsReason = value.answer === "not_seen" || value.answer === "not_applicable";
    const reason = value.reason ?? "";
    const problem = textProblem(reason, REASON_MAX, { required: needsReason });
    if (problem) return refuse(problem === "empty" ? "reason_needed" : problem, "reason");
  }
  if (value.kind === "text" || value.kind === "note") {
    const problem = textProblem(value.text, ANSWER_NOTE_MAX, { required: true });
    if (problem) return refuse(problem, "value");
  }
  if (value.kind === "on_file" && value.state === "disputed") {
    const problem = textProblem(value.reason ?? "", REASON_MAX, { required: true });
    if (problem) return refuse(problem === "empty" ? "reason_needed" : problem, "reason");
  }
  const note = answer.note?.trim() ?? "";
  const noteProblem = textProblem(note, ANSWER_NOTE_MAX, { required: false });
  if (noteProblem) return refuse(noteProblem, "note");
  const check = checkItemAnswer(w.item, value, { today: context.today });
  if (!check.ok) return refuse("answer_invalid", "value");
  const body = jsonObjectOf({ value, ...(note ? { note } : {}), outcome: check.outcome });
  return plan(work, { kind: "answer", itemKey: w.item.key, body }, "submitItemAnswer", {
    itemKey: w.item.key,
    packVersionId: work.pack!.packRef.packVersionId,
    value,
    ...(note ? { note } : {}),
    // `seq` is the journal row's number, set when the row is kept (`performAction`).
    capturedAt: context.capturedAt,
  });
}

export interface FindingDraft {
  itemKey: string;
  what: string;
  severity: FindingSeverity;
  fixedWhileThere: boolean;
  academyTold: boolean;
}

/** The finding of an item answered "not met": the pack's severity, which the inspector may only raise. */
export function planFinding(work: VisitWork, finding: FindingDraft): ActionCheck {
  const closedOrNot = open(work);
  if (closedOrNot) return refuse(closedOrNot);
  const w = work.items.find((x) => x.item.key === finding.itemKey);
  if (!w) return refuse("unknown_item");
  if (w.answer?.outcome !== "not_met") return refuse("not_met_only");
  const what = finding.what.trim();
  const problem = textProblem(what, FINDING_MAX, { required: true });
  if (problem) return refuse(problem, "what");
  if (!severityRaises(w.item.severity, finding.severity)) return refuse("below_pack", "severity");
  const raised = finding.severity !== w.item.severity;
  const body = jsonObjectOf({
    what,
    severity: finding.severity,
    fixedWhileThere: finding.fixedWhileThere,
    academyTold: finding.academyTold,
  });
  return plan(work, { kind: "finding", itemKey: w.item.key, body }, "recordFinding", {
    itemId: w.item.key,
    packVersionId: work.pack!.packRef.packVersionId,
    // With the pack named the server holds the severity to the pack's: only a raise is sent.
    ...(raised ? { severity: finding.severity } : {}),
    what,
    fixedWhileThere: finding.fixedWhileThere,
    academyTold: finding.academyTold,
  });
}

/** A few words on the visit's record without opening an item. */
export function planNote(work: VisitWork, text: string): ActionCheck {
  if (!work.visit && !work.pack) return refuse("no_pack");
  const t = text.trim();
  const problem = textProblem(t, QUICK_NOTE_MAX, { required: true });
  if (problem) return refuse(problem, "text");
  return plan(work, { kind: "note", itemKey: null, body: { text: t } }, "saveQuickNote", {
    text: t,
  });
}

export interface CloseDraft {
  receipt: Receipt;
  integrity: IntegrityLine;
}

/** The close: every item answered, every "not met" with its finding and evidence, the integrity line. */
export function planClose(work: VisitWork, close: CloseDraft): ActionCheck {
  const closedOrNot = open(work);
  if (closedOrNot) return refuse(closedOrNot);
  if (!work.canClose) return refuse("close_blocked");
  let integrity: IntegrityLine = { offered: "none" };
  if (close.integrity.offered === "declared") {
    const declaration = close.integrity.declaration?.trim() ?? "";
    const problem = textProblem(declaration, DECLARATION_MAX, { required: true });
    if (problem) return refuse(problem === "empty" ? "integrity_needed" : problem, "integrity");
    integrity = { offered: "declared", declaration };
  }
  const body = jsonObjectOf({ receipt: close.receipt, integrity });
  return plan(work, { kind: "close", itemKey: null, body }, "closeVisit", {
    receipt: close.receipt,
    integrity,
  });
}

/* ------------------------------------------------------------------ the outbox screen's words */

export type ChangeKind = "start" | "answer" | "finding" | "note" | "close" | "other";

export interface ChangeSubject {
  kind: ChangeKind;
  inspectionId: string | null;
  itemKey: string | null;
}

const CALL_KIND: Readonly<Record<string, ChangeKind>> = {
  startVisit: "start",
  submitItemAnswer: "answer",
  answerChecklistItem: "answer",
  recordFinding: "finding",
  saveQuickNote: "note",
  closeVisit: "close",
};

/** What an outbox item is about, for its row: never its input's words. */
export function changeSubjectOf(item: Pick<OutboxItem, "call" | "input">): ChangeSubject {
  const kind = CALL_KIND[item.call] ?? "other";
  const { inspectionId, itemKey, itemId } = item.input;
  const key = typeof itemKey === "string" ? itemKey : typeof itemId === "string" ? itemId : null;
  return {
    kind,
    inspectionId: typeof inspectionId === "string" ? inspectionId : null,
    itemKey: kind === "answer" || kind === "finding" ? key : null,
  };
}
