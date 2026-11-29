import { KINDS } from "../model/kinds";
import { compareToDemand, type DemandEvidence } from "./demand";
import {
  evaluateOption,
  type Assumptions,
  type MoneyField,
  type MoneyOrigin,
  type OptionEvaluation,
  type Scenario,
} from "./economics";
import {
  fitOption,
  hasEveryPlace,
  packOption,
  plotFrame,
  withConceptLine,
  type FitRules,
  type PositionedOption,
} from "./fit";
import { openingKit, type KitItem } from "./kit";
import {
  RULE_SETS,
  RUN_OFFS,
  SET_IN_YOUR_RULE_SET,
  SUN_GUIDANCE,
  ruleFor,
  runOffFor,
} from "./rules";
import { draftTimetable, isSessionSpace, type BookableHours, type Weekday } from "./timetable";
import { CONCEPT_LINE, type PlanFinding, type PlanPlot } from "./types";

/*
 * Planner row P9: the planning pack as a plain document model. Pure data a console or PDF renderer draws; nothing here renders,
 * reads a clock or holds a person. It carries places, sizes, assumptions and totals only (brief rule 7), the concept line on the
 * pack and on every page (rule 1), capacity and demand as two separate pages' worth of figures (rule 3) and every money figure
 * with its origin (rule 5). The pack is JSON safe: no undefined, no Date, no function.
 *
 * Positions: when every space carries its own place (`x`, `y` in metres from the plot's corner, x along the long side) the plan
 * page draws those. Otherwise it draws the packing rule of `fit.ts` (`packOption`), the same placement the fit check and the 3D
 * model use, and `w` and `d` are the space as it lies on the plot (a space turned a quarter has them swapped). A space the packing
 * refuses is listed with `placed: false` and no position, and the findings page says why.
 */

/** One drawing unit of the plan page is this many metres, on every pack, so two packs draw at the same scale. */
export const PLAN_METRES_PER_UNIT = 1;

export interface PackInput {
  /** The plan's own name (a place, e.g. "Al Ain North"). Never a person. */
  planName: string;
  plot: PlanPlot;
  option: PositionedOption;
  assumptions: Assumptions;
  /** The academy's own waiting lists, enquiries and hire requests. */
  evidence: DemandEvidence;
  /** Bookable hours for the timetable; the assumptions' own when left out. */
  hours?: BookableHours[];
  /** Rule sets and run-offs in place of the sample ones (the loader seam). */
  rules?: FitRules;
  /** Kit lines the academy adds to the opening kit (quantities only). */
  kitExtras?: KitItem[];
}

export interface PackPageBase {
  /** 1-based, in order. */
  page: number;
  title: string;
  conceptLine: string;
}

export interface CoverPage extends PackPageBase {
  kind: "cover";
  lines: string[];
}

export interface PlanRect {
  /** The space's name on the plan. */
  label: string;
  kind: string;
  kindLabel: string;
  /** Metres along the plot's long side and across. */
  w: number;
  d: number;
  /** Metres from the plot's corner; null when the space has no place on the plan. */
  x: number | null;
  y: number | null;
  placed: boolean;
  parts: number;
  sizeText: string;
}

export interface PlanPage extends PackPageBase {
  kind: "plan";
  /** The plot in metres: `along` is its long side. */
  plot: { along: number; across: number; bearingDeg: number | null; bearingText: string };
  scale: { metresPerUnit: number; text: string };
  spaces: PlanRect[];
}

export interface Still3dPage extends PackPageBase {
  kind: "still3d";
  optionKey: string;
  camera: "overview";
  caption: string;
}

export interface MoneyLine {
  field: MoneyField;
  label: string;
  /** Integer minor units. */
  minor: number;
  /** "AED 308,800.00". */
  text: string;
  origin: MoneyOrigin;
}

export interface CaseFigures {
  scenario: Scenario;
  ratesText: string;
  footballSessionsPerWeek: number;
  placesOfferedPerWeek: number;
  padelHoursPerWeek: number;
  padelLessonHoursPerWeek: number;
  padelHireHoursPerWeek: number;
  coachedHoursPerWeek: number;
  membersItCanHold: number;
  coachesNeeded: number;
  money: MoneyLine[];
  monthsToEarnBack: number | null;
  monthsText: string;
  notCounted: string[];
}

export interface NumbersPage extends PackPageBase {
  kind: "numbers";
  currency: string;
  assumptionsSource: string;
  cases: CaseFigures[];
}

export interface DemandCase {
  scenario: Scenario;
  capacity: {
    membersItCanHold: number;
    placesOfferedPerWeek: number;
    footballSessionsPerWeek: number;
    padelHoursBookedPerWeek: number;
    source: string;
  };
  demand: {
    waitingList: number;
    enquiries: number;
    hireRequests: number;
    period: string | null;
    /** Group words with their counts as text only, e.g. "U10 Boys: 14 on the waiting list". */
    groupCountsText: string[];
    source: string;
  };
  sentence: string;
}

export interface DemandPage extends PackPageBase {
  kind: "demand";
  note: string;
  cases: DemandCase[];
}

export interface KitLine {
  item: string;
  quantity: number;
  suppliedBy: "academorix" | "partner";
  places: string[];
}

export interface FindingsPage extends PackPageBase {
  kind: "findings";
  findings: PlanFinding[];
  /** Quantities only, never a price. */
  kit: KitLine[];
}

export interface TimetableRow {
  label: string;
  kind: string;
  slotsPerWeek: number;
  bookedPerWeekBase: number | null;
  bookedPerWeekCautious: number | null;
}

export interface TimetablePage extends PackPageBase {
  kind: "timetable";
  sessionMinutes: number;
  hoursText: string[];
  rows: TimetableRow[];
  totalSlotsPerWeek: number;
  totalBookedPerWeekBase: number | null;
  totalBookedPerWeekCautious: number | null;
}

export interface RuleLine {
  kindLabel: string;
  /** The rule set's source, or null for a line with no rule. */
  source: string | null;
  /** ISO date the figures were read, or null when there is no rule. */
  readOn: string | null;
  text: string;
}

export interface RulesPage extends PackPageBase {
  kind: "rules";
  lines: RuleLine[];
  guidance: string;
  assumptionsSource: string;
}

export type PackPage =
  | CoverPage
  | PlanPage
  | Still3dPage
  | NumbersPage
  | DemandPage
  | FindingsPage
  | TimetablePage
  | RulesPage;

export interface PlanningPack {
  title: string;
  conceptLine: string;
  generatedFor: { optionKey: string; planName: string };
  pages: PackPage[];
}

/** Up to two decimals, no trailing zeros: 17.07, 34.75, 8. */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Integer minor units as "AED 308,800.00": integer arithmetic, no float ever holds money. */
export function formatMinor(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError(`Money is a whole number of minor units, not ${minor}`);
  }
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const cents = String(abs % 100).padStart(2, "0");
  return `${currency} ${sign}${grouped(Math.floor(abs / 100))}.${cents}`;
}

const MONEY_LABELS: Record<MoneyField, string> = {
  incomeFootball: "Football income a month",
  incomePadelLessons: "Padel lessons income a month",
  incomePadelHire: "Padel hire income a month",
  incomePadel: "Padel income a month",
  incomeTotal: "Income a month",
  runningCosts: "Running costs a month",
  leftAMonth: "Left a month",
  setUp: "Set-up",
};

const PADEL_FIELDS = new Set<MoneyField>(["incomePadelLessons", "incomePadelHire", "incomePadel"]);

function moneyLines(ev: OptionEvaluation): MoneyLine[] {
  const fields = (Object.keys(MONEY_LABELS) as MoneyField[]).filter(
    (f) => !PADEL_FIELDS.has(f) || ev.padelCourts > 0,
  );
  const lines: MoneyLine[] = [];
  for (const field of fields) {
    const minor = ev[field];
    // The set-up is the academy's own estimate and may be missing: then no line, never a made-up zero.
    if (minor === null) continue;
    lines.push({
      field,
      label: MONEY_LABELS[field],
      minor,
      text: formatMinor(minor, ev.currency),
      origin: ev.origins[field],
    });
  }
  return lines;
}

function monthsText(ev: OptionEvaluation): string {
  if (ev.monthsToEarnBack !== null)
    return `${fmt(ev.monthsToEarnBack)} months to earn back the set-up`;
  if (ev.setUp === null) return "No set-up figure was given, so there is no time to earn it back";
  return "What is left a month is not above zero, so the set-up is not earned back";
}

function caseFigures(ev: OptionEvaluation): CaseFigures {
  return {
    scenario: ev.scenario,
    ratesText: `${ev.rates.hoursBookedPercent}% of hours booked and ${ev.rates.placesFilledPercent}% of places filled`,
    footballSessionsPerWeek: ev.footballSessionsPerWeek,
    placesOfferedPerWeek: ev.placesOfferedPerWeek,
    padelHoursPerWeek: ev.padelHoursBookedPerWeek,
    padelLessonHoursPerWeek: ev.padelLessonHoursPerWeek,
    padelHireHoursPerWeek: ev.padelHireHoursPerWeek,
    coachedHoursPerWeek: ev.coachedHoursPerWeek,
    membersItCanHold: ev.membersItCanHold,
    coachesNeeded: ev.coachesNeeded,
    money: moneyLines(ev),
    monthsToEarnBack: ev.monthsToEarnBack,
    monthsText: monthsText(ev),
    notCounted: [...ev.notCounted],
  };
}

const kindLabel = (kind: string): string => KINDS[kind]?.label ?? kind;

const usable = (s: { w: number; d: number }): boolean =>
  Number.isFinite(s.w) && Number.isFinite(s.d) && s.w > 0 && s.d > 0;

/** Metres to the millimetre, so a packed place carries no float drift. */
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function planPage(
  plot: PlanPlot,
  option: PositionedOption,
  rules: FitRules,
): Omit<PlanPage, "page" | "conceptLine"> {
  const frame = plotFrame(plot);
  const { along, across } = frame;
  const bearing = isFiniteNumber(plot.bearingDeg) ? plot.bearingDeg : null;
  const usableSpaces = option.spaces.filter(usable);
  const explicit = hasEveryPlace(usableSpaces);
  // Without every place given, the packing rule places them (the body is the zone less its run-off).
  const packed = explicit
    ? null
    : new Map(
        packOption(frame, usableSpaces, rules.runOffs ?? RUN_OFFS).placed.map((p) => [p.index, p]),
      );
  const spaces: PlanRect[] = usableSpaces.map((s, index) => {
    const zone = packed?.get(index);
    const placed = explicit || zone !== undefined;
    return {
      label: s.name,
      kind: s.kind,
      kindLabel: kindLabel(s.kind),
      w: zone ? r3(zone.along - 2 * zone.runOff) : s.w,
      d: zone ? r3(zone.across - 2 * zone.runOff) : s.d,
      x: zone ? r3(zone.x + zone.runOff) : explicit ? (s.x as number) : null,
      y: zone ? r3(zone.y + zone.runOff) : explicit ? (s.y as number) : null,
      placed,
      parts: Math.max(1, Math.floor(s.parts ?? 1)),
      sizeText: `${fmt(s.w)} x ${fmt(s.d)} m`,
    };
  });
  return {
    kind: "plan",
    title: "The plan to scale",
    plot: {
      along,
      across,
      bearingDeg: bearing,
      bearingText:
        bearing === null
          ? "Bearing of the long side not set"
          : `The long side runs at ${fmt(bearing)} degrees clockwise from north`,
    },
    scale: {
      metresPerUnit: PLAN_METRES_PER_UNIT,
      text: `One drawing unit is ${fmt(PLAN_METRES_PER_UNIT)} m; the plot is ${fmt(along)} x ${fmt(across)} m`,
    },
    spaces,
  };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function hoursText(hours: BookableHours[]): string[] {
  const dayName = (d: Weekday) => WEEKDAYS[d] ?? String(d);
  return [...hours]
    .sort((a, b) => a.weekday - b.weekday || a.from.localeCompare(b.from))
    .map((h) => `${dayName(h.weekday)} ${h.from} to ${h.to}`);
}

function rulesLines(option: PositionedOption, rules: FitRules): RuleLine[] {
  const sets = rules.sets ?? RULE_SETS;
  const runOffs = rules.runOffs ?? RUN_OFFS;
  const kinds = [...new Set(option.spaces.map((s) => s.kind))];
  const lines: RuleLine[] = [];
  for (const kind of kinds) {
    const label = kindLabel(kind);
    const rule = ruleFor(kind, sets);
    if (rule) {
      const hasWidth = rule.d > 0;
      const size = hasWidth
        ? `${fmt(Math.max(rule.w, rule.d))} x ${fmt(Math.min(rule.w, rule.d))} m`
        : `${fmt(rule.w)} m long`;
      lines.push({
        kindLabel: label,
        source: rule.source,
        readOn: rule.readOn,
        text: `${label}: ${size} (${rule.note})`,
      });
    } else if (option.spaces.some((s) => s.kind === kind && isSessionSpace(s))) {
      lines.push({
        kindLabel: label,
        source: null,
        readOn: null,
        text: `${label}: size rule. ${SET_IN_YOUR_RULE_SET}.`,
      });
    }
    const runOff = runOffFor(kind, runOffs);
    if (runOff) {
      lines.push({
        kindLabel: label,
        source: runOff.source,
        readOn: runOff.readOn,
        text: `${label}: ${runOff.note}`,
      });
    }
  }
  return lines;
}

/** Group words stay inside a sentence of counts; no group is a field of its own. */
const groupCountsText = (groups: { label: string; count: number }[]): string[] =>
  groups.map((g) => `${g.label}: ${g.count} on the waiting list`);

export function buildPlanningPack(input: PackInput): PlanningPack {
  const { plot, option, assumptions } = input;
  const planName = input.planName.trim();
  const rules = input.rules ?? {};
  const hours = input.hours ?? assumptions.bookableHours;
  const optionWord = `Option ${option.key}`;
  const page = <T extends Omit<PackPage, "page" | "conceptLine">>(n: number, body: T) => ({
    ...body,
    page: n,
    conceptLine: CONCEPT_LINE,
  });

  const base = evaluateOption(option, assumptions, "base");
  const cautious = evaluateOption(option, assumptions, "cautious");
  const evaluations = [base, cautious];

  const timetableAt = (rates: OptionEvaluation) =>
    draftTimetable(option, hours, assumptions.sessionMinutes, rates.rates.hoursBookedPercent);
  const ttBase = timetableAt(base);
  const ttCautious = timetableAt(cautious);

  const plan = planPage(plot, option, rules);
  const findings = fitOption(plot, option, rules);
  const kit = openingKit(option, input.kitExtras ?? []);

  const pages: PackPage[] = [
    page(1, {
      kind: "cover",
      title: "Planning pack",
      lines: [
        `${planName}, ${optionWord}: ${option.label}`,
        `Plot ${fmt(plan.plot.along)} x ${fmt(plan.plot.across)} m`,
        `Figures typed by the academy: ${assumptions.source}`,
      ],
    }),
    page(2, plan),
    page(3, {
      kind: "still3d",
      title: "The 3D still",
      optionKey: option.key,
      camera: "overview",
      caption: `${optionWord}, ${option.label}: an overview of the layout on the plot. A picture of the concept.`,
    }),
    page(4, {
      kind: "numbers",
      title: "The numbers",
      currency: assumptions.currency,
      assumptionsSource: assumptions.source,
      cases: evaluations.map(caseFigures),
    }),
    page(5, {
      kind: "demand",
      title: "Demand apart from capacity",
      note: "Capacity is what the layout can hold. Demand is your own waiting lists, enquiries and hire requests. They are shown apart and never added up.",
      cases: evaluations.map((ev): DemandCase => {
        const c = compareToDemand(ev, input.evidence);
        return {
          scenario: ev.scenario,
          capacity: {
            membersItCanHold: c.capacity.membersItCanHold,
            placesOfferedPerWeek: c.capacity.placesOfferedPerWeek,
            footballSessionsPerWeek: c.capacity.footballSessionsPerWeek,
            padelHoursBookedPerWeek: c.capacity.padelHoursBookedPerWeek,
            source: c.capacity.capacitySource,
          },
          demand: {
            waitingList: c.demand.waitingList,
            enquiries: c.demand.enquiries,
            hireRequests: c.demand.hireRequests,
            period: c.demand.period,
            groupCountsText: groupCountsText(c.demand.groups),
            source: c.demand.demandSource,
          },
          sentence: c.sentence,
        };
      }),
    }),
    page(6, {
      kind: "findings",
      title: "Findings and the opening kit",
      findings: findings.map((f) => ({ ...f })),
      kit: kit.map((k) => ({
        item: k.item,
        quantity: k.quantity,
        suppliedBy: k.suppliedBy,
        places: [...k.places],
      })),
    }),
    page(7, {
      kind: "timetable",
      title: "The draft timetable",
      sessionMinutes: assumptions.sessionMinutes,
      hoursText: hoursText(hours),
      rows: ttBase.spaces.map((s, i) => ({
        label: s.name,
        kind: s.kind,
        slotsPerWeek: s.slotsPerWeek,
        bookedPerWeekBase: s.bookedPerWeek,
        bookedPerWeekCautious: ttCautious.spaces[i]?.bookedPerWeek ?? null,
      })),
      totalSlotsPerWeek: ttBase.totalSlotsPerWeek,
      totalBookedPerWeekBase: ttBase.totalBookedPerWeek,
      totalBookedPerWeekCautious: ttCautious.totalBookedPerWeek,
    }),
    page(8, {
      kind: "rules",
      title: "The rule sets used",
      lines: rulesLines(option, rules),
      guidance: SUN_GUIDANCE,
      assumptionsSource: assumptions.source,
    }),
  ];

  return {
    title: `Planning pack: ${planName}, ${optionWord}`,
    conceptLine: CONCEPT_LINE,
    generatedFor: { optionKey: option.key, planName },
    pages,
  };
}

const scenarioWord = (s: Scenario): string => (s === "base" ? "Base case" : "Cautious case");

function pageLines(p: PackPage): string[] {
  const head = `${p.page}. ${p.title}`;
  switch (p.kind) {
    case "cover":
      return [head, ...p.lines];
    case "plan":
      return [
        head,
        p.scale.text,
        p.plot.bearingText,
        ...p.spaces.map(
          (s) =>
            `${s.label} (${s.kindLabel}): ${s.sizeText}${
              s.placed
                ? `, at ${fmt(s.x as number)} m along and ${fmt(s.y as number)} m across`
                : ", no place on the plan"
            }`,
        ),
      ];
    case "still3d":
      return [head, p.caption];
    case "numbers":
      return [
        head,
        `Figures from: ${p.assumptionsSource}`,
        ...p.cases.flatMap((c) => [
          `${scenarioWord(c.scenario)}: ${c.ratesText}`,
          `Football sessions a week: ${c.footballSessionsPerWeek}; places offered a week: ${grouped(c.placesOfferedPerWeek)}`,
          `Padel hours booked a week: ${c.padelHoursPerWeek} (${c.padelLessonHoursPerWeek} lessons, ${c.padelHireHoursPerWeek} hire)`,
          `Coached hours a week: ${c.coachedHoursPerWeek}; coaches: ${c.coachesNeeded}`,
          `Members it can hold: ${grouped(c.membersItCanHold)}`,
          ...c.money.map((m) => `${m.label}: ${m.text} (${m.origin})`),
          c.monthsText,
          ...c.notCounted.map((n) => `${n} has no places figure, so it adds nothing`),
        ]),
      ];
    case "demand":
      return [
        head,
        p.note,
        ...p.cases.flatMap((c) => [
          `${scenarioWord(c.scenario)}`,
          `Capacity: ${grouped(c.capacity.membersItCanHold)} members, ${grouped(c.capacity.placesOfferedPerWeek)} places a week (${c.capacity.source})`,
          `Demand: waiting list ${c.demand.waitingList}, enquiries ${c.demand.enquiries}, hire requests ${c.demand.hireRequests}${c.demand.period ? `, ${c.demand.period}` : ""} (${c.demand.source})`,
          ...c.demand.groupCountsText,
          c.sentence,
        ]),
      ];
    case "findings":
      return [
        head,
        ...p.findings.map((f) => `${f.message}${f.source ? ` Source: ${f.source}.` : ""}`),
        "Opening kit (quantities only)",
        ...p.kit.map(
          (k) =>
            `${k.quantity} x ${k.item}, supplied by ${k.suppliedBy === "academorix" ? "Academorix" : "a partner"}${k.places.length > 0 ? ` (${k.places.join(", ")})` : ""}`,
        ),
      ];
    case "timetable":
      return [
        head,
        `Sessions of ${p.sessionMinutes} minutes`,
        ...p.hoursText,
        ...p.rows.map(
          (r) =>
            `${r.label}: ${r.slotsPerWeek} sessions a week${r.bookedPerWeekBase !== null ? `, ${r.bookedPerWeekBase} booked (base), ${r.bookedPerWeekCautious ?? 0} booked (cautious)` : ""}`,
        ),
        `All spaces: ${p.totalSlotsPerWeek} sessions a week`,
      ];
    case "rules":
      return [
        head,
        ...p.lines.map((l) =>
          l.source ? `${l.text}. Source: ${l.source}, read on ${l.readOn}.` : l.text,
        ),
        p.guidance,
        `Assumptions: ${p.assumptionsSource}`,
      ];
  }
}

/** The pack as flat text for a plain export; the concept line comes once, last. */
export function packLines(pack: PlanningPack): string[] {
  const lines = [pack.title, ...pack.pages.flatMap(pageLines)];
  return withConceptLine(lines);
}
