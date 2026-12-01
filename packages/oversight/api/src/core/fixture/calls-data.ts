import type { CallerRelation, ComplaintTopic } from "../../contracts/calls";
import { BASE_ACADEMIES, LEAVES, type AcademyKey, type LeafSlot, type OfficialKey } from "./base";

/*
 * What the call centre keeps in the demo (board CcCallCentre): complaints logged, operators the
 * register did not know, and safety calls. None of it holds a text, a name or a number as typed:
 * a complaint keeps its topic, who logged it and when; a callback number is kept masked; a safety
 * call is a time and a count.
 */

export interface StoredComplaint {
  id: string;
  academy: AcademyKey;
  relation: CallerRelation;
  topic: ComplaintTopic;
  on: string;
  by: OfficialKey;
  status: "passed_to_licensing" | "answered_by_academy" | "logged";
  closed: boolean;
  callback: string | null;
  /** The day the academy is told by, when the caller agreed; `null` when they did not. */
  academyTold: string | null;
  /** The call it was logged on (`CALL-2026-0007`), when it was logged on one. */
  callId?: string;
}

export interface StoredUnlicensed {
  callId?: string;
  id: string;
  at: string;
  by: OfficialKey;
  callback: string | null;
}

export interface StoredSafetyCall {
  callId?: string;
  id: string;
  at: string;
  by: OfficialKey;
  academy: AcademyKey | null;
  handling: "transferred" | "self";
}

export interface CallsState {
  complaints: StoredComplaint[];
  unlicensed: StoredUnlicensed[];
  safety: StoredSafetyCall[];
}

export const freshCallsState = (): CallsState => ({ complaints: [], unlicensed: [], safety: [] });

/** The complaints about an academy the sample world already holds (board CcCallCentre). */
export const SEED_COMPLAINTS: readonly (Omit<StoredComplaint, "callback" | "academyTold"> & {
  serial: string;
})[] = [
  {
    id: "",
    serial: "2026-0331",
    academy: "karate",
    relation: "parent_or_guardian",
    topic: "fees_refunds",
    on: "2026-10-28",
    by: "call_centre",
    status: "passed_to_licensing",
    closed: true,
  },
  {
    id: "",
    serial: "2026-0297",
    academy: "karate",
    relation: "parent_or_guardian",
    topic: "facilities",
    on: "2026-10-09",
    by: "call_centre",
    status: "answered_by_academy",
    closed: true,
  },
];

/** The serial of the next complaint: after the sample world's, one for each logged here. */
export const nextComplaintSerial = (state: CallsState) =>
  `2026-${String(332 + state.complaints.length).padStart(4, "0")}`;

/** Safety calls that add to a set of areas: the academy's own area, or everywhere when unnamed. */
export function safetyCallsIn(state: CallsState | undefined, leaves: readonly LeafSlot[]): number {
  const all = LEAVES.every((l) => leaves.includes(l));
  return (state?.safety ?? []).filter((c) =>
    c.academy ? leaves.includes(BASE_ACADEMIES[c.academy].leaf) : all,
  ).length;
}

/** Safety calls in which the caller named this academy. */
export const safetyCallsOf = (state: CallsState | undefined, academy: AcademyKey) =>
  (state?.safety ?? []).filter((c) => c.academy === academy).length;

/** Alerts the call centre raised: an unlicensed operator and a safety call are each one serious one. */
export const callAlerts = (state: CallsState | undefined) =>
  (state?.unlicensed.length ?? 0) + (state?.safety.length ?? 0);

/**
 * A number as typed, kept masked: the first two groups and the last stay, the middle is hidden
 * (`+971 50 000 0047` → `+971 50 ••• 0047`); a short or ungrouped number keeps its last four digits.
 */
export function maskPhone(raw: string): string {
  const tokens = raw.trim().split(/\s+/);
  if (tokens.length >= 4)
    return tokens
      .map((t, i) => (i < 2 || i === tokens.length - 1 ? t : t.replace(/\d/g, "•")))
      .join(" ");
  const digits = raw.replace(/\D/g, "");
  return `${"•".repeat(Math.max(3, digits.length - 4))} ${digits.slice(-4)}`;
}

/** A number that cannot be a phone number: fewer than seven digits, or letters among them. */
export const isPhone = (raw: string) =>
  /^[+\d][\d\s()-]*$/.test(raw.trim()) && raw.replace(/\D/g, "").length >= 7;

/** A free text that holds contact details: an address, or a run of digits that is a number. */
export const holdsContact = (text: string) => /@|\d[\d\s()-]{6,}\d/.test(text);
