import type { BookingPolicy, EntitlementTxnKind, GrantSource } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Query } from "encore.dev/api";

import { guard } from "#lib/errors";
import { loadNames } from "../../commerce/services/names.service";
import { me, read, staff, today } from "../../commerce/services/shared.service";
import { childEntitlements, type ChildEntitlementsWire } from "./family.action";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.27 — Finance › Entitlements: session units per player, for staff.
 *
 *   GET /commerce/admin/entitlements/players             one row per athlete holding units
 *   GET /commerce/admin/entitlements/players/:athleteId  the player's cycle, lots, reservations and unit
 *                                                history (every payer's lots), plus the counts of
 *                                                open extras / exceptions; the extras, authorizations
 *                                                and exceptions lists come from their own endpoints
 *
 * `entitlements.view` (owner, admin, branch manager, front desk, finance). Balances are SUMs over
 * entitlement_entries; names are read from people per request and never stored here. The Adjust
 * drawer writes through `adjustEntitlement` / `grantException` (adjust.ts).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface EntitlementPlayerRowWire {
  athleteId: string;
  athleteName: string;
  /** Usable now across live lots. */
  available: number;
  reserved: number;
  /** This cycle's allowance (null = no allowance today). */
  cycleIncluded: number | null;
  cycleUsed: number | null;
  /** Units on lots expiring within 7 days. */
  expiringSoon: number;
  openExtras: number;
  openExceptions: number;
  lastActivityAt: string | null;
}

export interface ListPlayersRequest {
  athleteId?: Query<"athleteId">;
}

/** `GET /commerce/admin/entitlements/players` — every athlete with units, latest activity first. */
export const listEntitlementPlayers = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/entitlements/players",
  },
  async (req: ListPlayersRequest): Promise<{ players: EntitlementPlayerRowWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.view");
      const day = today();
      const athlete = req.athleteId ? fromPublicId("athlete", req.athleteId) : null;
      const rows = await read(a, (em) =>
        em.execute<
          {
            athlete_id: string;
            available: number;
            reserved: number;
            cycle_included: number | null;
            cycle_used: number | null;
            expiring_soon: number;
            open_extras: number;
            open_exceptions: number;
            last_at: string | Date | null;
          }[]
        >(
          `WITH lots AS (
             SELECT g.athlete_id, g.source, g.units, g.valid_from, g.expires_on, g.cycle_start,
                    g.cycle_end,
                    COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'available'), 0) AS available,
                    COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'reserved'), 0) AS reserved,
                    COALESCE(SUM(e.units) FILTER (WHERE e.bucket IN ('consumed', 'forfeited')), 0) AS used
               FROM entitlement_grants g
               LEFT JOIN entitlement_entries e ON e.grant_id = g.id AND e.tenant_id = g.tenant_id
              WHERE g.tenant_id = ${T} AND (?::uuid IS NULL OR g.athlete_id = ?::uuid)
              GROUP BY g.id
           )
           SELECT l.athlete_id::text AS athlete_id,
                  COALESCE(SUM(l.available) FILTER (WHERE l.valid_from <= ?::date
                    AND (l.expires_on IS NULL OR l.expires_on >= ?::date)), 0)::int AS available,
                  COALESCE(SUM(l.reserved), 0)::int AS reserved,
                  (SUM(l.units) FILTER (WHERE l.source = 'allowance'
                    AND COALESCE(l.cycle_start, l.valid_from) <= ?::date
                    AND (l.cycle_end IS NULL OR l.cycle_end >= ?::date)))::int AS cycle_included,
                  (SUM(l.used) FILTER (WHERE l.source = 'allowance'
                    AND COALESCE(l.cycle_start, l.valid_from) <= ?::date
                    AND (l.cycle_end IS NULL OR l.cycle_end >= ?::date)))::int AS cycle_used,
                  COALESCE(SUM(l.available) FILTER (WHERE l.expires_on IS NOT NULL
                    AND l.expires_on >= ?::date AND l.expires_on <= ?::date + 7), 0)::int AS expiring_soon,
                  (SELECT COUNT(*) FROM extra_sessions x
                    WHERE x.tenant_id = ${T} AND x.athlete_id = l.athlete_id
                      AND x.status IN ('pending_authorization', 'pending_review'))::int AS open_extras,
                  (SELECT COUNT(*) FROM entitlement_exceptions x
                    WHERE x.tenant_id = ${T} AND x.athlete_id = l.athlete_id
                      AND x.status = 'open')::int AS open_exceptions,
                  (SELECT MAX(t.at) FROM entitlement_txns t
                    WHERE t.tenant_id = ${T} AND t.athlete_id = l.athlete_id) AS last_at
             FROM lots l
            GROUP BY l.athlete_id
            ORDER BY last_at DESC NULLS LAST, l.athlete_id
            LIMIT 500`,
          [athlete, athlete, day, day, day, day, day, day, day, day],
        ),
      );
      const names = await loadNames(
        rows.map((r) => toPublicId("athlete", r.athlete_id)),
        [],
      );
      return {
        players: rows.map((r) => {
          const athleteId = toPublicId("athlete", r.athlete_id);
          return {
            athleteId,
            athleteName: names.athleteName(athleteId),
            available: r.available,
            reserved: r.reserved,
            cycleIncluded: r.cycle_included,
            cycleUsed: r.cycle_used,
            expiringSoon: r.expiring_soon,
            openExtras: r.open_extras,
            openExceptions: r.open_exceptions,
            lastActivityAt: r.last_at === null ? null : new Date(r.last_at).toISOString(),
          };
        }),
      };
    }),
);

export interface PlayerEntitlementsWire {
  child: ChildEntitlementsWire;
  openExtras: number;
  openExceptions: number;
  /** Extra sessions attended this cycle (any status but voided). */
  extrasThisMonth: number;
}

/** `GET /commerce/admin/entitlements/players/:athleteId` — one player's units, every payer's lots. */
export const playerEntitlements = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/entitlements/players/:athleteId",
  },
  async (req: { athleteId: string }): Promise<PlayerEntitlementsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "entitlements.view");
      const athlete = fromPublicId("athlete", req.athleteId);
      const day = today();
      const got = await read(a, async (em) => ({
        lots: await em.execute<
          {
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
          }[]
        >(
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
            WHERE g.tenant_id = ${T} AND g.athlete_id = ?
            GROUP BY g.id
            ORDER BY g.expires_on ASC NULLS LAST, g.granted_at ASC
            LIMIT 500`,
          [athlete],
        ),
        fundings: await em.execute<
          {
            booking_id: string;
            session_id: string;
            athlete_id: string;
            status: "held" | "reserved";
            source: GrantSource | "payg";
            units: number;
            amount_minor: string | null;
            currency: string | null;
            cancel_deadline: Date | string;
            policy_terms: Partial<BookingPolicy> | null;
          }[]
        >(
          `SELECT f.booking_id::text AS booking_id, f.session_id::text AS session_id,
                  f.athlete_id::text AS athlete_id, f.status, f.source, f.units,
                  f.amount_minor::text AS amount_minor, f.currency, f.cancel_deadline,
                  p.terms AS policy_terms
             FROM booking_fundings f
             LEFT JOIN policy_versions p ON p.tenant_id = f.tenant_id AND p.id = f.policy_version_id
            WHERE f.tenant_id = ${T} AND f.athlete_id = ? AND f.status IN ('held', 'reserved')`,
          [athlete],
        ),
        txns: await em.execute<
          {
            id: string;
            athlete_id: string;
            kind: EntitlementTxnKind;
            at: Date | string;
            booking_id: string | null;
            session_id: string | null;
            units: number;
            available_change: number;
          }[]
        >(
          `SELECT t.id::text AS id, t.athlete_id::text AS athlete_id, t.kind, t.at,
                  t.booking_id::text AS booking_id, f.session_id::text AS session_id,
                  COALESCE(SUM(e.units) FILTER (WHERE e.units > 0), 0)::int AS units,
                  COALESCE(SUM(e.units) FILTER (WHERE e.bucket = 'available'), 0)::int AS available_change
             FROM entitlement_txns t
             JOIN entitlement_entries e ON e.txn_id = t.id AND e.tenant_id = t.tenant_id
             LEFT JOIN booking_fundings f ON f.booking_id = t.booking_id AND f.tenant_id = t.tenant_id
            WHERE t.tenant_id = ${T} AND t.athlete_id = ?
            GROUP BY t.id, f.session_id
            ORDER BY t.at DESC, t.id
            LIMIT 100`,
          [athlete],
        ),
        counts: (
          await em.execute<{ extras: number; exceptions: number; month: number }[]>(
            `SELECT
               (SELECT COUNT(*) FROM extra_sessions WHERE tenant_id = ${T} AND athlete_id = ?
                  AND status IN ('pending_authorization', 'pending_review'))::int AS extras,
               (SELECT COUNT(*) FROM entitlement_exceptions WHERE tenant_id = ${T}
                  AND athlete_id = ? AND status = 'open')::int AS exceptions,
               (SELECT COUNT(*) FROM extra_sessions WHERE tenant_id = ${T} AND athlete_id = ?
                  AND status <> 'voided'
                  AND to_char(attended_on, 'YYYY-MM') = ?)::int AS month`,
            [athlete, athlete, athlete, day.slice(0, 7)],
          )
        )[0] ?? { extras: 0, exceptions: 0, month: 0 },
      }));
      const names = await loadNames([req.athleteId], []);
      return {
        child: childEntitlements(
          athlete,
          names.athleteName(req.athleteId),
          got.lots,
          got.fundings,
          got.txns,
          day,
        ),
        openExtras: got.counts.extras,
        openExceptions: got.counts.exceptions,
        extrasThisMonth: got.counts.month,
      };
    }),
);
