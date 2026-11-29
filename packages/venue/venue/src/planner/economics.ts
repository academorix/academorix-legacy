import { draftTimetable, type BookableHours } from "./timetable";
import { CONCEPT_LINE, type PlanOption } from "./types";

/*
 * Planner row P4: an option compared by sessions, members, staff and money, in a base case and a cautious case. Pure arithmetic
 * on the academy's own figures (`Assumptions`, all passed in). Money is integer minor units (AED 100.00 = 10000); no float ever
 * holds money.
 *
 * Rounding rule, the only one: every figure that is not already whole is rounded half up on integers (`halfUp`), at the step
 * that makes it a whole count or a whole minor unit: booked sessions per space (in `draftTimetable`), members, lesson income,
 * hire income. Coaches are the one exception in kind: a coach is whole, so the hours are covered by rounding UP (a started
 * coach is needed). Months to earn back is rounded half up to one decimal.
 *
 * The brief's sample table (`SAMPLE_ASSUMPTIONS`, `venue-canvas/PLANNER-BRIEF.md`) was drawn by hand; the tests list the figures
 * this formula reproduces exactly and the few it does not.
 */

export type Scenario = "base" | "cautious";

/** Where a money figure comes from. Quotes come with P10 later; here every figure is typed by the academy. */
export type MoneyOrigin = "Your figure" | "Quote";

export interface ScenarioRates {
  /** Whole percent (0 to 100) of the bookable hours that get booked. */
  hoursBookedPercent: number;
  /** Whole percent (0 to 100) of the places offered that get filled. */
  placesFilledPercent: number;
}

export interface Assumptions {
  /** Labels where these figures come from, shown with the result (e.g. "Typed by the academy", or the brief's sample). */
  source: string;
  /** ISO 4217 code of every money figure. */
  currency: string;
  /** Bookable windows of the week; every space has the same hours. */
  bookableHours: BookableHours[];
  sessionMinutes: number;
  /** Places in one session of a space of this kind (a part of a split space counts as one space), by `KINDS` key. */
  placesPerSession: Record<string, number>;
  /** Sessions a member trains in a week. */
  sessionsPerMemberPerWeek: number;
  /** Whole percent of padel hours that are coached lessons; the rest is hire. */
  padelLessonSharePercent: number;
  /** Minor units a month, per member. */
  membershipPerMonth: number;
  /** Minor units for one place in a lesson. */
  lessonPricePerPlace: number;
  /** Minor units for one hour of hire. */
  hirePricePerHour: number;
  /** One coach for each coached hour; a coach covers this many hours a week. */
  coachHoursPerWeek: number;
  /** A month is counted as this many weeks. */
  weeksPerMonth: number;
  /** Costs a month, minor units. */
  costs: {
    groundRent: number;
    coach: number;
    frontDeskAndFacilities: number;
    utilitiesAndUpkeep: number;
    utilitiesPerPadelCourt: number;
  };
  scenarios: Record<Scenario, ScenarioRates>;
  /** The academy's own set-up estimate by option key, minor units. An option with none has no payback. */
  setUp: Record<string, number>;
}

export type MoneyField =
  | "incomeFootball"
  | "incomePadelLessons"
  | "incomePadelHire"
  | "incomePadel"
  | "incomeTotal"
  | "runningCosts"
  | "leftAMonth"
  | "setUp";

export interface OptionEvaluation {
  optionKey: string;
  scenario: Scenario;
  currency: string;
  /** Where the figures were typed (`Assumptions.source`). */
  assumptionsSource: string;
  rates: ScenarioRates;
  footballSessionsPerWeek: number;
  placesOfferedPerWeek: number;
  membersItCanHold: number;
  padelCourts: number;
  padelHoursBookedPerWeek: number;
  padelLessonHoursPerWeek: number;
  padelHireHoursPerWeek: number;
  coachedHoursPerWeek: number;
  coachesNeeded: number;
  /** Money, integer minor units. */
  incomeFootball: number;
  incomePadelLessons: number;
  incomePadelHire: number;
  incomePadel: number;
  incomeTotal: number;
  runningCosts: number;
  leftAMonth: number;
  /** The academy's own estimate; null when none was given for this option. */
  setUp: number | null;
  /** One decimal; null when the set-up is unknown or what is left a month is not above zero. */
  monthsToEarnBack: number | null;
  /** Every money field says where its figure comes from. */
  origins: Record<MoneyField, MoneyOrigin>;
  /** Session spaces that have no places figure in the assumptions; they add nothing and are named here, never hidden. */
  notCounted: string[];
  conceptLine: string;
}

/** Half up on non-negative integers: round(n / d) with x.5 going up, no float. */
const halfUpDiv = (n: number, d: number): number => Math.floor((2 * n + d) / (2 * d));

const PITCH_KINDS = new Set(["football", "futsal"]);

const wholeAtLeast = (value: number, min: number, what: string): number => {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${what} must be a whole number of ${min} or more, not ${value}`);
  }
  return value;
};

const percent = (value: number, what: string): number => {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new RangeError(`${what} must be a whole percent from 0 to 100, not ${value}`);
  }
  return value;
};

export function evaluateOption(
  option: PlanOption,
  assumptions: Assumptions,
  scenario: Scenario,
): OptionEvaluation {
  const a = assumptions;
  const rates = a.scenarios[scenario];
  const hoursBooked = percent(rates.hoursBookedPercent, "The share of hours booked");
  const placesFilled = percent(rates.placesFilledPercent, "The share of places filled");
  const perMember = wholeAtLeast(a.sessionsPerMemberPerWeek, 1, "Sessions a member trains a week");
  const coachCovers = wholeAtLeast(a.coachHoursPerWeek, 1, "Hours a coach covers a week");
  const weeks = wholeAtLeast(a.weeksPerMonth, 1, "Weeks in a month");
  const lessonShare = percent(
    a.padelLessonSharePercent,
    "The share of padel hours that are lessons",
  );

  const timetable = draftTimetable(option, a.bookableHours, a.sessionMinutes, hoursBooked);

  let footballSessions = 0;
  let places = 0;
  let footballMinutes = 0;
  let padelMinutes = 0;
  let padelCourts = 0;
  const notCounted: string[] = [];
  const seenPadel = new Set<string>();
  for (const unit of timetable.spaces) {
    const booked = unit.bookedPerWeek ?? 0;
    const perSession = a.placesPerSession[unit.kind];
    if (PITCH_KINDS.has(unit.kind) && perSession !== undefined) {
      footballSessions += booked;
      footballMinutes += booked * a.sessionMinutes;
      places += booked * perSession;
    } else if (unit.kind === "padel") {
      padelMinutes += booked * a.sessionMinutes;
      const space = unit.partOf ?? unit.name;
      if (!seenPadel.has(space)) {
        seenPadel.add(space);
        padelCourts += 1;
      }
    } else if (!notCounted.includes(unit.partOf ?? unit.name)) {
      notCounted.push(unit.partOf ?? unit.name);
    }
  }
  // Padel hours are whole when a session is a whole hour; otherwise they are counted in whole hours, half up.
  const padelHours = halfUpDiv(padelMinutes, 60);
  const lessonHours = halfUpDiv(padelHours * lessonShare, 100);
  const hireHours = padelHours - lessonHours;

  const members = halfUpDiv(places * placesFilled, 100 * perMember);

  const padelPlaces = a.placesPerSession.padel ?? 0;
  const incomeFootball = members * a.membershipPerMonth;
  const incomePadelLessons = halfUpDiv(
    lessonHours * padelPlaces * placesFilled * a.lessonPricePerPlace * weeks,
    100,
  );
  const incomePadelHire = hireHours * a.hirePricePerHour * weeks;
  const incomePadel = incomePadelLessons + incomePadelHire;
  const incomeTotal = incomeFootball + incomePadel;

  const coachedHours = halfUpDiv(footballMinutes, 60) + lessonHours;
  const coaches = coachedHours === 0 ? 0 : Math.ceil(coachedHours / coachCovers);
  const c = a.costs;
  const runningCosts =
    c.groundRent +
    coaches * c.coach +
    c.frontDeskAndFacilities +
    c.utilitiesAndUpkeep +
    padelCourts * c.utilitiesPerPadelCourt;
  const leftAMonth = incomeTotal - runningCosts;

  const setUp = a.setUp[option.key] ?? null;
  const months = setUp !== null && leftAMonth > 0 ? halfUpDiv(setUp * 10, leftAMonth) / 10 : null;

  const yourFigure: MoneyOrigin = "Your figure";
  return {
    optionKey: option.key,
    scenario,
    currency: a.currency,
    assumptionsSource: a.source,
    rates: { hoursBookedPercent: hoursBooked, placesFilledPercent: placesFilled },
    footballSessionsPerWeek: footballSessions,
    placesOfferedPerWeek: places,
    membersItCanHold: members,
    padelCourts,
    padelHoursBookedPerWeek: padelHours,
    padelLessonHoursPerWeek: lessonHours,
    padelHireHoursPerWeek: hireHours,
    coachedHoursPerWeek: coachedHours,
    coachesNeeded: coaches,
    incomeFootball,
    incomePadelLessons,
    incomePadelHire,
    incomePadel,
    incomeTotal,
    runningCosts,
    leftAMonth,
    setUp,
    monthsToEarnBack: months,
    origins: {
      incomeFootball: yourFigure,
      incomePadelLessons: yourFigure,
      incomePadelHire: yourFigure,
      incomePadel: yourFigure,
      incomeTotal: yourFigure,
      runningCosts: yourFigure,
      leftAMonth: yourFigure,
      setUp: yourFigure,
    },
    notCounted,
    conceptLine: CONCEPT_LINE,
  };
}

const bookable = (weekday: BookableHours["weekday"], from: string, to: string): BookableHours => ({
  weekday,
  from,
  to,
});

/**
 * The brief's sample assumptions (Elite Sports Academy, Al Ain North, 16 Nov 2026): Saturday to Thursday 15:00 to 21:00 and
 * Friday 16:00 to 20:00, so 40 hours a week for every space. For tests and demos only; a real plan passes the academy's own.
 */
export const SAMPLE_ASSUMPTIONS: Assumptions = {
  source: "The Planner brief's sample plan (Elite Sports Academy, Al Ain North)",
  currency: "AED",
  bookableHours: [
    bookable(6, "15:00", "21:00"),
    bookable(0, "15:00", "21:00"),
    bookable(1, "15:00", "21:00"),
    bookable(2, "15:00", "21:00"),
    bookable(3, "15:00", "21:00"),
    bookable(4, "15:00", "21:00"),
    bookable(5, "16:00", "20:00"),
  ],
  sessionMinutes: 60,
  placesPerSession: { football: 14, futsal: 12, padel: 4 },
  sessionsPerMemberPerWeek: 2,
  padelLessonSharePercent: 50,
  membershipPerMonth: 80_000,
  lessonPricePerPlace: 10_000,
  hirePricePerHour: 20_000,
  coachHoursPerWeek: 20,
  weeksPerMonth: 4,
  costs: {
    groundRent: 4_500_000,
    coach: 900_000,
    frontDeskAndFacilities: 1_800_000,
    utilitiesAndUpkeep: 1_200_000,
    utilitiesPerPadelCourt: 300_000,
  },
  scenarios: {
    base: { hoursBookedPercent: 70, placesFilledPercent: 80 },
    cautious: { hoursBookedPercent: 50, placesFilledPercent: 60 },
  },
  setUp: { A: 115_000_000, B: 142_000_000, C: 161_000_000 },
};
