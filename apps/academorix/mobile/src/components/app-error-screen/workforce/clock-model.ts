import type {
  WorkforceClockEvent,
  WorkforceClockKind,
  WorkforceClockWord,
  WorkforcePresencePurpose,
} from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * Clock in and out from the person's phone (ACA-2486): what the next press does, the purpose its
 * presence proof is asked for, and the words for the server's refusals and flags. Pure. Whether the
 * academy requires the phone check is the server's answer (`workforce_presence_proof_required`),
 * never worked out here: until the server says so, a clock-in without the check is offered too.
 */

/**
 * The query for the signed-in person's own latest clock event. A manager (workforce.view / manage)
 * is answered everyone's events in reach without a staff id, so the screen always sends their own.
 */
export const ownLatestClockQuery = (staffId: string): { staffId: string; limit: number } => ({
  staffId,
  limit: 1,
});

/** The person's own latest event from a newest-first page, never a colleague's. */
export function latestOwnClockEvent(
  items: readonly WorkforceClockEvent[],
  staffId: string,
): WorkforceClockEvent | null {
  return items.find((e) => e.staffId === staffId) ?? null;
}

/** In when the person's latest event is an out (or there is none), out after an in. */
export function nextClockKind(last: WorkforceClockEvent | null | undefined): WorkforceClockKind {
  return last?.kind === "in" ? "out" : "in";
}

/** The presence purpose of a clock press. */
export const clockPurpose = (kind: WorkforceClockKind): WorkforcePresencePurpose =>
  kind === "in" ? "clock_in" : "clock_out";

/** A refusal the person can act on, by the server's stable code; null for any other answer. */
export type ClockRefusal =
  | "proof_required"
  | "proof_invalid"
  | "location_required"
  | "not_at_venue"
  | "not_your_shift"
  | "shift_cancelled"
  | "time_invalid"
  | "module_off";

export function clockRefusalOf(code: string | null | undefined): ClockRefusal | null {
  switch (code) {
    case "workforce_presence_proof_required":
      return "proof_required";
    case "workforce_presence_proof_invalid":
      return "proof_invalid";
    case "workforce_location_required":
      return "location_required";
    case "workforce_not_at_venue":
      return "not_at_venue";
    case "workforce_assignment_not_yours":
      return "not_your_shift";
    case "workforce_shift_cancelled":
      return "shift_cancelled";
    case "workforce_clock_time_invalid":
      return "time_invalid";
    case "workforce_module_off":
      return "module_off";
    default:
      return null;
  }
}

export const CLOCK_REFUSAL_KEY: Record<ClockRefusal, AcademorixMessageKey> = {
  proof_required: "mobile.workforce.clock.refusal.proofRequired",
  proof_invalid: "mobile.workforce.clock.refusal.proofInvalid",
  location_required: "mobile.workforce.clock.refusal.locationRequired",
  not_at_venue: "mobile.workforce.clock.refusal.notAtVenue",
  not_your_shift: "mobile.workforce.clock.refusal.notYourShift",
  shift_cancelled: "mobile.workforce.clock.refusal.shiftCancelled",
  time_invalid: "mobile.workforce.clock.refusal.timeInvalid",
  module_off: "mobile.workforce.clock.refusal.moduleOff",
};

/**
 * Whether the press without the phone check is still offered: never once the server has said the
 * academy requires the check (the person then asks a manager to enter the event).
 */
export const offerWithoutCheck = (proofRequired: boolean): boolean => !proofRequired;

/** The flags worth a word on the person's own latest event, in this order. */
const SHOWN: readonly WorkforceClockWord[] = [
  "late",
  "early",
  "offline",
  "off_site",
  "remote",
  "weak_location",
  "no_shift",
  "manual",
];

export const CLOCK_FLAG_KEY: Record<WorkforceClockWord, AcademorixMessageKey> = {
  late: "mobile.workforce.clock.flag.late",
  early: "mobile.workforce.clock.flag.early",
  offline: "mobile.workforce.clock.flag.offline",
  off_site: "mobile.workforce.clock.flag.offSite",
  remote: "mobile.workforce.clock.flag.remote",
  weak_location: "mobile.workforce.clock.flag.weakLocation",
  no_shift: "mobile.workforce.clock.flag.noShift",
  manual: "mobile.workforce.clock.flag.manual",
  no_venue_pin: "mobile.workforce.clock.flag.noVenuePin",
  duplicate_in: "mobile.workforce.clock.flag.duplicateIn",
  no_open_in: "mobile.workforce.clock.flag.noOpenIn",
};

/** The flags of an event the person sees as words, in a fixed order. */
export function shownClockFlags(flags: readonly WorkforceClockWord[]): WorkforceClockWord[] {
  return SHOWN.filter((f) => flags.includes(f));
}

/** The heading over the press: clocked in since a time, or clocked out. */
export function clockStatusKey(last: WorkforceClockEvent | null | undefined): AcademorixMessageKey {
  if (!last) return "mobile.workforce.clock.status.never";
  return last.kind === "in"
    ? "mobile.workforce.clock.status.inSince"
    : "mobile.workforce.clock.status.outSince";
}

/**
 * The words of the press without the check: beside the phone check it says so ("Clock in without
 * the phone check"); alone it is the plain press ("Clock in").
 */
export function clockPlainKey(
  kind: WorkforceClockKind,
  besideCheck: boolean,
): AcademorixMessageKey {
  if (besideCheck)
    return kind === "in"
      ? "mobile.workforce.clock.withoutCheck.in"
      : "mobile.workforce.clock.withoutCheck.out";
  return kind === "in" ? "mobile.workforce.clock.plain.in" : "mobile.workforce.clock.plain.out";
}

/** The words of the success toast, by kind. */
export const CLOCK_DONE_KEY: Record<WorkforceClockKind, AcademorixMessageKey> = {
  in: "mobile.workforce.clock.done.in",
  out: "mobile.workforce.clock.done.out",
};
