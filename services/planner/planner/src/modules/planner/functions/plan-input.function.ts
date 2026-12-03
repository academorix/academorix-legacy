import { tryFromPublicId } from "@academorix/db";
import {
  KINDS,
  PLOT_SOURCES,
  TRACE_MAX_POINTS,
  TRACE_MIN_POINTS,
  plotFromTrace,
  type Assumptions,
  type BookableHours,
  type DemandEvidence,
  type LatLng,
  type PlannedSpace,
  type PlanPlot,
  type PlotSource,
  type TracedPlot,
  type TraceProblem,
} from "@academorix/venue";

import { coded } from "#lib/errors";
import { holdsAPerson } from "./text-guard.function";

/*
 * What a plan may hold, checked before anything is stored. Every number is a real number in a sane range (a size is a
 * finite length in metres, money is an integer in minor units, a share is a whole percent), every word is short and holds
 * no person (`text-guard.ts`), and a document with a key this service does not know is refused rather than kept: a plan
 * is places, sizes, assumptions and totals, never anything else (PLANNER-BRIEF rule 7).
 *
 * The shapes are the pure engine's (`@academorix/venue` planner/): `PlanPlot`, `PlannedSpace`, `Assumptions`,
 * `DemandEvidence`, and the kinds of `KINDS`. A bad input is one `planner_invalid_input` listing what is wrong (the
 * first few problems, no value echoed); wording that holds a person is `planner_person_in_text`, naming the field only.
 */

export const OPTION_KEYS = ["A", "B", "C"] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];

/** Longest side of a plot or a space, metres. */
export const MAX_METRES = 2000;
export const MAX_SPACES_PER_OPTION = 30;
/** The most money a figure may hold, minor units (10 billion in the currency's major unit). */
export const MAX_MINOR = 1_000_000_000_000;
const MAX_COUNT = 1_000_000;

export interface OptionInput {
  key: string;
  label: string;
  spaces: unknown;
}

export interface ParsedOption {
  key: OptionKey;
  label: string;
  spaces: PlannedSpace[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Collects what is wrong; `done()` throws one error. */
class Problems {
  readonly list: string[] = [];
  add(message: string) {
    this.list.push(message);
  }
  done() {
    if (this.list.length)
      throw coded.invalidArgument("planner_invalid_input", this.list.slice(0, 8).join("; "));
  }
}

/** A short word from the person, trimmed; refused when it holds a person. `field` names it in the refusal. */
function cleanText(v: unknown, field: string, max: number, p: Problems): string | null {
  if (typeof v !== "string") {
    p.add(`${field} must be text`);
    return null;
  }
  const t = v.replace(/\s+/g, " ").trim();
  // eslint-disable-next-line no-control-regex
  if (!t.length || t.length > max || /[\u0000-\u001f\u007f]/.test(t)) {
    p.add(`${field} must be 1 to ${max} characters`);
    return null;
  }
  if (holdsAPerson(t))
    throw coded.invalidArgument(
      "planner_person_in_text",
      `${field} looks like it names a person or holds contact details; plans hold places, sizes and totals only`,
    );
  return t;
}

/** A plan's name, with the same checks as every other word in it. */
export function parseName(v: unknown): string {
  const p = new Problems();
  const name = cleanText(v, "name", 80, p);
  p.done();
  return name!;
}

const metres = (v: unknown, field: string, p: Problems): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > MAX_METRES) {
    p.add(`${field} must be a length in metres above 0 and up to ${MAX_METRES}`);
    return null;
  }
  return Math.round(v * 100) / 100;
};

const unknownKeys = (o: Obj, allowed: readonly string[], field: string, p: Problems) => {
  const extra = Object.keys(o).filter((k) => !allowed.includes(k));
  if (extra.length)
    p.add(`${field} has fields a plan does not keep: ${extra.slice(0, 5).join(", ")}`);
};

/** The platform/files purpose of an uploaded site plan (ACA-3919). */
export const SITE_PLAN_PURPOSE = "planner_site_plan";
/** The most gates a plot may say it has. */
export const MAX_GATES = 20;

/** What each trace problem says (the engine's stable word, then the sentence; no value echoed). */
const TRACE_PROBLEM: Record<TraceProblem, string> = {
  too_few_points: `plot.trace needs at least ${TRACE_MIN_POINTS} corners`,
  too_many_points: `plot.trace has more than ${TRACE_MAX_POINTS} corners`,
  not_a_coordinate: "plot.trace corners must be { lat, lng } in degrees",
  repeated_point: "plot.trace has the same corner twice",
  sides_cross: "plot.trace sides cross; trace the plot's edge in order",
  too_small: "plot.trace is too small to be a plot",
};

/**
 * The plot (metres) the options must fit: `w`, `d` and an optional `bearingDeg` (0 up to 360, clockwise from north), plus
 * the plot step's fields (ACA-3919):
 *
 *   source          `satellite` (traced on the map), `site_plan` (measured on an uploaded plan) or `typed`; absent = typed
 *   trace           satellite only: 3 to 64 corners `{ lat, lng }`. The server works out `w`, `d`, `bearingDeg` and
 *                   `areaSqm` from them (`plotFromTrace`); sizes the client sent alongside are not trusted
 *   sitePlanFileId  site plan only: the uploaded file (`fil_…`, purpose `planner_site_plan`); `w` and `d` are the sizes the
 *                   person measured on it
 *   rented          whether the academy rents the plot
 *   gates           how many ways in the plot has, 0 to 20
 *
 * `areaSqm` may come back as the client read it (a plot echoed from a read); it is always worked out again, never kept as
 * sent. A trace on a typed or site plan plot, or a file on a typed or traced one, is refused rather than dropped.
 */
export function parsePlot(raw: unknown): PlanPlot {
  const p = new Problems();
  if (!isObj(raw)) {
    p.add("plot must be an object with w and d in metres");
    p.done();
  }
  const o = raw as Obj;
  unknownKeys(
    o,
    ["w", "d", "bearingDeg", "source", "trace", "areaSqm", "sitePlanFileId", "rented", "gates"],
    "plot",
    p,
  );
  let source: PlotSource | undefined;
  if (o.source !== undefined && o.source !== null) {
    if (typeof o.source !== "string" || !(PLOT_SOURCES as readonly string[]).includes(o.source))
      p.add("plot.source must be satellite, site_plan or typed");
    else source = o.source as PlotSource;
  }
  const traced = source === "satellite";
  const fromPlan = source === "site_plan";

  let rented: boolean | undefined;
  if (o.rented !== undefined && o.rented !== null) {
    if (typeof o.rented !== "boolean") p.add("plot.rented must be true or false");
    else rented = o.rented;
  }
  let gates: number | undefined;
  if (o.gates !== undefined && o.gates !== null) {
    if (!Number.isInteger(o.gates) || (o.gates as number) < 0 || (o.gates as number) > MAX_GATES)
      p.add(`plot.gates must be a whole number from 0 to ${MAX_GATES}`);
    else gates = o.gates as number;
  }
  const extras = {
    ...(rented !== undefined ? { rented } : {}),
    ...(gates !== undefined ? { gates } : {}),
  };

  if (!traced && o.trace !== undefined && o.trace !== null)
    p.add("plot.trace is kept only for a plot traced on the satellite view (source satellite)");
  if (!fromPlan && o.sitePlanFileId !== undefined && o.sitePlanFileId !== null)
    p.add("plot.sitePlanFileId is kept only for a plot measured on a site plan (source site_plan)");

  if (traced) {
    // The trace decides the sizes: what the client worked out is not trusted.
    if (!Array.isArray(o.trace)) {
      p.add("plot.trace must be a list of corners for a plot traced on the satellite view");
      p.done();
    }
    const corners = o.trace as unknown[];
    if (corners.some((c) => isObj(c) && Object.keys(c).some((k) => k !== "lat" && k !== "lng")))
      p.add("plot.trace corners keep lat and lng only");
    const result = plotFromTrace(corners as LatLng[]);
    if (!result.ok) {
      p.add(TRACE_PROBLEM[result.problem]);
      p.done();
    }
    const plot = (result as { ok: true; plot: TracedPlot }).plot;
    if (plot.w > MAX_METRES) p.add(`plot.trace is longer than ${MAX_METRES} metres`);
    p.done();
    return {
      w: plot.w,
      d: plot.d,
      bearingDeg: plot.bearingDeg,
      source: "satellite",
      trace: (corners as LatLng[]).map((c) => ({
        lat: Math.round(c.lat * 1e7) / 1e7,
        lng: Math.round(c.lng * 1e7) / 1e7,
      })),
      areaSqm: plot.areaSqm,
      ...extras,
    };
  }

  const w = metres(o.w, "plot.w", p);
  const d = metres(o.d, "plot.d", p);
  let bearingDeg: number | null = null;
  if (o.bearingDeg !== undefined && o.bearingDeg !== null) {
    if (
      typeof o.bearingDeg !== "number" ||
      !Number.isFinite(o.bearingDeg) ||
      o.bearingDeg < 0 ||
      o.bearingDeg > 360
    )
      p.add("plot.bearingDeg must be 0 to 360 degrees, clockwise from north");
    else bearingDeg = Math.round(o.bearingDeg * 10) / 10;
  }
  let sitePlanFileId: string | undefined;
  if (fromPlan) {
    if (typeof o.sitePlanFileId !== "string" || !tryFromPublicId("file", o.sitePlanFileId))
      p.add(
        "plot.sitePlanFileId must be the uploaded site plan (a file id) for a plot measured on a site plan",
      );
    else sitePlanFileId = o.sitePlanFileId;
  }
  p.done();
  return {
    w: w!,
    d: d!,
    bearingDeg,
    ...(source ? { source } : {}),
    ...(sitePlanFileId ? { sitePlanFileId } : {}),
    ...extras,
  };
}

function parseSpace(raw: unknown, at: string, p: Problems): PlannedSpace | null {
  if (!isObj(raw)) {
    p.add(`${at} must be an object`);
    return null;
  }
  unknownKeys(raw, ["kind", "name", "w", "d", "parts"], at, p);
  let kind: string | null = null;
  if (typeof raw.kind !== "string" || !Object.hasOwn(KINDS, raw.kind))
    p.add(`${at}.kind must be one of the kinds of space the Planner knows`);
  else kind = raw.kind;
  const name = cleanText(raw.name, `${at}.name`, 60, p);
  const w = metres(raw.w, `${at}.w`, p);
  const d = metres(raw.d, `${at}.d`, p);
  let parts: number | undefined;
  if (raw.parts !== undefined && raw.parts !== null) {
    if (!Number.isInteger(raw.parts) || (raw.parts as number) < 1 || (raw.parts as number) > 8)
      p.add(`${at}.parts must be a whole number from 1 to 8`);
    else if ((raw.parts as number) > 1) parts = raw.parts as number;
  }
  if (kind === null || name === null || w === null || d === null) return null;
  return { kind, name, w, d, ...(parts ? { parts } : {}) };
}

/** The layout options: at most one each of A, B and C, each with its spaces (every size a real length in metres). */
export function parseOptions(raw: unknown): ParsedOption[] {
  const p = new Problems();
  if (!Array.isArray(raw)) {
    p.add("options must be a list");
    p.done();
  }
  const list = raw as unknown[];
  if (list.length > OPTION_KEYS.length) p.add("a plan has at most three options: A, B and C");
  const seen = new Set<string>();
  const out: ParsedOption[] = [];
  for (const [i, item] of list.slice(0, OPTION_KEYS.length).entries()) {
    const at = `options[${i}]`;
    if (!isObj(item)) {
      p.add(`${at} must be an object`);
      continue;
    }
    unknownKeys(item, ["key", "label", "spaces"], at, p);
    const key = OPTION_KEYS.find((k) => k === item.key);
    if (!key) p.add(`${at}.key must be A, B or C`);
    else if (seen.has(key)) p.add(`option ${key} is given twice`);
    else seen.add(key);
    const label = cleanText(item.label, `${at}.label`, 60, p);
    if (!Array.isArray(item.spaces)) {
      p.add(`${at}.spaces must be a list`);
      continue;
    }
    if (item.spaces.length > MAX_SPACES_PER_OPTION) {
      p.add(`${at} has more than ${MAX_SPACES_PER_OPTION} spaces`);
      continue;
    }
    const spaces = item.spaces
      .map((s, j) => parseSpace(s, `${at}.spaces[${j}]`, p))
      .filter((s): s is PlannedSpace => s !== null);
    if (key && label !== null && spaces.length === item.spaces.length)
      out.push({ key, label, spaces });
  }
  p.done();
  return out.sort((x, y) => x.key.localeCompare(y.key));
}

// --- assumptions: the academy's own figures (the engine's `Assumptions`, every field optional) ------------------

const int = (v: unknown, field: string, min: number, max: number, p: Problems): number | null => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    p.add(`${field} must be a whole number from ${min} to ${max}`);
    return null;
  }
  return v;
};

/** Money: an integer in minor units (AED 100.00 = 10000), never a fraction. */
const minor = (v: unknown, field: string, p: Problems): number | null =>
  int(v, field, 0, MAX_MINOR, p);

const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;

function parseBookableHours(raw: unknown, p: Problems): BookableHours[] | null {
  if (!Array.isArray(raw) || raw.length > 28) {
    p.add("assumptions.bookableHours must be a list of at most 28 windows");
    return null;
  }
  const out: BookableHours[] = [];
  for (const [i, w] of raw.entries()) {
    const at = `assumptions.bookableHours[${i}]`;
    if (!isObj(w)) {
      p.add(`${at} must be an object`);
      continue;
    }
    unknownKeys(w, ["weekday", "from", "to"], at, p);
    const weekday = int(w.weekday, `${at}.weekday`, 0, 6, p);
    const ok =
      typeof w.from === "string" &&
      typeof w.to === "string" &&
      HHMM.test(w.from) &&
      HHMM.test(w.to);
    if (!ok) p.add(`${at} needs from and to as HH:MM`);
    else if (weekday !== null)
      out.push({
        weekday: weekday as BookableHours["weekday"],
        from: w.from as string,
        to: w.to as string,
      });
  }
  return out;
}

/** A record keyed by a kind of space (`KINDS`) or an option key, each value checked by `one`. */
function keyed<T>(
  raw: unknown,
  field: string,
  allowed: (k: string) => boolean,
  what: string,
  one: (v: unknown, at: string) => T | null,
  p: Problems,
): Record<string, T> | null {
  if (!isObj(raw)) {
    p.add(`${field} must be an object`);
    return null;
  }
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!allowed(k)) {
      p.add(`${field} names ${what} the Planner does not know`);
      continue;
    }
    const x = one(v, `${field}.${k}`);
    if (x !== null) out[k] = x;
  }
  return out;
}

const isKind = (k: string) => Object.hasOwn(KINDS, k);
const isOptionKey = (k: string) => (OPTION_KEYS as readonly string[]).includes(k);
const SCENARIOS = ["base", "cautious"];
const COST_KEYS = [
  "groundRent",
  "coach",
  "frontDeskAndFacilities",
  "utilitiesAndUpkeep",
  "utilitiesPerPadelCourt",
] as const;

/**
 * The academy's own figures, any subset of the engine's `Assumptions`. Money is integer minor units, shares are whole
 * percents, times are HH:MM. The evidence of demand is a separate document (`parseEvidence`) and never mixes in.
 */
export function parseAssumptions(raw: unknown): Partial<Assumptions> {
  const p = new Problems();
  if (!isObj(raw)) {
    p.add("assumptions must be an object");
    p.done();
  }
  const o = raw as Obj;
  const known = [
    "source",
    "currency",
    "bookableHours",
    "sessionMinutes",
    "placesPerSession",
    "sessionsPerMemberPerWeek",
    "padelLessonSharePercent",
    "membershipPerMonth",
    "lessonPricePerPlace",
    "hirePricePerHour",
    "coachHoursPerWeek",
    "weeksPerMonth",
    "costs",
    "scenarios",
    "setUp",
  ];
  unknownKeys(o, known, "assumptions", p);
  const out: Partial<Assumptions> = {};
  const set = <K extends keyof Assumptions>(k: K, v: Assumptions[K] | null) => {
    if (v !== null) (out as Record<string, unknown>)[k] = v;
  };
  if (o.source !== undefined) set("source", cleanText(o.source, "assumptions.source", 120, p));
  if (o.currency !== undefined) {
    if (typeof o.currency !== "string" || !/^[A-Z]{3}$/.test(o.currency))
      p.add("assumptions.currency must be a 3-letter ISO currency code");
    else out.currency = o.currency;
  }
  if (o.bookableHours !== undefined) set("bookableHours", parseBookableHours(o.bookableHours, p));
  if (o.sessionMinutes !== undefined)
    set("sessionMinutes", int(o.sessionMinutes, "assumptions.sessionMinutes", 15, 480, p));
  if (o.placesPerSession !== undefined)
    set(
      "placesPerSession",
      keyed(
        o.placesPerSession,
        "assumptions.placesPerSession",
        isKind,
        "a kind of space",
        (v, at) => int(v, at, 0, 500, p),
        p,
      ),
    );
  if (o.sessionsPerMemberPerWeek !== undefined)
    set(
      "sessionsPerMemberPerWeek",
      int(o.sessionsPerMemberPerWeek, "assumptions.sessionsPerMemberPerWeek", 1, 14, p),
    );
  if (o.padelLessonSharePercent !== undefined)
    set(
      "padelLessonSharePercent",
      int(o.padelLessonSharePercent, "assumptions.padelLessonSharePercent", 0, 100, p),
    );
  for (const k of ["membershipPerMonth", "lessonPricePerPlace", "hirePricePerHour"] as const)
    if (o[k] !== undefined) set(k, minor(o[k], `assumptions.${k}`, p));
  if (o.coachHoursPerWeek !== undefined)
    set("coachHoursPerWeek", int(o.coachHoursPerWeek, "assumptions.coachHoursPerWeek", 1, 80, p));
  if (o.weeksPerMonth !== undefined) {
    const w = o.weeksPerMonth;
    if (typeof w !== "number" || !Number.isFinite(w) || w < 1 || w > 5)
      p.add("assumptions.weeksPerMonth must be a number from 1 to 5");
    else out.weeksPerMonth = w;
  }
  if (o.costs !== undefined) {
    if (!isObj(o.costs)) p.add("assumptions.costs must be an object");
    else {
      unknownKeys(o.costs, COST_KEYS, "assumptions.costs", p);
      const costs: Partial<Assumptions["costs"]> = {};
      for (const k of COST_KEYS)
        if (o.costs[k] !== undefined) {
          const v = minor(o.costs[k], `assumptions.costs.${k}`, p);
          if (v !== null) costs[k] = v;
        }
      // a partial `costs` is kept as the person gave it; the engine's caller fills the rest from its own defaults
      out.costs = costs as Assumptions["costs"];
    }
  }
  if (o.scenarios !== undefined) {
    const s = keyed(
      o.scenarios,
      "assumptions.scenarios",
      (k) => SCENARIOS.includes(k),
      "a scenario",
      (v, at) => {
        if (!isObj(v)) {
          p.add(`${at} must be an object`);
          return null;
        }
        unknownKeys(v, ["hoursBookedPercent", "placesFilledPercent"], at, p);
        const hoursBookedPercent = int(v.hoursBookedPercent, `${at}.hoursBookedPercent`, 0, 100, p);
        const placesFilledPercent = int(
          v.placesFilledPercent,
          `${at}.placesFilledPercent`,
          0,
          100,
          p,
        );
        return hoursBookedPercent === null || placesFilledPercent === null
          ? null
          : { hoursBookedPercent, placesFilledPercent };
      },
      p,
    );
    if (s) out.scenarios = s as Assumptions["scenarios"];
  }
  if (o.setUp !== undefined)
    set(
      "setUp",
      keyed(o.setUp, "assumptions.setUp", isOptionKey, "an option", (v, at) => minor(v, at, p), p),
    );
  p.done();
  return out;
}

// --- evidence of demand: the academy's own counts, typed or confirmed by the person --------------------------------

/** The academy's own waiting list, enquiries and hire requests: counts, and group words, never a person. */
export function parseEvidence(raw: unknown): DemandEvidence {
  const p = new Problems();
  if (!isObj(raw)) {
    p.add("evidence must be an object of counts");
    p.done();
  }
  const o = raw as Obj;
  unknownKeys(o, ["waitingList", "enquiries", "hireRequests", "groups", "period"], "evidence", p);
  const waitingList = int(o.waitingList, "evidence.waitingList", 0, MAX_COUNT, p);
  const enquiries = int(o.enquiries, "evidence.enquiries", 0, MAX_COUNT, p);
  const hireRequests = int(o.hireRequests, "evidence.hireRequests", 0, MAX_COUNT, p);
  let groups: { label: string; count: number }[] | undefined;
  if (o.groups !== undefined) {
    if (!Array.isArray(o.groups) || o.groups.length > 20)
      p.add("evidence.groups must be a list of at most 20 groups");
    else {
      groups = [];
      for (const [i, g] of o.groups.entries()) {
        const at = `evidence.groups[${i}]`;
        if (!isObj(g)) {
          p.add(`${at} must be an object`);
          continue;
        }
        unknownKeys(g, ["label", "count"], at, p);
        const label = cleanText(g.label, `${at}.label`, 60, p);
        const count = int(g.count, `${at}.count`, 0, MAX_COUNT, p);
        if (label !== null && count !== null) groups.push({ label, count });
      }
    }
  }
  const period = o.period === undefined ? undefined : cleanText(o.period, "evidence.period", 60, p);
  p.done();
  return {
    waitingList: waitingList!,
    enquiries: enquiries!,
    hireRequests: hireRequests!,
    ...(groups ? { groups } : {}),
    ...(period ? { period } : {}),
  };
}

/** An empty evidence document: nothing typed yet. */
export const NO_EVIDENCE: DemandEvidence = { waitingList: 0, enquiries: 0, hireRequests: 0 };
