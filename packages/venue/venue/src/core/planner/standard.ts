import { KINDS } from "../model/kinds";
import { fitOption, withConceptLine } from "./fit";
import { SET_IN_YOUR_RULE_SET, ruleFor, ruleSetFrom } from "./rules";
import { isSessionSpace } from "./timetable";
import { CONCEPT_LINE } from "./types";
import type { PlanFinding, PlanOption, PlannedSpace, PlanPlot, RuleSet } from "./types";

/*
 * Planner row P11: a check of an option against the authority's standard. The standard is a rule set loaded from its published
 * source (`ruleSetFrom` in `rules.ts` is the loader seam); this file never holds a figure of its own and names no authority.
 * The size comparison is the one in `fitOption` (fit.ts), run space by space against the loaded set alone. Pure: "now" is passed
 * in, and without it nothing is stale because no clock is read.
 */

/** A standard read more than this many days before "now" is reported stale unless the caller sets another number. */
export const STALE_AFTER_DAYS = 365;

export interface StandardOptions {
  /** How old a reading may be before it is reported stale (days). A missing or unusable number means STALE_AFTER_DAYS. */
  staleAfterDays?: number;
  /** The published edition and a fingerprint of the file the sizes were read from, when the loader has them. */
  version?: string;
  hash?: string;
}

export interface StandardInfo {
  source: string;
  readOn: string;
  version?: string;
  hash?: string;
}

export interface StandardCheck {
  ok: true;
  standard: StandardInfo;
  findings: PlanFinding[];
  stale: boolean;
  conceptLine: string;
}

/** A standard that failed the loader's checks: nothing was compared, and the reason is plain words. */
export interface StandardRefused {
  ok: false;
  error: { code: "malformed_standard"; message: string };
  findings: [];
  stale: false;
  conceptLine: string;
}

export type StandardResult = StandardCheck | StandardRefused;

export const MALFORMED_STANDARD_MESSAGE =
  "The standard could not be read: it needs a source, a real date it was read on, and at least one size with its length and width. Load it again from its published source.";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since the epoch for a real ISO date, or null for anything else. */
function dayNumber(iso: unknown): number | null {
  if (typeof iso !== "string") return null;
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return Math.floor(t.getTime() / 86_400_000);
}

const labelOf = (space: PlannedSpace): string => KINDS[space.kind]?.label ?? space.name;

/** True when the reading is more than `limit` days older than `now`. No usable "now", or a reading dated after it, is not stale. */
function isStale(readOn: string, now: string | undefined, limit: number): boolean {
  const today = dayNumber(now);
  const read = dayNumber(readOn);
  if (today === null || read === null) return false;
  return today - read > limit;
}

/**
 * Compares every space of an option with the sizes of a loaded standard. A space smaller than the standard's size is a warning
 * with the standard's source, figure and date; a kind the standard gives no size for says "Set in your rule set" with no number;
 * a reading older than `staleAfterDays` (default 365) at `now` is reported stale. A standard the loader refuses (null from
 * `ruleSetFrom`, or a set that no longer passes it) returns a typed error result and nothing is thrown.
 */
export function checkAgainstStandard(
  plot: PlanPlot,
  option: PlanOption,
  standard: RuleSet | null,
  now?: string,
  options: StandardOptions = {},
): StandardResult {
  const clean = ruleSetFrom(standard);
  if (!clean) {
    return {
      ok: false,
      error: { code: "malformed_standard", message: MALFORMED_STANDARD_MESSAGE },
      findings: [],
      stale: false,
      conceptLine: CONCEPT_LINE,
    };
  }

  const limit =
    typeof options.staleAfterDays === "number" &&
    Number.isFinite(options.staleAfterDays) &&
    options.staleAfterDays >= 0
      ? options.staleAfterDays
      : STALE_AFTER_DAYS;
  const optionName = `Option ${option.key}`;
  const findings: PlanFinding[] = [];
  let compared = 0;
  let allAtLeast = true;
  const noFigure = new Set<string>();

  for (const space of option.spaces) {
    const rule = ruleFor(space.kind, [clean]);
    if (!rule) {
      // One line for each kind the standard is silent on, and only where sessions run (a clubhouse has no size rule).
      if (isSessionSpace(space) && !noFigure.has(space.kind)) {
        noFigure.add(space.kind);
        findings.push({
          level: "warn",
          message: `${labelOf(space)}: this standard has no size for it. ${SET_IN_YOUR_RULE_SET}.`,
          source: clean.source,
          about: space.name,
        });
      }
      continue;
    }
    // The comparison is fit.ts's own; a one-space option keeps the plot-fit findings out of this check.
    const lines = fitOption(
      plot,
      { key: option.key, label: option.label, spaces: [space] },
      {
        sets: [clean],
        runOffs: {},
      },
    );
    const size = lines.find((f) => f.about === space.name && f.source === clean.source);
    if (size) {
      compared += 1;
      if (size.level !== "ok") allAtLeast = false;
      findings.push(size);
      continue;
    }
    const unusable = lines.find(
      (f) => f.level === "refuse" && f.about === space.name && f.message.includes("not a real"),
    );
    if (unusable) {
      allAtLeast = false;
      findings.push(unusable);
    }
  }

  if (compared > 0 && allAtLeast && noFigure.size === 0) {
    findings.push({
      level: "ok",
      message: `The sizes in this plan are at least the sizes in ${clean.source}, read on ${clean.readOn}.`,
      source: clean.source,
      about: optionName,
    });
  }

  const stale = isStale(clean.readOn, now, limit);
  if (stale) {
    findings.push({
      level: "warn",
      message: `This standard was read on ${clean.readOn}; check it is still current.`,
      source: clean.source,
      about: "Standard",
    });
  }

  return {
    ok: true,
    standard: {
      source: clean.source,
      readOn: clean.readOn,
      ...(options.version ? { version: options.version } : {}),
      ...(options.hash ? { hash: options.hash } : {}),
    },
    findings,
    stale,
    conceptLine: CONCEPT_LINE,
  };
}

/** The result as lines for a list or a document: the messages, then the concept line once, last (brief rule 1). */
export function standardLines(result: StandardResult): string[] {
  const lines = result.ok ? result.findings.map((f) => f.message) : [result.error.message];
  return withConceptLine(lines);
}
