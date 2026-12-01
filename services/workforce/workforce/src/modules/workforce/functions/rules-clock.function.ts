import {
  CLOCK_FLAGS,
  haversineMeters,
  type ClockFlag,
  type ClockKind,
  type GeoPoint,
} from "./rules.function";

/*
 * workforce's clock rules (W6): pure, no I/O, no Encore. `api-clock.ts` reads the shift, the venue
 * pin, the settings and the person's last event, then asks these functions what to record.
 * Position is reduced here to `atVenue` (yes / no / null) and an integer distance in metres: the
 * latitude and longitude go in, are never returned and never leave this module. Exported
 * signatures (keep this block current):
 *
 *   CLOCK_WORDS                  every word an event's `flags` may hold: `CLOCK_FLAGS` from rules.ts plus
 *                                `duplicate_in`, `no_open_in`, `weak_location` (this file's additions)
 *   type ClockWord
 *   type ShiftSpan               { id; startsAt; endsAt }
 *   type ClockShift              ShiftSpan + { offSite; remoteAllowed }
 *   type ClockTimes              { graceMinutes; earlyMinutes; placeRadiusMeters }
 *
 *   PHONE_OFFLINE_AFTER_MS       2 minutes: a phone time older than this is an offline record
 *   PHONE_FUTURE_SKEW_MS         5 minutes: a phone time further ahead is refused
 *   PHONE_MAX_AGE_MS             7 days: a phone time older than this is refused
 *   MANUAL_MAX_AGE_MS            31 days: a manager's entry may not reach further back
 *   MANUAL_FUTURE_SKEW_MS        1 minute: a manager's entry may not be in the future (clock skew)
 *   REASON_MIN / REASON_MAX      10 / 500 characters for a manager's reason
 *
 *   phoneTimeVerdict(phoneSeenAt: Date | null, now: Date)
 *       -> { ok: true; recordedOffline: boolean } | { ok: false; why: "future" | "too_old" }
 *   manualTimeVerdict(at: Date, now: Date): "ok" | "future" | "too_old"
 *   cleanReason(v: unknown): { ok: true; reason: string } | { ok: false; why: "required" | "too_long" }
 *   placeVerdict(input): { atVenue: boolean | null; distanceM: number | null; flags: ClockWord[] }
 *       input = { pin: GeoPoint | null; point: GeoPoint | null; accuracyM: number | null;
 *                 radiusMeters: number }
 *   timingFlags(kind, moment: Date, shift: ShiftSpan, times: ClockTimes): ClockWord[]
 *   consistencyFlags(kind, lastKind: ClockKind | null): ClockWord[]
 *   pickShift(candidates: ShiftSpan[], moment: Date, times: ClockTimes, preferId?: string | null)
 *       -> ShiftSpan | null
 *   type MissingLocation         "flag" | "refuse" (setting `workforce.clock.missingLocation`)
 *   decidePhoneClock(input): { refused: "not_at_venue" | "location_required" | null; recordedOffline;
 *                              atVenue; distanceM; flags }
 *       input.missingLocation (default "flag"): with "refuse", a phone event with no reading at all
 *       (`point` null) is `location_required`; a wide accuracy circle or a venue with no pin is not
 *   orderFlags(flags: Iterable<ClockWord>): ClockWord[]            closed-list order, no duplicates
 */

export const CLOCK_WORDS = [...CLOCK_FLAGS, "duplicate_in", "no_open_in", "weak_location"] as const;
export type ClockWord = ClockFlag | "duplicate_in" | "no_open_in" | "weak_location";

export const PHONE_OFFLINE_AFTER_MS = 2 * 60_000;
export const PHONE_FUTURE_SKEW_MS = 5 * 60_000;
export const PHONE_MAX_AGE_MS = 7 * 86_400_000;
export const MANUAL_MAX_AGE_MS = 31 * 86_400_000;
export const MANUAL_FUTURE_SKEW_MS = 60_000;
export const REASON_MIN = 10;
export const REASON_MAX = 500;

const MINUTE_MS = 60_000;

export interface ShiftSpan {
  id: string;
  startsAt: Date;
  endsAt: Date;
}

export interface ClockShift extends ShiftSpan {
  offSite: boolean;
  remoteAllowed: boolean;
}

export interface ClockTimes {
  graceMinutes: number;
  earlyMinutes: number;
  placeRadiusMeters: number;
}

/** Closed-list order, each word once (a stable order keeps rows and tests predictable). */
export function orderFlags(flags: Iterable<ClockWord>): ClockWord[] {
  const set = new Set(flags);
  return CLOCK_WORDS.filter((w) => set.has(w));
}

/**
 * The phone's own time: absent is fine; more than 5 minutes ahead of the server or older than 7
 * days is refused; older than 2 minutes is an offline record (the event waited on the phone).
 */
export function phoneTimeVerdict(
  phoneSeenAt: Date | null,
  now: Date,
): { ok: true; recordedOffline: boolean } | { ok: false; why: "future" | "too_old" } {
  if (!phoneSeenAt) return { ok: true, recordedOffline: false };
  const age = now.getTime() - phoneSeenAt.getTime();
  if (age < -PHONE_FUTURE_SKEW_MS) return { ok: false, why: "future" };
  if (age > PHONE_MAX_AGE_MS) return { ok: false, why: "too_old" };
  return { ok: true, recordedOffline: age > PHONE_OFFLINE_AFTER_MS };
}

/** A manager's entry: not in the future (a minute of clock skew), not older than 31 days. */
export function manualTimeVerdict(at: Date, now: Date): "ok" | "future" | "too_old" {
  const age = now.getTime() - at.getTime();
  if (age < -MANUAL_FUTURE_SKEW_MS) return "future";
  if (age > MANUAL_MAX_AGE_MS) return "too_old";
  return "ok";
}

/** A manager's reason: 10 to 500 characters once trimmed. */
export function cleanReason(
  v: unknown,
): { ok: true; reason: string } | { ok: false; why: "required" | "too_long" } {
  const t = typeof v === "string" ? v.trim() : "";
  if (t.length < REASON_MIN) return { ok: false, why: "required" };
  if (t.length > REASON_MAX) return { ok: false, why: "too_long" };
  return { ok: true, reason: t };
}

/**
 * The place check. Only the verdict leaves: `distanceM` is whole metres, never a coordinate.
 *  - no venue pin            -> unknown, `no_venue_pin`
 *  - no reading from phone   -> unknown, `weak_location`
 *  - accuracy circle wider than the place radius -> unknown, `weak_location` (distance kept), unless the
 *    venue is out of reach even at the best case (distance - accuracy > radius): then not at the venue
 *  - otherwise               -> at the venue when the distance is within the radius
 */
export function placeVerdict(input: {
  pin: GeoPoint | null;
  point: GeoPoint | null;
  accuracyM: number | null;
  radiusMeters: number;
}): { atVenue: boolean | null; distanceM: number | null; flags: ClockWord[] } {
  if (!input.pin) return { atVenue: null, distanceM: null, flags: ["no_venue_pin"] };
  if (!input.point) return { atVenue: null, distanceM: null, flags: ["weak_location"] };
  const distanceM = Math.round(haversineMeters(input.pin, input.point));
  if (input.accuracyM !== null && input.accuracyM > input.radiusMeters) {
    // A wide accuracy circle only means "unknown" while it could still reach the venue: a phone that is
    // outside even at its best case cannot pass by sending a huge accuracy.
    if (distanceM - input.accuracyM > input.radiusMeters)
      return { atVenue: false, distanceM, flags: [] };
    return { atVenue: null, distanceM, flags: ["weak_location"] };
  }
  return { atVenue: distanceM <= input.radiusMeters, distanceM, flags: [] };
}

/** `late` / `early` for a clock-in against its shift; a clock-out is never timed. */
export function timingFlags(
  kind: ClockKind,
  moment: Date,
  shift: ShiftSpan,
  times: ClockTimes,
): ClockWord[] {
  if (kind !== "in") return [];
  const t = moment.getTime();
  const flags: ClockWord[] = [];
  if (t > shift.startsAt.getTime() + times.graceMinutes * MINUTE_MS) flags.push("late");
  if (t < shift.startsAt.getTime() - times.earlyMinutes * MINUTE_MS) flags.push("early");
  return flags;
}

/**
 * Against the person's last event: an `in` while the last event is an open `in` is `duplicate_in`;
 * an `out` with no open `in` (nothing before, or the last was an `out`) is `no_open_in`.
 */
export function consistencyFlags(kind: ClockKind, lastKind: ClockKind | null): ClockWord[] {
  if (kind === "in") return lastKind === "in" ? ["duplicate_in"] : [];
  return lastKind === "in" ? [] : ["no_open_in"];
}

/**
 * The shift a clock event belongs to when none was named: among the person's live shifts, those
 * whose window (start - early to end + grace) holds the moment. One candidate is the answer;
 * with several, the preferred one (the shift of the open clock-in, for a clock-out) if present,
 * else the one starting closest to the moment (earlier id on a tie).
 */
export function pickShift(
  candidates: readonly ShiftSpan[],
  moment: Date,
  times: ClockTimes,
  preferId?: string | null,
): ShiftSpan | null {
  const t = moment.getTime();
  const inWindow = candidates.filter(
    (s) =>
      t >= s.startsAt.getTime() - times.earlyMinutes * MINUTE_MS &&
      t <= s.endsAt.getTime() + times.graceMinutes * MINUTE_MS,
  );
  if (inWindow.length === 0) return null;
  const preferred = preferId ? inWindow.find((s) => s.id === preferId) : undefined;
  if (preferred) return preferred;
  return [...inWindow].sort(
    (a, b) =>
      Math.abs(a.startsAt.getTime() - t) - Math.abs(b.startsAt.getTime() - t) ||
      (a.id < b.id ? -1 : 1),
  )[0]!;
}

export interface PhoneClockInput {
  kind: ClockKind;
  /** The server's time (`at`). */
  now: Date;
  /** The phone's own time, already accepted by `phoneTimeVerdict`. */
  phoneSeenAt: Date | null;
  /** The phone's reading, or null when it sent none. Dropped here: never stored or returned. */
  point: GeoPoint | null;
  accuracyM: number | null;
  /** The shift's venue pin; null when it has none, or when there is no shift. */
  pin: GeoPoint | null;
  shift: ClockShift | null;
  /** The kind of the person's last event before this one, or null. */
  lastKind: ClockKind | null;
  times: ClockTimes;
  /**
   * What a phone event with no location reading at all does (default "flag": recorded with
   * `weak_location`). "refuse" is the stricter choice an academy may make.
   */
  missingLocation?: MissingLocation;
}

export type MissingLocation = "flag" | "refuse";

export interface PhoneClockDecision {
  /**
   * `not_at_venue` when an own-phone event away from the venue may not be recorded;
   * `location_required` when the phone sent no reading and the academy refuses that.
   */
  refused: "not_at_venue" | "location_required" | null;
  recordedOffline: boolean;
  atVenue: boolean | null;
  distanceM: number | null;
  flags: ClockWord[];
}

/**
 * Everything a phone clock event records, decided from inputs. Offline events are timed by the
 * moment the phone saw (the person was on time even if the signal wasn't); `at` stays the
 * server's time in the row. An off-site shift is flagged `off_site` and never refused; a remote
 * shift away from the place is flagged `remote`. Away from the venue on any other shift is
 * refused (`refused: "not_at_venue"`).
 */
export function decidePhoneClock(input: PhoneClockInput): PhoneClockDecision {
  const offline =
    input.phoneSeenAt !== null &&
    input.now.getTime() - input.phoneSeenAt.getTime() > PHONE_OFFLINE_AFTER_MS;
  const moment = offline && input.phoneSeenAt ? input.phoneSeenAt : input.now;
  const flags = new Set<ClockWord>();
  if (offline) flags.add("offline");

  let atVenue: boolean | null = null;
  let distanceM: number | null = null;
  const { shift } = input;
  if (!shift) flags.add("no_shift");
  else {
    const place = placeVerdict({
      pin: input.pin,
      point: input.point,
      accuracyM: input.accuracyM,
      radiusMeters: input.times.placeRadiusMeters,
    });
    atVenue = place.atVenue;
    distanceM = place.distanceM;
    for (const f of place.flags) flags.add(f);
    for (const f of timingFlags(input.kind, moment, shift, input.times)) flags.add(f);
    if (shift.offSite) flags.add("off_site");
    if (shift.remoteAllowed && atVenue !== true) flags.add("remote");
  }
  for (const f of consistencyFlags(input.kind, input.lastKind)) flags.add(f);

  // No reading at all (not just an imprecise one) under the academy's stricter choice: refused before
  // anything is written. An unknown from a wide accuracy circle or a venue with no pin stays a flag. A shift
  // that is off site or remote has no place to prove, so it is never refused for a missing reading.
  const refused =
    input.missingLocation === "refuse" &&
    input.point === null &&
    !(shift !== null && (shift.offSite || shift.remoteAllowed))
      ? "location_required"
      : atVenue === false && shift !== null && !shift.offSite && !shift.remoteAllowed
        ? "not_at_venue"
        : null;
  return {
    refused,
    recordedOffline: offline,
    atVenue,
    distanceM,
    flags: orderFlags(flags),
  };
}
