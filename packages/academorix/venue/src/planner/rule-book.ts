import { RULE_SETS, RUN_OFFS, SAMPLE_READ_ON, ruleSetFrom } from "./rules";
import type { FitRules } from "./fit";
import type { RunOffFigure } from "./rules";
import type { RuleSet } from "./types";

/*
 * Planner row P2, the loadable store: rule sets are loaded from a published rule book, a JSON document that names who published
 * it, its edition and the date it was published, and holds the named rule sets (each with its own source and the date it was
 * read) and the run-offs. The planner stays pure: the caller hands in a reader (an object store, a file the operator publishes,
 * a settings value) and this file only parses and checks what it returns. A book with a single malformed part is refused whole,
 * so a plan is never drawn from half a book. With nothing published the brief's sample sets are used and the result says so.
 */

/** A rule book after the checks: every set and run-off is clean, and the book carries what it was loaded from. */
export interface RuleBook {
  /** Who published the book, e.g. "Academorix planning rules". */
  publisher: string;
  /** The book's edition as published, e.g. "2026.2". */
  edition: string;
  /** ISO date the book was published. */
  publishedOn: string;
  /** The published address, https only; null when the book names none. */
  url: string | null;
  sets: RuleSet[];
  runOffs: Record<string, RunOffFigure>;
}

export type RuleBookError =
  | "not_json"
  | "not_a_book"
  | "no_publisher"
  | "no_edition"
  | "bad_date"
  | "bad_url"
  | "no_sets"
  | "bad_set"
  | "kind_twice"
  | "bad_run_off";

export type RuleBookParse =
  | { ok: true; book: RuleBook }
  | { ok: false; error: { code: RuleBookError; message: string } };

/** Where a loaded rule set came from: the published book (with a fingerprint of the text read) or the brief's samples. */
export type LoadedRules =
  | { ok: true; origin: "published"; book: RuleBook; hash: string; rules: FitRules }
  | { ok: true; origin: "sample"; book: RuleBook; hash: null; rules: FitRules }
  | { ok: false; error: { code: RuleBookError | "unreadable"; message: string } };

/** The plain words shown when a published rule book is refused. The reason follows in `error.message`. */
export const RULE_BOOK_REFUSED =
  "The published rule book could not be used, so no size was compared. Publish it again with every part filled in.";

const MESSAGES: Record<RuleBookError | "unreadable", string> = {
  not_json: "The rule book is not readable JSON.",
  not_a_book:
    "The rule book must be one object with a publisher, an edition, a date and its rule sets.",
  no_publisher: "The rule book does not say who published it.",
  no_edition: "The rule book does not name its edition.",
  bad_date: "The rule book's publication date is not a real date (YYYY-MM-DD).",
  bad_url: "The rule book's address must be an https link.",
  no_sets: "The rule book holds no rule sets.",
  bad_set:
    "A rule set in the book needs a source, a real date it was read on, and each size with its length, width and note.",
  kind_twice: "Two rule sets in the book give a size for the same kind; keep one.",
  bad_run_off:
    "A run-off in the book needs its metres, a source, a real date it was read on and a note.",
  unreadable: "The published rule book could not be read. Try again later.",
};

const fail = (code: RuleBookError): RuleBookParse => ({
  ok: false,
  error: { code, message: MESSAGES[code] },
});

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isRealDate = (s: unknown): s is string => {
  if (typeof s !== "string") return false;
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

const UNSAFE_KEYS = new Set(["", "__proto__", "constructor", "prototype"]);

function runOffFrom(raw: unknown): RunOffFigure | null {
  if (!isRecord(raw)) return null;
  const { m, source, readOn, note } = raw;
  if (typeof m !== "number" || !Number.isFinite(m) || m < 0) return null;
  const src = text(source);
  if (!src || !isRealDate(readOn) || typeof note !== "string") return null;
  return { m, source: src, readOn, note };
}

/** Checks a rule book already parsed from JSON. Refuses the whole book on any malformed part. */
export function ruleBookFrom(raw: unknown): RuleBookParse {
  if (!isRecord(raw)) return fail("not_a_book");
  const publisher = text(raw.publisher);
  if (!publisher) return fail("no_publisher");
  const edition = text(raw.edition);
  if (!edition) return fail("no_edition");
  if (!isRealDate(raw.publishedOn)) return fail("bad_date");
  let url: string | null = null;
  if (raw.url !== undefined && raw.url !== null) {
    if (typeof raw.url !== "string") return fail("bad_url");
    try {
      const parsed = new URL(raw.url);
      if (parsed.protocol !== "https:") return fail("bad_url");
      url = parsed.toString();
    } catch {
      return fail("bad_url");
    }
  }
  if (!Array.isArray(raw.sets) || raw.sets.length === 0) return fail("no_sets");
  const sets: RuleSet[] = [];
  const seen = new Set<string>();
  for (const entry of raw.sets) {
    const set = ruleSetFrom(entry);
    if (!set) return fail("bad_set");
    for (const kind of Object.keys(set.sizes)) {
      if (seen.has(kind)) return fail("kind_twice");
      seen.add(kind);
    }
    sets.push(set);
  }
  const runOffs: Record<string, RunOffFigure> = {};
  if (raw.runOffs !== undefined) {
    if (!isRecord(raw.runOffs)) return fail("bad_run_off");
    for (const [kind, value] of Object.entries(raw.runOffs)) {
      if (UNSAFE_KEYS.has(kind)) return fail("bad_run_off");
      const figure = runOffFrom(value);
      if (!figure) return fail("bad_run_off");
      runOffs[kind] = figure;
    }
  }
  return {
    ok: true,
    book: { publisher, edition, publishedOn: raw.publishedOn, url, sets, runOffs },
  };
}

/** Parses the text of a published rule book (JSON) and checks it. */
export function parseRuleBook(source: string): RuleBookParse {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return fail("not_json");
  }
  return ruleBookFrom(raw);
}

/** The brief's sample figures as a book, used only while nothing is published. */
export const SAMPLE_RULE_BOOK: RuleBook = {
  publisher: "Sample rule values from the planning brief",
  edition: "sample",
  publishedOn: SAMPLE_READ_ON,
  url: null,
  sets: RULE_SETS,
  runOffs: RUN_OFFS,
};

/** The rule data a check takes (`fitOption`, `toVenueModel`, the pack) from a checked book. */
export const rulesOf = (book: RuleBook): FitRules => ({ sets: book.sets, runOffs: book.runOffs });

/** SHA-256 of the text read, as lowercase hex: the fingerprint a pack or a standard check can quote. */
async function sha256Hex(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Loads the rule sets from their published source. `read` returns the published text, or null when nothing is published yet
 * (the brief's samples are used and `origin` says "sample"). A read that throws is "unreadable"; a book that fails a check is
 * refused with its reason, and the samples are never put in its place, so a published standard is never silently swapped.
 */
export async function loadRuleBook(read: () => Promise<string | null>): Promise<LoadedRules> {
  let source: string | null;
  try {
    source = await read();
  } catch {
    return { ok: false, error: { code: "unreadable", message: MESSAGES.unreadable } };
  }
  if (source === null || source.trim() === "") {
    return {
      ok: true,
      origin: "sample",
      book: SAMPLE_RULE_BOOK,
      hash: null,
      rules: rulesOf(SAMPLE_RULE_BOOK),
    };
  }
  const parsed = parseRuleBook(source);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    origin: "published",
    book: parsed.book,
    hash: await sha256Hex(source),
    rules: rulesOf(parsed.book),
  };
}
