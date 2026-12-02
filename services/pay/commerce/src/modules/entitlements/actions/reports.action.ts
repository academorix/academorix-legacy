import { parseIsoDate } from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { scheduling, tenancy } from "~encore/clients";

import { guard, coded } from "#lib/errors";
import { me, read, staff } from "../../commerce/services/shared.service";
import { recordAudit } from "../../commerce/functions/report-audit.function";
import {
  REPORT_PARTS,
  sessionReportCsv,
  type SessionReportPart,
} from "../functions/report-csv.function";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.41 — session reports for finance (entitlements.view), all SUMs over commerce's own
 * rows for a date window:
 *
 *   utilisation   funded bookings by programme | coach | venue | kind: booked, attended (consumed),
 *                 no-show / late cancel (forfeited), released, still open; units used
 *   revenue       earned per group and currency: pay-as-you-go amounts, plus units used valued at
 *                 their lot's list price (price version ÷ units in the lot)
 *   roll-forward  the unused-units liability per currency: opening, granted, used, forfeited,
 *                 expired, other (corrections / adjustments), closing — units and value
 *   sessions      one row per funding (the reconciliation export by session; no names)
 *
 * Values are list prices: a sibling discount or promotion on a pack or plan is not spread back
 * over its units (the money ledger keeps the invoiced amounts). Make-up, trial and staff lots have
 * no price and report under a null currency at no value.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const MAX_SESSION_ROWS = 5000;

export type SessionReportGroup = "programme" | "coach" | "venue" | "kind";
const GROUPS: readonly SessionReportGroup[] = ["programme", "coach", "venue", "kind"];

export interface SessionMoneyWire {
  currency: string;
  amountMinor: number;
}

export interface SessionUtilisationRowWire {
  /** Scope path, stf_…, res_… or the session kind; "" when not recorded. */
  key: string;
  label: string;
  bookings: number;
  attended: number;
  forfeited: number;
  released: number;
  open: number;
  unitsUsed: number;
  earned: SessionMoneyWire[];
}

export interface UnitRollForwardWire {
  /** null: lots with no price (make-up, trial, staff adjustments). */
  currency: string | null;
  openingUnits: number;
  grantedUnits: number;
  usedUnits: number;
  forfeitedUnits: number;
  expiredUnits: number;
  otherUnits: number;
  closingUnits: number;
  openingMinor: number;
  grantedMinor: number;
  usedMinor: number;
  forfeitedMinor: number;
  expiredMinor: number;
  otherMinor: number;
  closingMinor: number;
}

export interface SessionFundingRowWire {
  bookingId: string;
  sessionId: string;
  startsAt: string | null;
  programme: string;
  kind: string;
  source: string;
  status: string;
  units: number;
  amountMinor: number | null;
  currency: string | null;
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
}

export interface SessionReportWire {
  from: string;
  to: string;
  by: SessionReportGroup;
  rows: SessionUtilisationRowWire[];
  rollForward: UnitRollForwardWire[];
  sessions: SessionFundingRowWire[];
  /** More sessions than the export carries: narrow the window. */
  truncated: boolean;
}

interface ReportRequest {
  from: Query<string>;
  to: Query<string>;
  by?: Query<string>;
}

const keyExpr = (by: SessionReportGroup) =>
  by === "programme"
    ? "COALESCE(f.session_scope_path::text, '')"
    : by === "kind"
      ? "COALESCE(f.session_kind, '')"
      : "COALESCE(x.k, '')";

const fromExpr = (by: SessionReportGroup) =>
  by === "coach"
    ? "booking_fundings f LEFT JOIN LATERAL unnest(f.session_coach_ids) AS x(k) ON true"
    : by === "venue"
      ? "booking_fundings f LEFT JOIN LATERAL unnest(f.session_resource_ids) AS x(k) ON true"
      : "booking_fundings f";

/** In the window: the session's start, or (rows funded before E.41) the funding's creation. */
const IN_WINDOW = `COALESCE(f.session_starts_at, f.created_at) >= ?::date
  AND COALESCE(f.session_starts_at, f.created_at) < (?::date + 1)`;

const num = (v: unknown) => Number(v ?? 0);

/** The report for a window (entitlements.view): the JSON endpoint and the CSV export both build it here. */
async function buildSessionReport(req: ReportRequest): Promise<SessionReportWire> {
  {
    {
      const a = me();
      staff(a, "entitlements.view");
      const from = parseIsoDate(req.from, "from");
      const to = parseIsoDate(req.to, "to");
      if (to < from)
        throw coded.invalidArgument(
          "commerce_window_ends_before_it_starts",
          "The window ends before it starts",
        );
      const by = (req.by ?? "programme") as SessionReportGroup;
      if (!GROUPS.includes(by))
        throw coded.invalidArgument(
          "commerce_programme_coach_venue_or_kind",
          "by: programme, coach, venue or kind",
        );
      const out = await read(a, async (em) => {
        const util = await em.execute<
          {
            key: string;
            bookings: string;
            attended: string;
            forfeited: string;
            released: string;
            open: string;
            units_used: string | null;
          }[]
        >(
          `SELECT ${keyExpr(by)} AS key, COUNT(*) AS bookings,
                  COUNT(*) FILTER (WHERE f.status = 'consumed') AS attended,
                  COUNT(*) FILTER (WHERE f.status = 'forfeited') AS forfeited,
                  COUNT(*) FILTER (WHERE f.status IN ('released', 'expired')) AS released,
                  COUNT(*) FILTER (WHERE f.status IN ('held', 'reserved')) AS open,
                  SUM(f.units) FILTER (WHERE f.status IN ('consumed', 'forfeited')) AS units_used
             FROM ${fromExpr(by)}
            WHERE f.tenant_id = ${T} AND ${IN_WINDOW}
            GROUP BY 1 ORDER BY 2 DESC, 1`,
          [from, to],
        );
        const earned = await em.execute<{ key: string; currency: string; minor: string }[]>(
          `SELECT key, currency, round(SUM(v))::bigint::text AS minor FROM (
             SELECT ${keyExpr(by)} AS key, f.currency, f.amount_minor::numeric AS v
               FROM ${fromExpr(by)}
              WHERE f.tenant_id = ${T} AND ${IN_WINDOW} AND f.source = 'payg'
                AND f.status IN ('consumed', 'forfeited')
             UNION ALL
             SELECT ${keyExpr(by)} AS key, pv.currency, d.units::numeric * pv.price_minor / g.units
               FROM ${fromExpr(by)}
               CROSS JOIN LATERAL jsonb_to_recordset(f.draws) AS d("grantId" uuid, units int)
               JOIN entitlement_grants g ON g.tenant_id = f.tenant_id AND g.id = d."grantId"
               JOIN price_versions pv ON pv.tenant_id = g.tenant_id AND pv.id = g.price_version_id
              WHERE f.tenant_id = ${T} AND ${IN_WINDOW} AND f.status IN ('consumed', 'forfeited')
           ) e WHERE currency IS NOT NULL GROUP BY key, currency`,
          [from, to, from, to],
        );
        const roll = await em.execute<Record<string, string | null>[]>(
          `WITH v AS (
             SELECT g.id, pv.currency,
                    CASE WHEN pv.id IS NULL THEN 0 ELSE pv.price_minor::numeric / g.units END AS uv
               FROM entitlement_grants g
               LEFT JOIN price_versions pv ON pv.tenant_id = g.tenant_id AND pv.id = g.price_version_id
              WHERE g.tenant_id = ${T}),
           m AS (
             SELECT e.grant_id, e.bucket, e.units, t.kind, t.at >= ?::date AS inside
               FROM entitlement_entries e
               JOIN entitlement_txns t ON t.tenant_id = e.tenant_id AND t.id = e.txn_id
              WHERE e.tenant_id = ${T} AND t.at < (?::date + 1))
           SELECT v.currency,
             SUM(m.units) FILTER (WHERE NOT m.inside AND m.bucket IN ('available', 'reserved'))::text AS opening_u,
             SUM(m.units) FILTER (WHERE m.inside AND m.kind = 'grant' AND m.bucket = 'available')::text AS granted_u,
             SUM(m.units) FILTER (WHERE m.inside AND m.bucket = 'consumed')::text AS used_u,
             SUM(m.units) FILTER (WHERE m.inside AND m.bucket = 'forfeited')::text AS forfeited_u,
             SUM(m.units) FILTER (WHERE m.inside AND m.bucket = 'expired')::text AS expired_u,
             SUM(m.units) FILTER (WHERE m.bucket IN ('available', 'reserved'))::text AS closing_u,
             round(SUM(m.units * v.uv) FILTER (WHERE NOT m.inside AND m.bucket IN ('available', 'reserved')))::text AS opening_v,
             round(SUM(m.units * v.uv) FILTER (WHERE m.inside AND m.kind = 'grant' AND m.bucket = 'available'))::text AS granted_v,
             round(SUM(m.units * v.uv) FILTER (WHERE m.inside AND m.bucket = 'consumed'))::text AS used_v,
             round(SUM(m.units * v.uv) FILTER (WHERE m.inside AND m.bucket = 'forfeited'))::text AS forfeited_v,
             round(SUM(m.units * v.uv) FILTER (WHERE m.inside AND m.bucket = 'expired'))::text AS expired_v,
             round(SUM(m.units * v.uv) FILTER (WHERE m.bucket IN ('available', 'reserved')))::text AS closing_v
             FROM m JOIN v ON v.id = m.grant_id
            GROUP BY v.currency ORDER BY v.currency NULLS LAST`,
          [from, to],
        );
        const sessions = await em.execute<
          {
            booking_id: string;
            session_id: string;
            starts_at: string | Date | null;
            programme: string | null;
            kind: string | null;
            source: string;
            status: string;
            units: number;
            amount_minor: string | null;
            currency: string | null;
            list_minor: string | null;
            sibling_minor: string;
            promotion_minor: string;
          }[]
        >(
          `SELECT f.booking_id::text AS booking_id, f.session_id::text AS session_id,
                  f.session_starts_at AS starts_at, f.session_scope_path::text AS programme,
                  f.session_kind AS kind, f.source, f.status, f.units, f.amount_minor::text,
                  f.currency, f.list_minor::text, f.sibling_minor::text, f.promotion_minor::text
             FROM booking_fundings f
            WHERE f.tenant_id = ${T} AND ${IN_WINDOW}
            ORDER BY COALESCE(f.session_starts_at, f.created_at), f.booking_id
            LIMIT ${MAX_SESSION_ROWS + 1}`,
          [from, to],
        );
        return { util, earned, roll, sessions };
      });

      // Labels: programmes from tenancy's tree, venues and coaches from scheduling.
      const names = new Map<string, string>();
      if (by === "programme" || out.sessions.length) {
        const ctx = await tenancy.context().catch(() => null);
        for (const s of ctx?.scopes ?? []) names.set(s.path, s.name);
      }
      if (by === "coach" || by === "venue") {
        const ids = out.util.map((r) => r.key).filter(Boolean);
        const { labels } = await scheduling
          .sessionLabelsInternal({
            resourceIds: by === "venue" ? ids : [],
            staffIds: by === "coach" ? ids : [],
          })
          .catch(() => ({ labels: [] as { id: string; name: string }[] }));
        for (const l of labels) names.set(l.id, l.name);
      }
      const earnedBy = new Map<string, SessionMoneyWire[]>();
      for (const e of out.earned)
        earnedBy.set(e.key, [
          ...(earnedBy.get(e.key) ?? []),
          { currency: e.currency, amountMinor: num(e.minor) },
        ]);
      const truncated = out.sessions.length > MAX_SESSION_ROWS;
      return {
        from,
        to,
        by,
        rows: out.util.map((r) => ({
          key: r.key,
          label: names.get(r.key) ?? r.key,
          bookings: num(r.bookings),
          attended: num(r.attended),
          forfeited: num(r.forfeited),
          released: num(r.released),
          open: num(r.open),
          unitsUsed: num(r.units_used),
          earned: earnedBy.get(r.key) ?? [],
        })),
        rollForward: out.roll.map((r) => {
          const u = (k: string) => num(r[`${k}_u`]);
          const v = (k: string) => num(r[`${k}_v`]);
          return {
            currency: r.currency ?? null,
            openingUnits: u("opening"),
            grantedUnits: u("granted"),
            usedUnits: u("used"),
            forfeitedUnits: u("forfeited"),
            expiredUnits: u("expired"),
            otherUnits:
              u("closing") -
              u("opening") -
              u("granted") +
              u("used") +
              u("forfeited") +
              u("expired"),
            closingUnits: u("closing"),
            openingMinor: v("opening"),
            grantedMinor: v("granted"),
            usedMinor: v("used"),
            forfeitedMinor: v("forfeited"),
            expiredMinor: v("expired"),
            otherMinor:
              v("closing") -
              v("opening") -
              v("granted") +
              v("used") +
              v("forfeited") +
              v("expired"),
            closingMinor: v("closing"),
          };
        }),
        sessions: out.sessions.slice(0, MAX_SESSION_ROWS).map((s) => ({
          bookingId: toPublicId("sessionBooking", s.booking_id),
          sessionId: toPublicId("event", s.session_id),
          startsAt: s.starts_at ? new Date(s.starts_at).toISOString() : null,
          programme: s.programme ? (names.get(s.programme) ?? s.programme) : "",
          kind: s.kind ?? "",
          source: s.source,
          status: s.status,
          units: s.units,
          amountMinor: s.amount_minor === null ? null : num(s.amount_minor),
          currency: s.currency,
          listMinor: s.list_minor === null ? null : num(s.list_minor),
          siblingMinor: num(s.sibling_minor),
          promotionMinor: num(s.promotion_minor),
        })),
        truncated,
      };
    }
  }
}

/** `GET /commerce/admin/reports/sessions?from=&to=&by=` — entitlements.view. */
export const sessionReport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/reports/sessions",
  },
  async (req: ReportRequest): Promise<SessionReportWire> =>
    guard(async () => {
      await gate.requireModule("memberships", me().tenantID);
      return buildSessionReport(req);
    }),
);

interface ReportCsvRequest extends ReportRequest {
  /** utilisation | rollforward | sessions (default utilisation). */
  part?: Query<string>;
}

/**
 * `GET /commerce/admin/reports/sessions/csv?from=&to=&by=&part=` — the session report as a CSV file (spec 058
 * E.41). `entitlements.view` to read it and `reports.export` to take it away, audited as `report.exported`
 * with the part and the row count only (never a row). `truncated` says the sessions part was cut at 5,000.
 */
export const sessionReportCsvExport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/reports/sessions/csv",
  },
  async (req: ReportCsvRequest): Promise<SessionReportCsvWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "reports.export");
      const part = (req.part ?? "utilisation") as SessionReportPart;
      if (!REPORT_PARTS.includes(part))
        throw coded.invalidArgument(
          "commerce_utilisation_rollforward_or_sessions",
          "part: utilisation, rollforward or sessions",
        );
      const report = await buildSessionReport(req);
      const out = sessionReportCsv(report, part);
      await recordAudit(a, a.tenantID, {
        action: "report.exported",
        scopePath: a.grantedPaths[0] ?? "",
        target: { type: "report", id: `session-report-${part}`, label: out.filename },
        changes: [{ field: "rows", after: out.rows, class: "internal" }],
      });
      return { ...out, truncated: report.truncated && part === "sessions" };
    }),
);

export interface SessionReportCsvWire {
  filename: string;
  csv: string;
  rows: number;
  truncated: boolean;
}
