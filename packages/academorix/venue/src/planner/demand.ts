import type { OptionEvaluation, Scenario } from "./economics";
import { CONCEPT_LINE } from "./types";

/*
 * Planner row P5: evidence of demand shown apart from capacity (the brief's rule 3). The two are separate objects that never
 * share a field, and the only sentence that meets them says so in plain words. Evidence is the academy's OWN waiting lists,
 * enquiries and hire requests, passed in as numbers; no other academy's figure and no benchmark exists anywhere in this file.
 * Nothing here holds a name: group labels are group words ("U10 Boys"), counts are counts.
 */

export interface DemandEvidence {
  /** People on the academy's own waiting lists for the sport the option serves. */
  waitingList: number;
  /** Enquiries received (e.g. for places), in the period the academy chose. */
  enquiries: number;
  /** Hire requests received, in the same period. */
  hireRequests: number;
  /** The waiting list by group, as the academy keeps it (group words only, never a person). */
  groups?: { label: string; count: number }[];
  /** The period the enquiries and hire requests cover, in the academy's words (e.g. "last month"). */
  period?: string;
}

/** What the layout can hold: from the layout and the academy's assumptions only. */
export interface CapacityView {
  optionKey: string;
  scenario: Scenario;
  membersItCanHold: number;
  placesOfferedPerWeek: number;
  footballSessionsPerWeek: number;
  padelHoursBookedPerWeek: number;
  capacitySource: string;
}

/** What the academy's own records show: from its own counts only. */
export interface DemandView {
  waitingList: number;
  enquiries: number;
  hireRequests: number;
  groups: { label: string; count: number }[];
  period: string | null;
  demandSource: string;
}

export interface DemandComparison {
  capacity: CapacityView;
  demand: DemandView;
  /** The one line that names both, never adding them up. */
  sentence: string;
  conceptLine: string;
}

const whole = (n: number, what: string): number => {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`${what} must be a whole number from 0, not ${n}`);
  }
  return n;
};

/** 1120 becomes "1,120", the same on every machine. */
const figure = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export function compareToDemand(
  evaluation: OptionEvaluation,
  evidence: DemandEvidence,
): DemandComparison {
  const waitingList = whole(evidence.waitingList, "The waiting list");
  const groups = (evidence.groups ?? []).map((g) => ({
    label: g.label,
    count: whole(g.count, `The waiting list of ${g.label}`),
  }));
  const capacity: CapacityView = {
    optionKey: evaluation.optionKey,
    scenario: evaluation.scenario,
    membersItCanHold: evaluation.membersItCanHold,
    placesOfferedPerWeek: evaluation.placesOfferedPerWeek,
    footballSessionsPerWeek: evaluation.footballSessionsPerWeek,
    padelHoursBookedPerWeek: evaluation.padelHoursBookedPerWeek,
    capacitySource: `The layout and ${evaluation.assumptionsSource}`,
  };
  const demand: DemandView = {
    waitingList,
    enquiries: whole(evidence.enquiries, "The enquiries"),
    hireRequests: whole(evidence.hireRequests, "The hire requests"),
    groups,
    period: evidence.period ?? null,
    demandSource: "Your own waiting lists, enquiries and hire requests",
  };
  return {
    capacity,
    demand,
    sentence: `${figure(capacity.membersItCanHold)} ${capacity.membersItCanHold === 1 ? "member" : "members"} is what option ${capacity.optionKey} can hold, not what you will get. Your waiting list is ${figure(waitingList)}.`,
    conceptLine: CONCEPT_LINE,
  };
}
