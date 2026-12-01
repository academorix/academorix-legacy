import type { FindingSeverity, IsoDate } from "../../contracts/common";
import type {
  ChecklistPackItem,
  FindingProposal,
  ItemAnswer,
  ScanReading,
} from "../../contracts/checklist-packs";
import type { ChecklistAnswer } from "../../contracts/field";
import { holdsAPerson } from "../privacy/person-in-text";

/*
 * What an answer means: the checks of each type and the outcome derived from the item's own rules
 * (OVERSIGHT-INSPECTION-IMPACT.md section 3.3). The phone runs these before it sends and the server
 * runs them again; they are one pure module so the two can never disagree. An answer is never a child:
 * counts are of adults or equipment, samples are of adults' files, a text that holds a person is refused.
 */

export type AnswerCheck =
  | {
      ok: true;
      /** The derived outcome; `null` for a note or a text, which have no weight in the score. */
      outcome: ChecklistAnswer | null;
    }
  | { ok: false; field: "value"; message: string };

export interface AnswerContext {
  /** The server's day, for a date answer. */
  today: IsoDate;
  /** For a `scan`: what the register says about the code (read by the server, never the device's claim). */
  register?: ScanReading;
}

const REASON_MAX = 300;
const TEXT_MAX = 2000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SCAN_CODE = /^[A-Za-z0-9-]{3,64}$/;

const bad = (message: string): AnswerCheck => ({ ok: false, field: "value", message });
const good = (outcome: ChecklistAnswer | null): AnswerCheck => ({ ok: true, outcome });
const OUTCOMES: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];

/** The text of a reason or a note is within its length and holds no person. */
function textProblem(text: unknown, max: number, label: string): string | null {
  if (typeof text !== "string") return `${label} is expected.`;
  const t = text.trim();
  if (!t) return `Write ${label.toLowerCase()}.`;
  if (t.length > max) return `At most ${max} characters.`;
  if (holdsAPerson(t)) return "This names a person. Remove it.";
  return null;
}

/** An outcome a set of outcomes adds up to: any not met is not met, else any not seen is not seen. */
export function worstOutcome(outcomes: readonly ChecklistAnswer[]): ChecklistAnswer {
  if (outcomes.includes("not_met")) return "not_met";
  if (outcomes.includes("not_seen")) return "not_seen";
  if (outcomes.length && outcomes.every((o) => o === "not_applicable")) return "not_applicable";
  return "met";
}

const outside = (n: number, range: ChecklistPackItem["range"]): boolean =>
  Boolean(range) &&
  ((range!.min !== undefined && n < range!.min) || (range!.max !== undefined && n > range!.max));

/** Checks an answer against its item and derives the outcome. */
export function checkItemAnswer(
  item: ChecklistPackItem,
  value: ItemAnswer,
  context: AnswerContext,
): AnswerCheck {
  if (!value || typeof value !== "object" || typeof value.kind !== "string")
    return bad("An answer is expected.");
  if (value.kind === "signature") return bad("The academy signs on its own screen.");
  if (value.kind !== item.type) return bad(`This item takes an answer of type ${item.type}.`);

  switch (value.kind) {
    case "outcome": {
      if (!OUTCOMES.includes(value.answer)) return bad("Choose an answer.");
      const needsReason = value.answer === "not_seen" || value.answer === "not_applicable";
      if (needsReason || value.reason !== undefined) {
        const problem = textProblem(value.reason, REASON_MAX, "The reason");
        if (problem) return bad(problem);
      }
      return good(value.answer);
    }
    case "yes_no": {
      if (typeof value.yes !== "boolean") return bad("Answer yes or no.");
      const notMetWhen = item.notMetWhen ?? "no";
      return good((notMetWhen === "yes") === value.yes ? "not_met" : "met");
    }
    case "choice": {
      const option = item.options?.find((o) => o.id === value.optionId);
      if (!option) return bad("Choose one of the options.");
      return good(option.countsAsNotMet ? "not_met" : "met");
    }
    case "multi_choice": {
      if (!Array.isArray(value.optionIds) || value.optionIds.length === 0)
        return bad("Choose at least one option.");
      if (new Set(value.optionIds).size !== value.optionIds.length)
        return bad("Choose each option once.");
      const options = value.optionIds.map((id) => item.options?.find((o) => o.id === id));
      if (options.some((o) => !o)) return bad("Choose among the options.");
      return good(options.some((o) => o!.countsAsNotMet) ? "not_met" : "met");
    }
    case "number": {
      if (typeof value.n !== "number" || !Number.isFinite(value.n))
        return bad("A number is expected.");
      if (item.range && value.unit !== item.range.unit)
        return bad(`The unit is ${item.range.unit}.`);
      return good(outside(value.n, item.range) ? "not_met" : "met");
    }
    case "text":
    case "note": {
      const problem = textProblem(value.text, TEXT_MAX, "The text");
      return problem ? bad(problem) : good(null);
    }
    case "date": {
      if (
        typeof value.date !== "string" ||
        !ISO_DATE.test(value.date) ||
        Number.isNaN(Date.parse(`${value.date}T00:00:00Z`))
      )
        return bad("A date is expected (year-month-day).");
      return good(item.pastDateIsNotMet && value.date < context.today ? "not_met" : "met");
    }
    case "photo":
    case "video":
    case "voice": {
      if (!Array.isArray(value.evidence) || value.evidence.length === 0)
        return bad("Add the file.");
      if (value.evidence.length > item.evidence.max)
        return bad(`At most ${item.evidence.max} files.`);
      if (!item.evidence.types.includes(value.kind))
        return bad("This item takes no file of this kind.");
      for (const e of value.evidence)
        if (!e || typeof e.fileId !== "string" || !e.fileId || !SHA256.test(e.sha256 ?? ""))
          return bad("Each file needs its id and its SHA-256 fingerprint.");
      if (
        value.kind === "voice" &&
        value.anotherAdultAgreed !== undefined &&
        typeof value.anotherAdultAgreed !== "boolean"
      )
        return bad("Say whether the other adult agreed.");
      return good("met");
    }
    case "count": {
      if (!Number.isInteger(value.n) || value.n < 0 || value.n > 1000)
        return bad("A whole number from 0 to 1000.");
      return good(outside(value.n, item.range) ? "not_met" : "met");
    }
    case "stopwatch": {
      if (
        typeof value.ms !== "number" ||
        !Number.isFinite(value.ms) ||
        value.ms < 0 ||
        value.ms > 3_600_000
      )
        return bad("A time from 0 to one hour.");
      if (
        !Array.isArray(value.laps) ||
        value.laps.length > 100 ||
        value.laps.some((l) => typeof l !== "number" || !Number.isFinite(l) || l < 0)
      )
        return bad("Laps are times in milliseconds, up to 100.");
      return good(item.maxMs !== undefined && value.ms > item.maxMs ? "not_met" : "met");
    }
    case "sample": {
      if (typeof value.sampleId !== "string" || !value.sampleId)
        return bad("The sample was not drawn.");
      if (!Array.isArray(value.checks) || value.checks.length === 0)
        return bad("Check the sample.");
      if (item.sample && value.checks.length !== item.sample.size)
        return bad(`Check all ${item.sample.size} of the sample.`);
      const refs = value.checks.map((c) => c?.ref);
      if (refs.some((r) => typeof r !== "string" || !r) || new Set(refs).size !== refs.length)
        return bad("Each file of the sample is checked once.");
      if (value.checks.some((c) => !OUTCOMES.includes(c.outcome)))
        return bad("Choose an outcome for each file.");
      return good(worstOutcome(value.checks.map((c) => c.outcome)));
    }
    case "on_file": {
      if (value.state !== "confirmed" && value.state !== "disputed")
        return bad("Confirm or dispute the record.");
      if (value.state === "disputed") {
        const problem = textProblem(value.reason, REASON_MAX, "The reason");
        if (problem) return bad(problem);
      }
      return good(value.state === "confirmed" ? "met" : "not_met");
    }
    case "scan": {
      if (typeof value.code !== "string" || !SCAN_CODE.test(value.code))
        return bad("The code was not read.");
      switch (context.register) {
        case "valid":
          return good("met");
        case "expired":
        case "revoked":
          return good("not_met");
        case "unknown":
        default:
          return good("not_seen");
      }
    }
  }
}

/** The evidence an item still needs for an outcome, given the files already on it. */
export function evidenceMissingFor(
  item: ChecklistPackItem,
  outcome: ChecklistAnswer | null,
  files: number,
): boolean {
  if (files >= 1) return false;
  if (item.evidence.when === "always") return true;
  return item.evidence.when === "when_not_met" && outcome === "not_met";
}

/**
 * A finding an item still needs before the visit can close: an item answered "not met" must have one recorded (the
 * pack proposes it, the inspector writes it). The fixture's close preview, the close and the phone's own preview run this.
 */
export const findingMissingFor = (outcome: ChecklistAnswer | null, hasFinding: boolean): boolean =>
  outcome === "not_met" && !hasFinding;

const RANK: Record<FindingSeverity, number> = { minor: 1, major: 2, critical: 3 };

/** A severity the inspector chose may only raise the pack's (owner question 3, assumed). */
export const severityRaises = (pack: FindingSeverity, chosen: FindingSeverity): boolean =>
  RANK[chosen] >= RANK[pack];

/** What a "not met" proposes: the severity and reply time from the pack. */
export function findingProposalOf(item: ChecklistPackItem): FindingProposal {
  return {
    itemKey: item.key,
    severity: item.severity,
    ...(item.replyDays !== undefined ? { replyDays: item.replyDays } : {}),
    ...(item.replyHours !== undefined ? { replyHours: item.replyHours } : {}),
    standardKey: item.standardKey,
  };
}
