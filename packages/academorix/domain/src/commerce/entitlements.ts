import type { Iso, IsoDate } from "../core/ids";
import { daysFrom } from "./amounts";
import { eligible, type Eligibility, type SessionFacts } from "./price-book";

/*
 * The entitlement (unit) ledger — sessions, not money (spec 058 §4–§5.1). Same shape as the money
 * ledger: append-only txns of entries that move units between per-grant buckets and sum to zero;
 * balances are SUMs, never a column. Pure; commerce's entitlements sub-domain posts the rows.
 */

/** `issued` is the source side of a grant; every other bucket is a state of the grant's units. */
export type UnitBucket = "issued" | "available" | "reserved" | "consumed" | "forfeited" | "expired";

export const UNIT_BUCKETS: readonly UnitBucket[] = [
  "issued",
  "available",
  "reserved",
  "consumed",
  "forfeited",
  "expired",
];

export type GrantSource =
  | "allowance"
  | "pack"
  | "make_up"
  | "carryover"
  | "trial"
  | "adjustment"
  | "exception";

export type EntitlementTxnKind =
  | "grant"
  | "reserve"
  | "release"
  | "consume"
  | "consume_direct"
  | "forfeit"
  | "expire"
  | "reverse"
  | "adjust"
  | "exception";

export interface UnitEntry {
  grantId: string;
  bucket: UnitBucket;
  /** Signed whole units. */
  units: number;
}

export class EntitlementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EntitlementError";
  }
}

/** Throws unless every entry is a whole number of units and the txn sums to zero. */
export function assertUnitsBalanced(entries: readonly UnitEntry[]): void {
  if (!entries.length) throw new EntitlementError("A txn needs entries");
  let sum = 0;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.units) || e.units === 0)
      throw new EntitlementError("Units must be non-zero whole numbers");
    sum += e.units;
  }
  if (sum !== 0) throw new EntitlementError(`Units don't balance (${sum})`);
}

/** Move `units` of one grant from one bucket to another (two balanced entries). */
export function moveUnits(
  grantId: string,
  from: UnitBucket,
  to: UnitBucket,
  units: number,
): UnitEntry[] {
  if (!Number.isSafeInteger(units) || units <= 0)
    throw new EntitlementError("Units must be a positive whole number");
  return [
    { grantId, bucket: from, units: -units },
    { grantId, bucket: to, units },
  ];
}

/** The entries of each txn kind that moves units along the life of a grant. */
export const unitMoves = {
  grant: (g: string, n: number) => moveUnits(g, "issued", "available", n),
  reserve: (g: string, n: number) => moveUnits(g, "available", "reserved", n),
  release: (g: string, n: number) => moveUnits(g, "reserved", "available", n),
  consume: (g: string, n: number) => moveUnits(g, "reserved", "consumed", n),
  consume_direct: (g: string, n: number) => moveUnits(g, "available", "consumed", n),
  forfeit: (g: string, n: number) => moveUnits(g, "reserved", "forfeited", n),
  expire: (g: string, n: number) => moveUnits(g, "available", "expired", n),
} as const;

/** A compensating txn: the same entries with the sign flipped (a mistake is never edited). */
export const reverseEntries = (entries: readonly UnitEntry[]): UnitEntry[] =>
  entries.map((e) => ({ ...e, units: -e.units }));

export type GrantBalance = Record<Exclude<UnitBucket, "issued">, number>;

/** Per-grant balances, derived by summing the entries (the SQL is the same SUM … GROUP BY). */
export function grantBalances(entries: readonly UnitEntry[]): Map<string, GrantBalance> {
  const out = new Map<string, GrantBalance>();
  for (const e of entries) {
    if (e.bucket === "issued") continue;
    const b = out.get(e.grantId) ?? {
      available: 0,
      reserved: 0,
      consumed: 0,
      forfeited: 0,
      expired: 0,
    };
    b[e.bucket] += e.units;
    out.set(e.grantId, b);
  }
  return out;
}

/** A grant as funding sees it: its terms plus the derived available units. */
export interface FundingGrant {
  id: string;
  source: GrantSource;
  validFrom: IsoDate;
  /** Last day the units can be used (inclusive); null = no expiry. */
  expiresOn: IsoDate | null;
  grantedAt: Iso;
  eligibility: Eligibility;
  available: number;
  /** A suspended membership freezes its allowance: kept, not usable. */
  frozen?: boolean;
}

export interface FundingDraw {
  grantId: string;
  units: number;
}

export type FundingChoice =
  | { source: "allowance"; draws: FundingDraw[]; override: boolean }
  | { source: "credits"; draws: FundingDraw[]; override: boolean }
  | { source: "payg"; rateId: string; amountMinor: number; currency: string; override: boolean }
  | { source: "none"; reason: "no_eligible_source" | "payg_not_allowed" };

export interface FundingRequest {
  session: SessionFacts;
  grants: readonly FundingGrant[];
  /** Units the session costs from a credit lot (`creditCost`). An allowance session is 1 unit. */
  creditUnits: number;
  /** The PAYG rate in effect for the session (`resolveRate` over `versionInEffect` rows), if any. */
  payg: { rateId: string; amountMinor: number; currency: string } | null;
  /** The athlete's payer authorized PAYG (or the policy permits unpaid PAYG). */
  paygAllowed: boolean;
  /** The academy's `parentOverride`. */
  parentOverride: boolean;
  /** The parent's pick: a grant id, or "payg". Ignored unless `parentOverride` and eligible. */
  prefer?: string | null;
}

const usable = (g: FundingGrant, f: SessionFacts) =>
  !g.frozen &&
  g.available > 0 &&
  g.validFrom <= f.date &&
  (g.expiresOn === null || f.date <= g.expiresOn) &&
  eligible(g.eligibility, f);

/** Earliest expiry first (no expiry last), then the oldest grant, then the id. */
function lotOrder(a: FundingGrant, b: FundingGrant): number {
  if (a.expiresOn !== b.expiresOn) {
    if (a.expiresOn === null) return 1;
    if (b.expiresOn === null) return -1;
    return a.expiresOn < b.expiresOn ? -1 : 1;
  }
  if (a.grantedAt !== b.grantedAt) return a.grantedAt < b.grantedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** One lot covering the whole cost where possible, else across lots in order. */
function drawCredits(lots: readonly FundingGrant[], units: number): FundingDraw[] | null {
  const whole = lots.find((l) => l.available >= units);
  if (whole) return [{ grantId: whole.id, units }];
  const draws: FundingDraw[] = [];
  let left = units;
  for (const l of lots) {
    const take = Math.min(l.available, left);
    draws.push({ grantId: l.id, units: take });
    left -= take;
    if (left === 0) return draws;
  }
  return null;
}

/**
 * The deterministic funding order (spec 058 §5.1): the allowance of the cycle containing the
 * session → eligible credit lots, earliest-expiring first → authorized PAYG → none. A parent's
 * `prefer` is honoured only with `parentOverride`, and only for an eligible source.
 */
export function chooseFunding(req: FundingRequest): FundingChoice {
  const f = req.session;
  if (!Number.isSafeInteger(req.creditUnits) || req.creditUnits <= 0)
    throw new EntitlementError("A session costs at least one unit");
  const ok = req.grants.filter((g) => usable(g, f));
  const allowances = ok.filter((g) => g.source === "allowance").sort(lotOrder);
  const lots = ok.filter((g) => g.source !== "allowance").sort(lotOrder);
  const payg = req.paygAllowed && req.payg ? { source: "payg" as const, ...req.payg } : null;

  if (req.parentOverride && req.prefer) {
    if (req.prefer === "payg" && payg) return { ...payg, override: true };
    const g = ok.find((x) => x.id === req.prefer);
    if (g?.source === "allowance")
      return { source: "allowance", draws: [{ grantId: g.id, units: 1 }], override: true };
    if (g && g.available >= req.creditUnits)
      return {
        source: "credits",
        draws: [{ grantId: g.id, units: req.creditUnits }],
        override: true,
      };
  }

  const allowance = allowances[0];
  if (allowance)
    return { source: "allowance", draws: [{ grantId: allowance.id, units: 1 }], override: false };
  const draws = drawCredits(lots, req.creditUnits);
  if (draws) return { source: "credits", draws, override: false };
  if (payg) return { ...payg, override: false };
  return { source: "none", reason: req.payg ? "payg_not_allowed" : "no_eligible_source" };
}

/** One source a parent may pick in the booking sheet (spec 058 §5.1, E.24). */
export interface FundingOption {
  /** What `prefer` takes: the grant id, or "payg". */
  prefer: string;
  source: "allowance" | "credits" | "payg";
  /** The lot's kind (allowance, pack, make_up …); null for pay as you go. */
  grantSource: GrantSource | null;
  /** Units this booking would take from it (0 for pay as you go). */
  units: number;
  /** Units the lot has now (0 for pay as you go). */
  available: number;
  /** Last usable day of the lot; null = no expiry (or pay as you go). */
  expiresOn: IsoDate | null;
  /** Pay as you go only. */
  amountMinor: number | null;
  currency: string | null;
}

/**
 * Every eligible source for one booking, in the funding order — what the picker offers when the
 * academy's `parentOverride` is on. Each one is something `chooseFunding` would honour as
 * `prefer`: an allowance (1 unit), a single lot holding the whole credit cost, or authorized PAYG.
 * Empty when the override is off: the picker is never shown then.
 */
export function fundingOptions(req: FundingRequest): FundingOption[] {
  if (!req.parentOverride) return [];
  const f = req.session;
  const ok = req.grants.filter((g) => usable(g, f));
  const allowances = ok.filter((g) => g.source === "allowance").sort(lotOrder);
  const lots = ok
    .filter((g) => g.source !== "allowance" && g.available >= req.creditUnits)
    .sort(lotOrder);
  const out: FundingOption[] = [
    ...allowances.map((g) => ({
      prefer: g.id,
      source: "allowance" as const,
      grantSource: g.source,
      units: 1,
      available: g.available,
      expiresOn: g.expiresOn,
      amountMinor: null,
      currency: null,
    })),
    ...lots.map((g) => ({
      prefer: g.id,
      source: "credits" as const,
      grantSource: g.source,
      units: req.creditUnits,
      available: g.available,
      expiresOn: g.expiresOn,
      amountMinor: null,
      currency: null,
    })),
  ];
  if (req.paygAllowed && req.payg)
    out.push({
      prefer: "payg",
      source: "payg",
      grantSource: null,
      units: 0,
      available: 0,
      expiresOn: null,
      amountMinor: req.payg.amountMinor,
      currency: req.payg.currency,
    });
  return out;
}

/**
 * Allowance units for a first, partial cycle starting `from`: the cycle's units for the days left
 * (inclusive), rounded down — the unit twin of `prorate`. `full` grants the whole allowance.
 */
export function prorateUnits(
  units: number,
  cycleStart: IsoDate,
  cycleEnd: IsoDate,
  from: IsoDate,
  full = false,
): number {
  if (full) return units;
  const total = daysFrom(cycleStart, cycleEnd) + 1;
  const used = Math.min(total, Math.max(0, daysFrom(cycleStart, from)));
  return Math.floor((units * (total - used)) / total);
}

/** Up to `carryoverMax` unused allowance units move to the next cycle (0 = off). */
export const carryoverUnits = (unusedAvailable: number, carryoverMax: number): number =>
  Math.max(0, Math.min(unusedAvailable, carryoverMax));

/** Idempotency keys of the unit ledger: a replay posts once (AC-05, AC-09). */
export const entitlementKeys = {
  pack: (invoiceId: string, lineId: string) => `pack:${invoiceId}:${lineId}`,
  allowance: (membershipId: string, cycleStart: IsoDate) =>
    `allowance:${membershipId}:${cycleStart}`,
  fund: (bookingId: string) => `fund:${bookingId}`,
  reserve: (bookingId: string) => `reserve:${bookingId}`,
  release: (bookingId: string) => `release:${bookingId}`,
  forfeit: (bookingId: string) => `forfeit:${bookingId}`,
  consume: (attendanceEventId: string) => `consume:${attendanceEventId}`,
  reverse: (attendanceEventId: string) => `reverse:${attendanceEventId}`,
  extra: (athleteId: string, eventId: string) => `extra:${athleteId}:${eventId}`,
  /** Per day: units released onto an expired lot after a run expire on the next one. */
  expire: (grantId: string, day: IsoDate) => `expire:${grantId}:${day}`,
} as const;
