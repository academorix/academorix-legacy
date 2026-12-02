import {
  bookingPolicy,
  type BookingPolicy,
  type EntitlementTxnKind,
  type GrantSource,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { money } from "../../billing/functions/billing.function";
import { loadNames } from "../../commerce/services/names.service";
import { me, read, today } from "../../commerce/services/shared.service";
import type { Money } from "../../commerce/functions/wire.function";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.23 — the family wallet's session units, per child: this cycle's allowance, every
 * lot with its derived balance and expiry, live reservations with their cancellation deadline,
 * and the unit history. Read-only; balances are SUMs over entitlement_entries, never stored.
 *
 * The payer is the caller: grants and fundings are filtered on payer_user_id inside withTenant
 * (RLS on the tenant), so another family's child is simply absent. A co-guardian who is not the
 * payer sees nothing here (the same rule as `/commerce/wallet`).
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
/** Lots expiring within this many days are flagged (the E.18 expiring-soon notice). */
const EXPIRING_SOON_DAYS = 7;
const HISTORY_LIMIT = 50;

export interface EntitlementLotWire {
  id: string;
  source: GrantSource;
  /** Units issued on the lot. */
  units: number;
  available: number;
  /** What can be spent today: `available` while the lot is in date (it has started and has not run out), else 0 (the server's answer; sum these for the child's total). */
  spendable: number;
  reserved: number;
  consumed: number;
  forfeited: number;
  expired: number;
  validFrom: string;
  /** Last usable day (inclusive); null = never expires. */
  expiresOn: string | null;
  cycleStart: string | null;
  cycleEnd: string | null;
  /** Past its expiry date, or expired by the sweeper. */
  isExpired: boolean;
  expiringSoon: boolean;
}

export interface EntitlementReservationWire {
  bookingId: string;
  sessionId: string;
  status: "held" | "reserved";
  source: GrantSource | "payg";
  units: number;
  /** PAYG only. */
  amount: Money | null;
  /** Cancel before this to get the units back; after it the late-cancel rule applies. */
  cancelDeadline: string;
  /**
   * Spec 058 E.24: what a cancel after the deadline does under the policy locked on this booking —
   * `forfeit` (the units are used, PAYG money kept) or `release` (they still come back).
   */
  lateCancel: "release" | "forfeit";
}

export interface EntitlementHistoryWire {
  id: string;
  kind: EntitlementTxnKind;
  at: string;
  /** Units moved by the txn (always ≥ 0; the kind says which way). */
  units: number;
  /** Signed change to the available balance (+ back to the family, − out of it). */
  availableChange: number;
  bookingId: string | null;
  sessionId: string | null;
}

export interface ChildEntitlementsWire {
  athleteId: string;
  athleteName: string;
  /** Sum over this cycle's allowance lots; null when the child has no allowance today. */
  thisCycle: {
    included: number;
    used: number;
    reserved: number;
    available: number;
    cycleEnd: string | null;
  } | null;
  /** Usable now across every live lot (allowance + packs + make-ups …). */
  available: number;
  reserved: number;
  lots: EntitlementLotWire[];
  reservations: EntitlementReservationWire[];
  history: EntitlementHistoryWire[];
}

interface LotRaw {
  id: string;
  athlete_id: string;
  source: GrantSource;
  units: number;
  valid_from: string;
  expires_on: string | null;
  cycle_start: string | null;
  cycle_end: string | null;
  available: number;
  reserved: number;
  consumed: number;
  forfeited: number;
  expired: number;
}

interface FundingRaw {
  booking_id: string;
  session_id: string;
  athlete_id: string;
  status: "held" | "reserved";
  source: GrantSource | "payg";
  units: number;
  amount_minor: string | null;
  currency: string | null;
  cancel_deadline: Date | string;
  policy_terms?: Partial<BookingPolicy> | null;
}

interface TxnRaw {
  id: string;
  athlete_id: string;
  kind: EntitlementTxnKind;
  at: Date | string;
  booking_id: string | null;
  session_id: string | null;
  units: number;
  available_change: number;
}

const iso = (d: Date | string) => new Date(d).toISOString();
const plusDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Shape one child's rows (pure: the endpoint and its tests share it). */
export function childEntitlements(
  athleteId: string,
  athleteName: string,
  lots: readonly LotRaw[],
  fundings: readonly FundingRaw[],
  txns: readonly TxnRaw[],
  day: string,
): ChildEntitlementsWire {
  const soon = plusDays(day, EXPIRING_SOON_DAYS);
  const lotWires = lots.map((l): EntitlementLotWire => {
    const isExpired = (l.expires_on !== null && l.expires_on < day) || l.expired > 0;
    return {
      id: toPublicId("entitlementGrant", l.id),
      source: l.source,
      units: l.units,
      available: l.available,
      // The same rule as the child's `available` total below (a lot that has started and has not run out).
      spendable:
        l.valid_from <= day && !(l.expires_on !== null && l.expires_on < day) ? l.available : 0,
      reserved: l.reserved,
      consumed: l.consumed,
      forfeited: l.forfeited,
      expired: l.expired,
      validFrom: l.valid_from,
      expiresOn: l.expires_on,
      cycleStart: l.cycle_start,
      cycleEnd: l.cycle_end,
      isExpired,
      expiringSoon: !isExpired && l.available > 0 && l.expires_on !== null && l.expires_on <= soon,
    };
  });
  const live = lots.filter(
    (l) => l.valid_from <= day && !(l.expires_on !== null && l.expires_on < day),
  );
  const cycle = live.filter(
    (l) =>
      l.source === "allowance" &&
      (l.cycle_start ?? l.valid_from) <= day &&
      (l.cycle_end === null || day <= l.cycle_end),
  );
  const sum = (rows: readonly LotRaw[], f: (l: LotRaw) => number) =>
    rows.reduce((s, l) => s + f(l), 0);
  return {
    athleteId: toPublicId("athlete", athleteId),
    athleteName,
    thisCycle: cycle.length
      ? {
          included: sum(cycle, (l) => l.units),
          used: sum(cycle, (l) => l.consumed + l.forfeited),
          reserved: sum(cycle, (l) => l.reserved),
          available: sum(cycle, (l) => l.available),
          cycleEnd: cycle.map((l) => l.cycle_end).find((d) => d !== null) ?? null,
        }
      : null,
    available: sum(live, (l) => l.available),
    reserved: sum(lots, (l) => l.reserved),
    lots: lotWires,
    reservations: fundings
      .map((f) => ({
        bookingId: toPublicId("sessionBooking", f.booking_id),
        sessionId: toPublicId("event", f.session_id),
        status: f.status,
        source: f.source,
        units: f.units,
        amount:
          f.amount_minor !== null && f.currency ? money(Number(f.amount_minor), f.currency) : null,
        cancelDeadline: iso(f.cancel_deadline),
        lateCancel: bookingPolicy(f.policy_terms ?? {}).lateCancel,
      }))
      .sort((a, b) => a.cancelDeadline.localeCompare(b.cancelDeadline)),
    history: txns.map((t) => ({
      id: t.id,
      kind: t.kind,
      at: iso(t.at),
      units: t.units,
      availableChange: t.available_change,
      bookingId: t.booking_id ? toPublicId("sessionBooking", t.booking_id) : null,
      sessionId: t.session_id ? toPublicId("event", t.session_id) : null,
    })),
  };
}

/** `GET /commerce/entitlements` — the caller's children's session units (spec 058 E.23). */
export const myEntitlements = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/entitlements" },
  async (): Promise<{ children: ChildEntitlementsWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      const payer = fromPublicId("user", a.userID);
      const day = today();
      const rows = await read(a, async (em) => {
        const lots = await em.execute<LotRaw[]>(
          `SELECT g.id::text AS id, g.athlete_id::text AS athlete_id, g.source, g.units,
                  g.valid_from::text AS valid_from, g.expires_on::text AS expires_on,
                  g.cycle_start::text AS cycle_start, g.cycle_end::text AS cycle_end,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'available'), 0)::int AS available,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'reserved'), 0)::int AS reserved,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'consumed'), 0)::int AS consumed,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'forfeited'), 0)::int AS forfeited,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'expired'), 0)::int AS expired
             FROM entitlement_grants g
             LEFT JOIN entitlement_entries e ON e.grant_id = g.id AND e.tenant_id = g.tenant_id
            WHERE g.tenant_id = ${TENANT} AND g.payer_user_id = ?
            GROUP BY g.id
            ORDER BY g.expires_on ASC NULLS LAST, g.granted_at ASC
            LIMIT 500`,
          [payer],
        );
        const fundings = await em.execute<FundingRaw[]>(
          `SELECT f.booking_id::text AS booking_id, f.session_id::text AS session_id,
                  f.athlete_id::text AS athlete_id, f.status, f.source, f.units,
                  f.amount_minor::text AS amount_minor, f.currency, f.cancel_deadline,
                  p.terms AS policy_terms
             FROM booking_fundings f
             LEFT JOIN policy_versions p ON p.tenant_id = f.tenant_id AND p.id = f.policy_version_id
            WHERE f.tenant_id = ${TENANT} AND f.payer_user_id = ? AND f.status IN ('held', 'reserved')`,
          [payer],
        );
        // One row per txn that touched a lot this payer holds; newest first, per child below.
        const txns = await em.execute<TxnRaw[]>(
          `SELECT t.id::text AS id, t.athlete_id::text AS athlete_id, t.kind, t.at,
                  t.booking_id::text AS booking_id, f.session_id::text AS session_id,
                  COALESCE(SUM(e.units) FILTER (WHERE e.units > 0), 0)::int AS units,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'available'), 0)::int AS available_change
             FROM entitlement_txns t
             JOIN entitlement_entries e ON e.txn_id = t.id AND e.tenant_id = t.tenant_id
             JOIN entitlement_grants g ON g.id = e.grant_id AND g.tenant_id = t.tenant_id
             LEFT JOIN booking_fundings f ON f.booking_id = t.booking_id AND f.tenant_id = t.tenant_id
            WHERE t.tenant_id = ${TENANT} AND g.payer_user_id = ?
            GROUP BY t.id, f.session_id
            ORDER BY t.at DESC, t.id
            LIMIT 500`,
          [payer],
        );
        return { lots, fundings, txns };
      });
      const athletes = [
        ...new Set([...rows.lots, ...rows.fundings].map((r) => r.athlete_id)),
      ].sort();
      // Names outside the transaction; a lookup failure degrades to "Unknown".
      const names = await loadNames(
        athletes.map((id) => toPublicId("athlete", id)),
        [],
      );
      return {
        children: athletes.map((id) =>
          childEntitlements(
            id,
            names.athleteName(toPublicId("athlete", id)),
            rows.lots.filter((l) => l.athlete_id === id),
            rows.fundings.filter((f) => f.athlete_id === id),
            rows.txns.filter((t) => t.athlete_id === id).slice(0, HISTORY_LIMIT),
            day,
          ),
        ),
      };
    }),
);
