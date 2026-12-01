import { formatMoney, type Money } from "@academorix/domain";

import { percentOf } from "./role-facts";

/*
 * The owner / admin phase 4 tools (agent/tools/owner.ts), the pure part: the academy's trends as
 * plain facts from the reports snapshot — academy-level counts, rates and money, never a child's
 * name, never a score or ranking of a child. No Encore. Money is pre-formatted from integer minor
 * units for the model; the raw Money stays on the server for answer blocks. The snapshot's rates
 * (attendance, collections, occupancy, roster fill) are 0–1 ratios: the model reads whole percents
 * (ACA-2722 found them sent unscaled, so 87% read as 1).
 */

/** The fields of reports' owner snapshot read here (OwnerSnapshotWire); rates are 0–1 ratios. */
export interface SnapshotLike {
  asOf: string;
  attendance: { rate30d: number | null; delta: number | null; atRisk: number };
  collections: { collectedThisMonth: Money; invoicedThisMonth: Money; rate: number | null } | null;
  arrears: { total: Money; over60: Money; payers: number } | null;
  capacity: { occupancy: number | null; rosterFill: number | null; fullSquads: number };
}

const pct = (v: number | null) => percentOf(v);

export function trendFacts(s: SnapshotLike) {
  const model = {
    asOf: s.asOf,
    attendance: {
      ratePercentLast30Days: pct(s.attendance.rate30d),
      changeInPoints: s.attendance.delta === null ? null : Math.round(s.attendance.delta),
      athletesWithFallingAttendance: s.attendance.atRisk,
    },
    ...(s.collections
      ? {
          collections: {
            collectedThisMonth: formatMoney(s.collections.collectedThisMonth),
            invoicedThisMonth: formatMoney(s.collections.invoicedThisMonth),
            collectedPercent: pct(s.collections.rate),
          },
        }
      : {}),
    ...(s.arrears
      ? {
          arrears: {
            total: formatMoney(s.arrears.total),
            olderThan60Days: formatMoney(s.arrears.over60),
            payers: s.arrears.payers,
          },
        }
      : {}),
    capacity: {
      occupancyPercent: pct(s.capacity.occupancy),
      rosterFillPercent: pct(s.capacity.rosterFill),
      fullSquads: s.capacity.fullSquads,
    },
  };
  const raw = {
    attendanceRate: pct(s.attendance.rate30d),
    attendanceDelta: s.attendance.delta,
    atRisk: s.attendance.atRisk,
    collected: s.collections?.collectedThisMonth ?? null,
    invoiced: s.collections?.invoicedThisMonth ?? null,
    arrears: s.arrears?.total ?? null,
    occupancy: pct(s.capacity.occupancy),
  };
  return { model, raw };
}

export const WRITEUP_PERIODS = ["month", "term", "season"] as const;
export type WriteupPeriod = (typeof WRITEUP_PERIODS)[number];

/** How a report write-up should read (the model writes it; the person edits and sends it). */
export const WRITEUP_GUIDE = [
  "Start with one sentence on how the academy is doing.",
  "Then attendance, then money (only if given), then capacity, each in one or two sentences.",
  "Use only the figures given; say when a figure is not available.",
  "Never name or single out a child, and never score or rank children.",
];
