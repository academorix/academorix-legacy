import type {
  ChecklistAnswer,
  ChecklistPackItem,
  FindingProposal,
  ItemAnswer,
  ItemAnswerType,
} from "@academorix/oversight-api";
import {
  checkItemAnswer,
  evidenceMissingFor,
  findingProposalOf,
} from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

import type { PickedPhoto } from "./outbox-draft.function.ts";

/*
 * What an inspector types into an item, as pure functions (no React: the node test runs this file as it is).
 * The checklist has seventeen answer types; each belongs to one FAMILY, and each family has one control
 * (`components/checklist/`). The family's control edits a `Draft`; this file says what the draft means:
 * whether the inspector may save it (`checkDraft`, with a stable reason word the screen translates), the
 * `ItemAnswer` it becomes, the outcome the pack's own rules derive from it (the SAME pure rules the server
 * runs again, `@academorix/oversight-api/checklist`), whether the item still needs evidence, and the
 * finding a "not met" proposes with the pack's severity and reply time.
 *
 * Nothing about a child is an answer: a count is of adults or equipment, a sample is of adults' files, a
 * picture is of a place, and every free text refuses a person before it is saved.
 */

export type AnswerFamily =
  | "outcome"
  | "choice"
  | "measure"
  | "text"
  | "date"
  | "files"
  | "sample"
  | "record"
  | "signature";

export const FAMILY_OF: Readonly<Record<ItemAnswerType, AnswerFamily>> = {
  outcome: "outcome",
  yes_no: "choice",
  choice: "choice",
  multi_choice: "choice",
  number: "measure",
  count: "measure",
  stopwatch: "measure",
  text: "text",
  note: "text",
  date: "date",
  photo: "files",
  video: "files",
  voice: "files",
  sample: "sample",
  on_file: "record",
  scan: "record",
  signature: "signature",
};

/** Whether the control shows a Save button: a tap on a choice saves itself, an outcome of met or not met too. */
export function needsSave(type: ItemAnswerType, d: Pick<Draft, "outcome">): boolean {
  if (type === "yes_no" || type === "choice") return false;
  if (type === "outcome") return d.outcome === "not_seen" || d.outcome === "not_applicable";
  return type !== "signature";
}

/** Controls that stay open on an answered item (one tap to change); the rest fold into a summary. */
export const alwaysOpen = (type: ItemAnswerType): boolean =>
  type === "outcome" || type === "yes_no" || type === "choice";

export const REASON_MAX = 300;
export const TEXT_MAX = 2000;
export const NOTE_MAX = 2000;
export const COUNT_MAX = 1000;
export const STOPWATCH_MAX_MS = 3_600_000;
export const STOPWATCH_MAX_LAPS = 100;
/** A reason for amending a visit after the close (the contract: 10 to 500 characters, never a person). */
export const AMEND_REASON_MIN = 10;
export const AMEND_REASON_MAX = 500;

/** The one draft every family edits; a family reads and writes only its own fields. */
export interface Draft {
  outcome: ChecklistAnswer | null;
  /** Why an outcome is "not seen" or "not applicable"; the reason of a disputed record. */
  reason: string;
  yes: boolean | null;
  /** `choice` uses the first id, `multi_choice` all of them. */
  optionIds: string[];
  /** A number or a count as typed, a text, a note, or a scanned code. */
  text: string;
  date: string;
  ms: number;
  laps: number[];
  files: PickedPhoto[];
  /** The inspector confirmed that no person is in the pictures. */
  noPerson: boolean;
  anotherAdultAgreed: boolean | null;
  sampleId: string | null;
  refs: string[];
  checks: Record<string, ChecklistAnswer | null>;
  record: "confirmed" | "disputed" | null;
  /** The inspector's own note on the answer (optional, any type). */
  note: string;
}

export function emptyDraft(): Draft {
  return {
    outcome: null,
    reason: "",
    yes: null,
    optionIds: [],
    text: "",
    date: "",
    ms: 0,
    laps: [],
    files: [],
    noPerson: false,
    anotherAdultAgreed: null,
    sampleId: null,
    refs: [],
    checks: {},
    record: null,
    note: "",
  };
}

/** A draft that starts from an answer already given (editing an answer starts where it stood). */
export function draftOf(value: ItemAnswer | null | undefined, note?: string): Draft {
  const d = emptyDraft();
  if (note) d.note = note;
  if (!value) return d;
  switch (value.kind) {
    case "outcome":
      d.outcome = value.answer;
      d.reason = value.reason ?? "";
      break;
    case "yes_no":
      d.yes = value.yes;
      break;
    case "choice":
      d.optionIds = [value.optionId];
      break;
    case "multi_choice":
      d.optionIds = [...value.optionIds];
      break;
    case "number":
    case "count":
      d.text = String(value.n);
      break;
    case "text":
    case "note":
      d.text = value.text;
      break;
    case "date":
      d.date = value.date;
      break;
    case "stopwatch":
      d.ms = value.ms;
      d.laps = [...value.laps];
      break;
    case "sample":
      d.sampleId = value.sampleId;
      d.refs = value.checks.map((c) => c.ref);
      d.checks = Object.fromEntries(value.checks.map((c) => [c.ref, c.outcome]));
      break;
    case "on_file":
      d.record = value.state;
      d.reason = value.reason ?? "";
      break;
    case "scan":
      d.text = value.code;
      break;
    case "voice":
      d.anotherAdultAgreed = value.anotherAdultAgreed ?? null;
      break;
    case "photo":
    case "video":
    case "signature":
      break;
  }
  return d;
}

/* ------------------------------------------------------------------------------ problems */

/**
 * Why a draft cannot be saved, as a stable word: the catalogue's sentence is
 * `oversight.checklist.problem.<code>`. The screen shows it at the field it names.
 */
export type ProblemCode =
  | "choose"
  | "reason"
  | "reason_long"
  | "person"
  | "text"
  | "text_long"
  | "number"
  | "number_comma"
  | "count"
  | "date"
  | "time"
  | "files"
  | "files_max"
  | "no_person"
  | "adult"
  | "draw"
  | "check"
  | "record"
  | "code"
  | "unsupported"
  | "academy"
  | "value";

export interface Problem {
  code: ProblemCode;
  /** The part of the control the problem is at. */
  field: "main" | "reason" | "files" | "note";
}

const problem = (code: ProblemCode, field: Problem["field"] = "main"): Problem => ({ code, field });

/** A reason or a text: written, within its length, no person. */
function textProblem(
  text: string,
  max: number,
  field: Problem["field"],
  empty: ProblemCode,
  long: ProblemCode,
): Problem | null {
  const t = text.trim();
  if (!t) return problem(empty, field);
  if (t.length > max) return problem(long, field);
  if (holdsAPerson(t)) return problem("person", field);
  return null;
}

/** Why an amendment's reason cannot be sent. */
export function amendReasonProblem(reason: string): "short" | "long" | "person" | null {
  const t = reason.trim();
  if (t.length < AMEND_REASON_MIN) return "short";
  if (t.length > AMEND_REASON_MAX) return "long";
  return holdsAPerson(t) ? "person" : null;
}

/**
 * A typed number: Latin digits, an optional minus and an optional decimal part; never an empty or a wild one.
 * The decimal mark is a point, or a comma ONLY when it is followed by one or two digits at the end ("3,5",
 * "12,50"): "1,500" may be one and a half or fifteen hundred, and a wrong guess on an official record is worse
 * than asking again, so a comma anywhere else is refused (and so is a thousands comma such as "1,234,567").
 */
export function parseNumber(text: string): number | null {
  const typed = text.trim();
  const t = /^-?\d+,\d{1,2}$/.test(typed) ? typed.replace(",", ".") : typed;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * A number refused only because of a comma that cannot be read as a decimal mark ("1,500", "1,234,567"): digits,
 * points and commas and nothing else. The person is told to use a point for decimals and no comma for thousands,
 * instead of "Type a number" about something that looks like one.
 */
export const hasUnreadableComma = (text: string): boolean => {
  const t = text.trim();
  return t.includes(",") && /^-?[\d.,]+$/.test(t) && parseNumber(t) === null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

type Rule = (item: ChecklistPackItem, d: Draft) => Problem | null;

/** The checks of each answer type, before the pack's own rules derive the outcome. */
const RULES: Readonly<Record<ItemAnswerType, Rule>> = {
  outcome: (_i, d) => {
    if (!d.outcome) return problem("choose");
    if (d.outcome === "not_seen" || d.outcome === "not_applicable")
      return textProblem(d.reason, REASON_MAX, "reason", "reason", "reason_long");
    return d.reason.trim()
      ? textProblem(d.reason, REASON_MAX, "reason", "reason", "reason_long")
      : null;
  },
  yes_no: (_i, d) => (d.yes === null ? problem("choose") : null),
  choice: (i, d) =>
    d.optionIds.length === 1 && i.options?.some((o) => o.id === d.optionIds[0])
      ? null
      : problem("choose"),
  multi_choice: (i, d) =>
    d.optionIds.length > 0 && d.optionIds.every((id) => i.options?.some((o) => o.id === id))
      ? null
      : problem("choose"),
  number: (_i, d) =>
    parseNumber(d.text) === null
      ? problem(hasUnreadableComma(d.text) ? "number_comma" : "number")
      : null,
  count: (_i, d) => {
    const n = parseNumber(d.text);
    return n !== null && Number.isInteger(n) && n >= 0 && n <= COUNT_MAX ? null : problem("count");
  },
  stopwatch: (_i, d) =>
    d.ms > 0 && d.ms <= STOPWATCH_MAX_MS && d.laps.length <= STOPWATCH_MAX_LAPS
      ? null
      : problem("time"),
  text: (_i, d) => textProblem(d.text, TEXT_MAX, "main", "text", "text_long"),
  note: (_i, d) => textProblem(d.text, TEXT_MAX, "main", "text", "text_long"),
  date: (_i, d) =>
    ISO_DATE.test(d.date) && !Number.isNaN(Date.parse(`${d.date}T00:00:00Z`))
      ? null
      : problem("date"),
  photo: (i, d) => filesProblem(i, d),
  // Video and voice are in the contract; the files service takes them later (the server says `unsupported_type`).
  video: () => problem("unsupported"),
  voice: () => problem("unsupported"),
  sample: (_i, d) => {
    if (!d.sampleId || d.refs.length === 0) return problem("draw");
    return d.refs.every((r) => d.checks[r]) ? null : problem("check");
  },
  on_file: (_i, d) => {
    if (!d.record) return problem("record");
    return d.record === "disputed"
      ? textProblem(d.reason, REASON_MAX, "reason", "reason", "reason_long")
      : null;
  },
  scan: (_i, d) => (/^[A-Za-z0-9-]{3,64}$/.test(d.text.trim()) ? null : problem("code")),
  signature: () => problem("academy"),
};

function filesProblem(item: ChecklistPackItem, d: Draft): Problem | null {
  if (d.files.length === 0) return problem("files", "files");
  if (d.files.length > item.evidence.max) return problem("files_max", "files");
  if (!d.noPerson) return problem("no_person", "files");
  return null;
}

/** A time as the stopwatch shows it: `m:ss.t` (Latin digits, a stopwatch is read, not translated). */
export function stopwatchText(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const tenths = Math.floor((total % 1000) / 100);
  const seconds = Math.floor(total / 1000) % 60;
  const minutes = Math.floor(total / 60_000);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

/** The note on an answer: optional; when written, within its length and no person. */
export function noteProblem(note: string): Problem | null {
  const t = note.trim();
  if (!t) return null;
  if (t.length > NOTE_MAX) return problem("text_long", "note");
  if (holdsAPerson(t)) return problem("person", "note");
  return null;
}

/* ------------------------------------------------------------------------------ the answer */

/**
 * The `ItemAnswer` of a draft, or `null` when the draft is not an answer yet. A picture answer carries
 * placeholder references: the real file ids arrive when the pictures are uploaded (the outbox names them
 * then); its fingerprints are the draft's own.
 */
export function valueOf(item: ChecklistPackItem, d: Draft): ItemAnswer | null {
  switch (item.type) {
    case "outcome":
      return d.outcome
        ? {
            kind: "outcome",
            answer: d.outcome,
            ...(d.reason.trim() ? { reason: d.reason.trim() } : {}),
          }
        : null;
    case "yes_no":
      return d.yes === null ? null : { kind: "yes_no", yes: d.yes };
    case "choice":
      return d.optionIds[0] ? { kind: "choice", optionId: d.optionIds[0] } : null;
    case "multi_choice":
      return d.optionIds.length ? { kind: "multi_choice", optionIds: [...d.optionIds] } : null;
    case "number": {
      const n = parseNumber(d.text);
      return n === null ? null : { kind: "number", n, unit: item.range?.unit ?? "" };
    }
    case "count": {
      const n = parseNumber(d.text);
      return n === null ? null : { kind: "count", n };
    }
    case "stopwatch":
      return d.ms > 0
        ? { kind: "stopwatch", ms: Math.round(d.ms), laps: d.laps.map(Math.round) }
        : null;
    case "text":
    case "note":
      return { kind: item.type, text: d.text.trim() };
    case "date":
      return d.date ? { kind: "date", date: d.date } : null;
    case "photo":
    case "video":
    case "voice":
      return {
        kind: item.type,
        evidence: d.files.map((f, i) => ({ fileId: `pending-${i}`, sha256: f.sha256 })),
        ...(item.type === "voice" && d.anotherAdultAgreed !== null
          ? { anotherAdultAgreed: d.anotherAdultAgreed }
          : {}),
      } as ItemAnswer;
    case "sample":
      return d.sampleId
        ? {
            kind: "sample",
            sampleId: d.sampleId,
            checks: d.refs.flatMap((ref) => {
              const outcome = d.checks[ref];
              return outcome ? [{ ref, outcome }] : [];
            }),
          }
        : null;
    case "on_file":
      return d.record
        ? {
            kind: "on_file",
            state: d.record,
            ...(d.record === "disputed" && d.reason.trim() ? { reason: d.reason.trim() } : {}),
          }
        : null;
    case "scan":
      return d.text.trim() ? { kind: "scan", code: d.text.trim() } : null;
    case "signature":
      return null;
  }
}

/** What goes into the outbox: a picture answer keeps no placeholder (the pictures are its photo items). */
export function storableValue(value: ItemAnswer): ItemAnswer {
  if (value.kind === "photo" || value.kind === "video") return { ...value, evidence: [] };
  if (value.kind === "voice") return { ...value, evidence: [] };
  return value;
}

export type DraftCheck =
  | {
      ok: true;
      value: ItemAnswer;
      outcome: ChecklistAnswer | null;
      /** The item asks for evidence this answer does not have yet. */
      evidenceMissing: boolean;
      /** A "not met" proposes a finding with the pack's severity and reply time. */
      finding: FindingProposal | null;
      /** The device cannot know the outcome of this answer: the register's reading decides (a scan). */
      provisional: boolean;
    }
  | { ok: false; problem: Problem };

/** The files an item already holds, for the evidence rule. */
export interface CheckContext {
  /** The server's day (`YYYY-MM-DD`), for a date answer. */
  today: string;
  /** Files already on the item (attached evidence, earlier pictures). */
  filesOnItem: number;
}

/** Checks a draft the way the server will: this file's rules, then the pack's own (`checkItemAnswer`). */
export function checkDraft(item: ChecklistPackItem, d: Draft, context: CheckContext): DraftCheck {
  const found = RULES[item.type](item, d) ?? noteProblem(d.note);
  if (found) return { ok: false, problem: found };
  const value = valueOf(item, d);
  if (!value) return { ok: false, problem: problem("value") };
  // `scan` is read from the register by the server: the device assumes nothing about a code.
  const check = checkItemAnswer(item, value, { today: context.today });
  if (!check.ok) return { ok: false, problem: problem("value") };
  const files = context.filesOnItem + (value.kind === "photo" ? d.files.length : 0);
  return {
    ok: true,
    value,
    outcome: check.outcome,
    evidenceMissing: evidenceMissingFor(item, check.outcome, files),
    finding: check.outcome === "not_met" ? findingProposalOf(item) : null,
    provisional: item.type === "scan",
  };
}

/** Pictures an answer brings with it, for the outbox (only a picture answer has any). */
export function filesOf(item: ChecklistPackItem, d: Draft): readonly PickedPhoto[] {
  return item.type === "photo" ? d.files : [];
}
