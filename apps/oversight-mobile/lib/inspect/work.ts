import {
  ITEM_ANSWER_TYPES,
  type ChecklistAnswer,
  type ChecklistSectionKey,
  type CloseMissing,
  type FindingSeverity,
  type IntegrityLine,
  type IsoDate,
  type ItemAnswer,
  type OnFileFact,
  type SyncVisit,
  type VisitPack,
  type VisitPackItem,
} from "@academorix/oversight-api";
import {
  checkItemAnswer,
  evidenceMissingFor,
  findingMissingFor,
} from "@academorix/oversight-api/checklist";

import type { OutboxItem } from "../outbox/types";
import type { JournalEntry } from "./journal";

/*
 * A VISIT AS THE PHONE SEES IT (M2, ACA-1329): the frozen pack the phone downloaded (`syncPull`,
 * kind `visit_pack`), the visit's row (kind `visit`) and the journal of what the inspector did here,
 * read together into one record the screens draw: arrived or not, each item's latest answer and
 * finding, the quick notes, what still blocks the close, and whether each action has reached the
 * server, waits on the phone, or was refused.
 *
 * - The outcome of an answer is derived by the contract's own pure rules
 *   (`@academorix/oversight-api/checklist`), the ones the server runs again: the phone and the server
 *   never disagree on what an answer means.
 * - Pictures are not taken on the phone yet: an item that asks for one shows it as missing, and the
 *   close waits for it, as the server's would.
 *
 * Pure: runs in node (lib/inspect/inspect.test.ts).
 */

/** Where an action stands: the server has it, it waits on the phone, or the server refused it. */
export type EntryState = "sent" | "waiting" | "failed";

/** The answer types the phone takes in this release; the others are answered on the web app. */
export const PHONE_ANSWER_TYPES = [
  "outcome",
  "yes_no",
  "choice",
  "multi_choice",
  "number",
  "count",
  "text",
  "note",
  "date",
  "on_file",
  "scan",
] as const satisfies readonly (typeof ITEM_ANSWER_TYPES)[number][];

export const answersOnPhone = (item: Pick<VisitPackItem, "type">): boolean =>
  PHONE_ANSWER_TYPES.some((t) => t === item.type);

export const SECTION_ORDER: readonly Exclude<ChecklistSectionKey, "open_findings">[] = [
  "licensing",
  "people",
  "safeguarding",
  "health_safety",
  "facilities",
];

export interface ItemWork {
  item: VisitPackItem;
  answer: {
    value: ItemAnswer;
    note: string | null;
    outcome: ChecklistAnswer | null;
    seq: number;
    state: EntryState;
  } | null;
  finding: {
    what: string;
    severity: FindingSeverity;
    fixedWhileThere: boolean;
    academyTold: boolean;
    state: EntryState;
  } | null;
  evidenceMissing: boolean;
  findingMissing: boolean;
  onFile: OnFileFact | null;
}

export interface NoteWork {
  seq: number;
  text: string;
  at: number;
  state: EntryState;
}

export interface VisitWork {
  inspectionId: string;
  pack: VisitPack | null;
  visit: SyncVisit | null;
  started: boolean;
  startState: EntryState | null;
  closed: boolean;
  closeState: EntryState | null;
  sections: { key: Exclude<ChecklistSectionKey, "open_findings">; items: ItemWork[] }[];
  items: ItemWork[];
  totals: { items: number; answered: number };
  outcomes: Record<ChecklistAnswer, number>;
  findings: number;
  notes: NoteWork[];
  /** What blocks the close, as the server's close preview would say it. */
  missing: CloseMissing[];
  canClose: boolean;
  /** Actions of this visit not yet on the server, and refused ones. */
  waiting: number;
  failed: number;
}

/* ------------------------------------------------------------------ the records the phone keeps */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A kept `visit_pack` body, checked for the fields the screens read. */
export function visitPackOf(body: unknown): VisitPack | null {
  if (!isObject(body)) return null;
  const { inspectionId, items, packRef, place, onFile } = body;
  if (typeof inspectionId !== "string" || !Array.isArray(items) || !Array.isArray(onFile))
    return null;
  if (!isObject(packRef) || typeof packRef.packVersionId !== "string" || !isObject(place))
    return null;
  if (!items.every((i) => isObject(i) && typeof i.key === "string" && typeof i.type === "string"))
    return null;
  return body as unknown as VisitPack;
}

/** A kept `visit` body, checked for the fields the screens read. */
export function syncVisitOf(body: unknown): SyncVisit | null {
  if (!isObject(body) || !isObject(body.row)) return null;
  const { id, status, date } = body.row;
  if (typeof id !== "string" || typeof status !== "string" || typeof date !== "string") return null;
  return body as unknown as SyncVisit;
}

/** A kept answer's value: one of the contract's answer kinds (its content is checked again). */
export function itemAnswerOf(value: unknown): ItemAnswer | null {
  if (!isObject(value) || typeof value.kind !== "string") return null;
  const kind = value.kind;
  if (!ITEM_ANSWER_TYPES.some((t) => t === kind)) return null;
  return value as unknown as ItemAnswer;
}

const SEVERITIES: readonly FindingSeverity[] = ["minor", "major", "critical"];
const RECEIPTS = ["received", "declined", "refused"] as const;
export type Receipt = (typeof RECEIPTS)[number];
export const receiptOf = (v: unknown): Receipt | null => RECEIPTS.find((r) => r === v) ?? null;
export const integrityOf = (v: unknown): IntegrityLine | null => {
  if (!isObject(v) || (v.offered !== "none" && v.offered !== "declared")) return null;
  return v.offered === "none"
    ? { offered: "none" }
    : { offered: "declared", declaration: typeof v.declaration === "string" ? v.declaration : "" };
};

/* ------------------------------------------------------------------ the derivation */

/** Where each journal row stands, from the outbox items still on the phone. */
export function entryStateOf(
  entry: Pick<JournalEntry, "outboxId">,
  outbox: readonly Pick<OutboxItem, "id" | "state">[],
): EntryState {
  if (entry.outboxId === null) return "waiting";
  const item = outbox.find((i) => i.id === entry.outboxId);
  if (!item) return "sent";
  return item.state === "failed" ? "failed" : "waiting";
}

const emptyOutcomes = (): Record<ChecklistAnswer, number> => ({
  met: 0,
  not_met: 0,
  not_seen: 0,
  not_applicable: 0,
});

export interface DeriveInput {
  inspectionId: string;
  pack: VisitPack | null;
  visit: SyncVisit | null;
  entries: readonly JournalEntry[];
  outbox: readonly Pick<OutboxItem, "id" | "state">[];
  /** The visit's own day, for a date answer (the server's day is the visit's). */
  today: IsoDate;
}

export function deriveVisitWork(input: DeriveInput): VisitWork {
  const { pack, visit, entries, outbox, inspectionId } = input;
  const state = (e: JournalEntry) => entryStateOf(e, outbox);

  const starts = entries.filter((e) => e.kind === "start");
  const lastStart = starts.at(-1) ?? null;
  const startState = lastStart ? state(lastStart) : null;
  const status = visit?.row.status ?? null;
  const started =
    status === "on_site" || status === "done" || (startState !== null && startState !== "failed");

  const closes = entries.filter((e) => e.kind === "close");
  const lastClose = closes.at(-1) ?? null;
  const closeState = lastClose ? state(lastClose) : null;
  const closed = status === "done" || (closeState !== null && closeState !== "failed");

  const items: ItemWork[] = (pack?.items ?? []).map((item) => {
    const mine = entries.filter((e) => e.itemKey === item.key);
    // The newest answer the server has not refused stands; a refused one shows until it is retried or discarded.
    const answers = mine.filter((e) => e.kind === "answer");
    const lastAnswer =
      [...answers].reverse().find((e) => state(e) !== "failed") ?? answers.at(-1) ?? null;
    let answer: ItemWork["answer"] = null;
    if (lastAnswer) {
      const value = itemAnswerOf(lastAnswer.body.value);
      if (value) {
        const check = checkItemAnswer(item, value, { today: input.today });
        const note = lastAnswer.body.note;
        answer = {
          value,
          note: typeof note === "string" && note ? note : null,
          outcome: check.ok ? check.outcome : null,
          seq: lastAnswer.seq,
          state: state(lastAnswer),
        };
      }
    }
    const findings = mine.filter((e) => e.kind === "finding");
    const lastFinding =
      [...findings].reverse().find((e) => state(e) !== "failed") ?? findings.at(-1) ?? null;
    let finding: ItemWork["finding"] = null;
    if (lastFinding) {
      const { what, severity, fixedWhileThere, academyTold } = lastFinding.body;
      const sev = SEVERITIES.find((s) => s === severity) ?? item.severity;
      finding = {
        what: typeof what === "string" ? what : "",
        severity: sev,
        fixedWhileThere: fixedWhileThere === true,
        academyTold: academyTold === true,
        state: state(lastFinding),
      };
    }
    const outcome = answer?.outcome ?? null;
    // A finding refused by the server does not count: it is not on the record.
    const hasFinding = finding !== null && finding.state !== "failed";
    return {
      item,
      answer,
      finding,
      evidenceMissing: answer !== null && evidenceMissingFor(item, outcome, 0),
      findingMissing: answer !== null && findingMissingFor(outcome, hasFinding),
      onFile: pack?.onFile.find((f) => f.itemKey === item.key) ?? null,
    };
  });

  const sections = SECTION_ORDER.map((key) => ({
    key,
    items: items.filter((w) => w.item.section === key),
  })).filter((s) => s.items.length > 0);

  const outcomes = emptyOutcomes();
  let answered = 0;
  const missing: CloseMissing[] = [];
  for (const w of items) {
    const counted = w.answer !== null && w.answer.state !== "failed";
    if (counted) answered += 1;
    if (counted && w.answer?.outcome) outcomes[w.answer.outcome] += 1;
    if (!counted) missing.push({ itemKey: w.item.key, kind: "unanswered" });
    else if (w.evidenceMissing) missing.push({ itemKey: w.item.key, kind: "evidence_missing" });
    else if (w.findingMissing) missing.push({ itemKey: w.item.key, kind: "finding_missing" });
  }

  const notes: NoteWork[] = entries
    .filter((e) => e.kind === "note")
    .map((e) => ({
      seq: e.seq,
      text: typeof e.body.text === "string" ? e.body.text : "",
      at: e.at,
      state: state(e),
    }))
    .reverse();

  const states = entries.map(state);
  return {
    inspectionId,
    pack,
    visit,
    started,
    startState,
    closed,
    closeState,
    sections,
    items,
    totals: { items: items.length, answered },
    outcomes,
    findings: items.filter((w) => w.finding !== null && w.finding.state !== "failed").length,
    notes,
    missing,
    canClose: pack !== null && started && !closed && missing.length === 0,
    waiting: states.filter((s) => s === "waiting").length,
    failed: states.filter((s) => s === "failed").length,
  };
}
