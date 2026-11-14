import type { Iso, IsoDate } from "../ids";
import type { InjuryStatus } from "../medical/medical";
import { addDaysIso, daysFrom, mulDivRound } from "./amounts";
import type { DunningState } from "./pricing";

/*
 * Session entitlements over time (spec 058 Phase 2, E.36–E.40): make-up lots, freeze / injury
 * pause, upgrade / downgrade / carryover, session waitlists and dunning ↔ units. Pure rules in
 * whole units and ISO dates; commerce posts the unit txns these decide.
 */

// --- E.36 make-up lots ---------------------------------------------------------------------------

export type MakeUpReason = "academy_cancel" | "excused";

export interface MakeUpPolicy {
  /** What an academy cancellation does (booking policy `academyCancel`). */
  academyCancel: "release" | "make_up" | "refund";
  /** An excused absence earns a make-up lot (off by default). */
  excusedMakeUp: boolean;
  /** `credits.expiryDays`. */
  creditExpiryDays: number;
}

export interface MakeUpGrant {
  source: "make_up";
  units: 1;
  expiresOn: IsoDate;
  /** Idempotency / posting key: one lot per athlete per session, whatever the retries. */
  key: string;
}

/** The make-up lot a missed session earns under the policy locked on its booking, or null. */
export function makeUpGrant(
  reason: MakeUpReason,
  ctx: { eventId: string; athleteId: string; today: IsoDate },
  p: MakeUpPolicy,
): MakeUpGrant | null {
  const earns = reason === "academy_cancel" ? p.academyCancel === "make_up" : p.excusedMakeUp;
  if (!earns) return null;
  return {
    source: "make_up",
    units: 1,
    expiresOn: addDaysIso(ctx.today, p.creditExpiryDays),
    key: `make_up:${ctx.athleteId}:${ctx.eventId}`,
  };
}

// --- E.37 freeze / injury pause ------------------------------------------------------------------

export interface FreezeLot {
  grantId: string;
  expiresOn: IsoDate | null;
}

export interface FreezeReservation {
  bookingId: string;
  startsAt: Iso;
}

/**
 * A freeze from `from` to `until` (inclusive) moves every lot still live at its start out by the
 * freeze days (the allowance's cycle end is one of these lots) and releases each reservation for
 * a session inside the window. Lots already expired before the freeze stay expired.
 */
export function freezeUnits(input: {
  from: IsoDate;
  until: IsoDate;
  lots: readonly FreezeLot[];
  reservations: readonly FreezeReservation[];
}): { days: number; extend: { grantId: string; expiresOn: IsoDate }[]; release: string[] } {
  const days = daysFrom(input.from, input.until) + 1;
  if (days <= 0) return { days: 0, extend: [], release: [] };
  const extend = input.lots
    .filter(
      (l): l is FreezeLot & { expiresOn: IsoDate } => !!l.expiresOn && l.expiresOn >= input.from,
    )
    .map((l) => ({ grantId: l.grantId, expiresOn: addDaysIso(l.expiresOn, days) }));
  const release = input.reservations
    .filter((r) => {
      const day = r.startsAt.slice(0, 10);
      return day >= input.from && day <= input.until;
    })
    .map((r) => r.bookingId);
  return { days, extend, release };
}

/**
 * Suggest an injury pause from the clearance status word only — never a diagnosis. Staff decide;
 * the suggestion carries no medical detail.
 */
export const suggestInjuryPause = (status: InjuryStatus, frozen: boolean): boolean =>
  status === "injured" && !frozen;

// --- E.38 upgrades, downgrades, carryover ---------------------------------------------------------

/** An upgrade (higher price, or same price with more sessions) applies now; anything else next cycle. */
export function planChangeTiming(
  from: { priceMinor: number; units: number },
  to: { priceMinor: number; units: number },
): "now" | "next_cycle" {
  if (to.priceMinor > from.priceMinor) return "now";
  if (to.priceMinor === from.priceMinor && to.units > from.units) return "now";
  return "next_cycle";
}

/**
 * Extra allowance an immediate upgrade grants for the rest of the cycle: the unit difference,
 * pro-rated over the days left from `today` (inclusive), rounded half-up. Never negative.
 */
export function upgradeAllowanceUnits(input: {
  fromUnits: number;
  toUnits: number;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  today: IsoDate;
}): number {
  const diff = input.toUnits - input.fromUnits;
  if (diff <= 0) return 0;
  const total = daysFrom(input.periodStart, input.periodEnd) + 1;
  const used = Math.min(total, Math.max(0, daysFrom(input.periodStart, input.today)));
  return mulDivRound(diff, total - used, total);
}

/**
 * Unused allowance carried into the next cycle as a `carryover` lot, capped by the plan's
 * `carryover_max` (0 = off). It expires at the next cycle's end.
 */
export function carryoverGrant(input: {
  unusedUnits: number;
  carryoverMax: number;
  membershipId: string;
  nextPeriodStart: IsoDate;
  nextPeriodEnd: IsoDate;
}): { source: "carryover"; units: number; expiresOn: IsoDate; key: string } | null {
  const units = Math.min(Math.max(0, input.unusedUnits), Math.max(0, input.carryoverMax));
  if (units <= 0) return null;
  return {
    source: "carryover",
    units,
    expiresOn: input.nextPeriodEnd,
    key: `carryover:${input.membershipId}:${input.nextPeriodStart}`,
  };
}

// --- E.39 session waitlists ----------------------------------------------------------------------

export type SessionWaitlistStatus =
  | "waiting"
  | "offered"
  | "accepted"
  | "declined"
  | "expired"
  | "left";

export interface SessionWaitlistEntry {
  id: string;
  athleteId: string;
  joinedAt: Iso;
  status: SessionWaitlistStatus;
  /** Set while `offered`: the seat and funding hold lapse at this time. */
  offerExpiresAt: Iso | null;
}

/** Offers past their expiry, to mark `expired` (their funding hold released) before re-offering. */
export const expiredOffers = (entries: readonly SessionWaitlistEntry[], now: Iso): string[] =>
  entries
    .filter((e) => e.status === "offered" && !!e.offerExpiresAt && e.offerExpiresAt <= now)
    .map((e) => e.id);

/**
 * Who gets the next free seats: first come, first served among `waiting` entries, after the
 * still-live offers are counted against the free seats. Each offer expires `offerMinutes` from now.
 */
export function nextWaitlistOffers(input: {
  entries: readonly SessionWaitlistEntry[];
  freeSeats: number;
  now: Iso;
  offerMinutes: number;
}): { id: string; offerExpiresAt: Iso }[] {
  const expired = new Set(expiredOffers(input.entries, input.now));
  const live = input.entries.filter((e) => e.status === "offered" && !expired.has(e.id)).length;
  const room = Math.max(0, input.freeSeats - live);
  const expiresAt = new Date(Date.parse(input.now) + input.offerMinutes * 60_000).toISOString();
  return input.entries
    .filter((e) => e.status === "waiting")
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.id.localeCompare(b.id))
    .slice(0, room)
    .map((e) => ({ id: e.id, offerExpiresAt: expiresAt }));
}

// --- E.40 dunning ↔ units ------------------------------------------------------------------------

export interface DunningUnitsEffect {
  /** New reservations funded by this membership's units. */
  canReserve: boolean;
  /** Release the membership-funded reservations for sessions after today. */
  releaseFutureReservations: boolean;
}

/**
 * Grace keeps units usable through reminders, retries and the final notice; suspension blocks new
 * reservations and releases the future ones (units go back to `available`, not forfeited, so a
 * reinstatement — the stage back to `current` — restores them with nothing to re-grant).
 */
export function dunningUnitsEffect(stage: DunningState["stage"]): DunningUnitsEffect {
  const suspended = stage === "suspended";
  return { canReserve: !suspended, releaseFutureReservations: suspended };
}

// --- free trial (billing day 1, item 6) ------------------------------------------------------------

/** Settings `trial.sessions`: the academy default and the programmes (scope paths) that differ. */
export interface TrialSessionsSetting {
  default: number;
  programmes: Record<string, number>;
}

/**
 * The free trial sessions a child of `programmePath` may have (the SOW's free trial): the most
 * specific programme in the setting that contains the path, else the academy default; 0 = none.
 * A trial is used once per athlete (commerce keys its lot `trial:<athlete>`) and is never charged.
 */
export function trialSessionsFor(setting: unknown, programmePath: string): number {
  const s = setting as Partial<TrialSessionsSetting> | null | undefined;
  const ok = (n: unknown): n is number =>
    Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10;
  let best: { len: number; n: number } | null = null;
  for (const [path, n] of Object.entries(s?.programmes ?? {}))
    if ((programmePath === path || programmePath.startsWith(`${path}.`)) && ok(n))
      if (!best || path.length > best.len) best = { len: path.length, n };
  if (best) return best.n;
  return ok(s?.default) ? s!.default! : 0;
}
