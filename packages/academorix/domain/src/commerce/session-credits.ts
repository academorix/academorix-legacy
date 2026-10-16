import { addDaysIso } from "./amounts";
import type { Iso, IsoDate } from "../ids";

/*
 * Session credits — sessions a family prepaid (a session pack) or staff granted, spent one per
 * attended session and lapsing on a date. Units, not money: nothing here posts to the ledger.
 *
 * Like the ledger, nothing stores a balance: a lot's remaining units are the SUM of its entries
 * (grant +n, debit −1, reversal +1, expiry / void −remaining). Debits take the lot that expires
 * first (lots without an expiry last), then the older lot. A lot past its last day is never
 * debited; whatever is left on it is written off by the expiry run.
 */

export type SessionCreditSource = "pack" | "manual";
export type SessionCreditEntryKind = "grant" | "debit" | "reversal" | "expiry" | "void";

/** A session pack is valid for this many days from purchase unless its product says otherwise. */
export const DEFAULT_PACK_VALIDITY_DAYS = 90;
export const MAX_PACK_VALIDITY_DAYS = 3650;
/** The most credits one grant may carry (a typo guard, not a business limit). */
export const MAX_CREDITS_PER_GRANT = 500;

export interface CreditLot {
  id: string;
  grantedAt: Iso;
  /** Last day the lot can be used (inclusive); null = never lapses. */
  expiresOn: IsoDate | null;
  /** Remaining units = the SUM of the lot's entries. */
  remaining: number;
}

export interface CreditAllocation {
  lotId: string;
  units: number;
}

/** True once `today` is past the lot's last day. */
export const lotExpired = (l: Pick<CreditLot, "expiresOn">, today: IsoDate): boolean =>
  l.expiresOn !== null && l.expiresOn < today;

/** The last valid day for a lot granted on `grantedOn` valid for `days` days. */
export function creditExpiry(grantedOn: IsoDate, days: number | null): IsoDate | null {
  if (days === null) return null;
  return addDaysIso(grantedOn, days - 1);
}

/** Why a validity (in days) is not acceptable, or null. */
export function validityProblem(days: number | null): string | null {
  if (days === null) return null;
  if (!Number.isInteger(days) || days < 1 || days > MAX_PACK_VALIDITY_DAYS)
    return `Validity is 1–${MAX_PACK_VALIDITY_DAYS} days`;
  return null;
}

/** The credits a pack line grants: `sessions` per pack × the quantity bought. */
export function packCredits(sessions: number | null, quantity: number): number {
  if (sessions === null || !Number.isInteger(sessions) || sessions < 1) return 0;
  if (!Number.isInteger(quantity) || quantity < 1) return 0;
  return sessions * quantity;
}

/** Units usable today across lots (expired lots count for nothing). */
export function usableCredits(lots: readonly CreditLot[], today: IsoDate): number {
  return lots.reduce((n, l) => (lotExpired(l, today) ? n : n + Math.max(0, l.remaining)), 0);
}

/**
 * Which lots pay for `need` units today: the lot that expires first, then the older one. Returns
 * null when the usable lots don't cover the whole amount (nothing is half-debited).
 */
export function allocateCredits(
  lots: readonly CreditLot[],
  need: number,
  today: IsoDate,
): CreditAllocation[] | null {
  if (!Number.isInteger(need) || need < 1) return null;
  const order = lots
    .filter((l) => !lotExpired(l, today) && l.remaining > 0)
    .sort(
      (a, b) =>
        (a.expiresOn ?? "9999-12-31").localeCompare(b.expiresOn ?? "9999-12-31") ||
        a.grantedAt.localeCompare(b.grantedAt) ||
        a.id.localeCompare(b.id),
    );
  const out: CreditAllocation[] = [];
  let left = need;
  for (const l of order) {
    if (left === 0) break;
    const take = Math.min(l.remaining, left);
    out.push({ lotId: l.id, units: take });
    left -= take;
  }
  return left === 0 ? out : null;
}

/** Lots whose last day is behind us and still hold units: what the expiry run writes off. */
export function lotsToExpire(lots: readonly CreditLot[], today: IsoDate): CreditAllocation[] {
  return lots
    .filter((l) => lotExpired(l, today) && l.remaining > 0)
    .map((l) => ({ lotId: l.id, units: l.remaining }));
}

/** A lot's state for display: `active`, `used` (nothing left), `expired` or `void`. */
export type CreditLotState = "active" | "used" | "expired";

export function lotState(
  l: Pick<CreditLot, "expiresOn" | "remaining">,
  today: IsoDate,
): CreditLotState {
  if (l.remaining <= 0) return "used";
  return lotExpired(l, today) ? "expired" : "active";
}

/**
 * Whether a register mark is paid for with a credit: present and late attendances are, absent
 * and excused are not.
 */
export const markUsesCredit = (status: string): boolean =>
  status === "present" || status === "late";

/** A membership in these states covers the athlete's sessions, so a credit is left alone. */
export const MEMBERSHIP_COVERS_STATUSES: readonly string[] = ["active", "past_due", "trialing"];

export function membershipCovers(memberships: readonly { status: string }[]): boolean {
  return memberships.some((m) => MEMBERSHIP_COVERS_STATUSES.includes(m.status));
}
