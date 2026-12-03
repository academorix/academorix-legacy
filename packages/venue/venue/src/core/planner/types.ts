/*
 * Planner by Academorix: the shared shapes of the pure planning engine (rows P1 to P12 of the feature audit). Everything in
 * `planner/` is pure: no I/O, no clock (a caller passes "now"), no React, no three.js. Money is integer minor units. A plan holds
 * places, sizes, assumptions and totals; never a child's name or a family's data (the brief's rule 7).
 *
 * The brief (`venue-canvas/PLANNER-BRIEF.md`, 16 Nov 2026) is the source of the rules and of the sample plan the tests use
 * (Elite Sports Academy, Al Ain North, options A, B and C): a test that reproduces its figures exactly is the proof.
 */

/** One space placed in an option: a kind from `KINDS` (football, padel, ...), a name and its size in metres. */
export interface PlannedSpace {
  /** A key of `KINDS` in `../kinds` (e.g. "football", "padel"). */
  kind: string;
  name: string;
  /** Metres along the plot's long side, and across. */
  w: number;
  d: number;
  /** How many equal parts it splits into for sessions (a 60 x 40 pitch splits in two halves); 1 = not split. */
  parts?: number;
}

/** The rented or owned plot (metres) the options must fit. */
export interface PlanPlot {
  w: number;
  d: number;
  /** Bearing in degrees of the plot's long side, clockwise from north (0 = north to south); null = not set. */
  bearingDeg?: number | null;
  /**
   * Where the size came from (the plot step, ACA-3919): traced on the satellite view, measured on an uploaded site plan, or
   * typed. Absent = typed (every plan made before the plot step).
   */
  source?: "satellite" | "site_plan" | "typed";
  /** The traced corners (satellite only), WGS84 degrees; `w`, `d` and `bearingDeg` are worked out from them on the server. */
  trace?: { lat: number; lng: number }[];
  /** The traced outline's area in square metres (satellite only, worked out on the server). */
  areaSqm?: number;
  /** The uploaded site plan (site plan only): a platform/files file (`fil_…`, purpose `planner_site_plan`). */
  sitePlanFileId?: string;
  /** Whether the academy rents the plot (true) or owns it (false); absent = not said. */
  rented?: boolean;
  /** How many gates (ways in) the plot has; absent = not said. */
  gates?: number;
}

export interface PlanOption {
  /** "A", "B", "C". */
  key: string;
  label: string;
  spaces: PlannedSpace[];
}

/** A named rule set: where a size came from and when it was read ("Sizes come from a named rule set", rule 4). */
export interface RuleSet {
  /** e.g. "International Padel Federation". */
  source: string;
  /** ISO date the figures were read from the published source. */
  readOn: string;
  /** Sizes by kind key (metres, the playing area plus the clear zone the rule asks for). */
  sizes: Record<string, { w: number; d: number; note: string }>;
}

/** The shown outcome of one check, always with its reason and its source (rule 2: a bad idea is flagged plainly). */
export interface PlanFinding {
  level: "ok" | "warn" | "refuse";
  /** Plain words; the figure that decides, e.g. "A third 40 x 20 pitch needs 118 m; the plot is 100 m". */
  message: string;
  /** The rule set source, or null for a guidance line that is not a rule. */
  source: string | null;
  /** Which space or option it concerns. */
  about: string;
}

/** The mandatory line on every output (rule 1). */
export const CONCEPT_LINE =
  "A planning concept to scale. Have a licensed consultant check it before you build.";
