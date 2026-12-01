import { appendAuditLine } from "../../audit/services/audit-store";
import { withAuthority, withFiguresJobList, type Em } from "../functions/authority-context";
import {
  computeFigureCells,
  type FigureCell,
  type LicenceStatus,
  type RegisterAcademy,
  type ReportsThrough,
} from "../functions/figures";
import { getOrm } from "../../../database/orm";

/*
 * The store of the figures (ACA-845). Every statement runs inside `withAuthority` (one authority per
 * transaction, RLS on `authority_id`), except the job's list of authorities, which is SELECT only.
 * The read of the overview and the wall touches `authority_figure_cells` and `authority_figure_runs`
 * only: never the register, never another service.
 */

interface CellSqlRow {
  cell: string;
  office_ids: string[];
  area_paths: string[];
  sports: string[];
  academies: number;
  licensed: number;
  lapsed: number;
  paused_or_suspended: number;
  revoked: number;
  applicants: number;
  expiring_in_30_days: number;
  reporting_through_academorix: number;
  late_last_night: number;
}

interface RegisterSqlRow {
  academy_ref: string;
  office_ids: string[];
  area_paths: string[];
  sports: string[];
  licence_status: string;
  licence_expires_on: string | null;
  reports_through: string;
  last_reported_on: string | null;
}

/** A text[] parameter, bound as JSON and unpacked in SQL (never a hand-built array literal). */
const json = (xs: readonly string[]) => JSON.stringify(xs);

const cellOf = (r: CellSqlRow): FigureCell => ({
  cell: r.cell,
  officeIds: r.office_ids,
  areaPaths: r.area_paths,
  sports: r.sports,
  counts: {
    academies: r.academies,
    licensed: r.licensed,
    lapsed: r.lapsed,
    pausedOrSuspended: r.paused_or_suspended,
    revoked: r.revoked,
    applicants: r.applicants,
    expiringIn30Days: r.expiring_in_30_days,
    reportingThroughAcademorix: r.reporting_through_academorix,
    lateLastNight: r.late_last_night,
  },
});

/** The authority's precomputed cells and when they were worked out (null before the first run). */
export async function readFigureCells(
  authorityId: string,
): Promise<{ cells: FigureCell[]; workedOutAt: string | null }> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    const rows = await em.execute<CellSqlRow[]>(
      `SELECT cell, office_ids, area_paths, sports, academies, licensed, lapsed, paused_or_suspended,
              revoked, applicants, expiring_in_30_days, reporting_through_academorix, late_last_night
         FROM authority_figure_cells ORDER BY cell`,
    );
    const run = await em.execute<{ worked_out_at: Date | string }[]>(
      `SELECT worked_out_at FROM authority_figure_runs`,
    );
    const at = run[0]?.worked_out_at;
    return {
      cells: rows.map(cellOf),
      workedOutAt: at === undefined ? null : new Date(at).toISOString(),
    };
  });
}

const dayOf = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : String(v).slice(0, 10);

async function readRegister(em: Em): Promise<RegisterAcademy[]> {
  const rows = await em.execute<RegisterSqlRow[]>(
    `SELECT academy_ref, office_ids, area_paths, sports, licence_status,
            to_char(licence_expires_on, 'YYYY-MM-DD') AS licence_expires_on, reports_through,
            to_char(last_reported_on, 'YYYY-MM-DD') AS last_reported_on
       FROM academy_register`,
  );
  return rows.map((r) => ({
    academyRef: r.academy_ref,
    officeIds: r.office_ids,
    areaPaths: r.area_paths,
    sports: r.sports,
    licenceStatus: r.licence_status as LicenceStatus,
    licenceExpiresOn: dayOf(r.licence_expires_on),
    reportsThrough: r.reports_through as ReportsThrough,
    lastReportedOn: dayOf(r.last_reported_on),
  }));
}

/** Work out one authority's figures from its register and replace its cells (one transaction). */
export async function workOutFigures(
  authorityId: string,
  now: Date,
): Promise<{ registerRows: number; cells: number }> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    const register = await readRegister(em);
    const cells = computeFigureCells(register, now.toISOString().slice(0, 10));
    await em.execute(`DELETE FROM authority_figure_cells`);
    for (const c of cells) {
      const n = c.counts;
      await em.execute(
        `INSERT INTO authority_figure_cells (authority_id, cell, office_ids, area_paths, sports,
           academies, licensed, lapsed, paused_or_suspended, revoked, applicants, expiring_in_30_days,
           reporting_through_academorix, late_last_night, worked_out_at)
         VALUES (?, ?, ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          authorityId,
          c.cell,
          json(c.officeIds),
          json(c.areaPaths),
          json(c.sports),
          n.academies,
          n.licensed,
          n.lapsed,
          n.pausedOrSuspended,
          n.revoked,
          n.applicants,
          n.expiringIn30Days,
          n.reportingThroughAcademorix,
          n.lateLastNight,
          now,
        ],
      );
    }
    await em.execute(
      `INSERT INTO authority_figure_runs (authority_id, worked_out_at, register_rows, cells)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (authority_id) DO UPDATE
         SET worked_out_at = EXCLUDED.worked_out_at, register_rows = EXCLUDED.register_rows,
             cells = EXCLUDED.cells`,
      [authorityId, now, register.length, cells.length],
    );
    return { registerRows: register.length, cells: cells.length };
  });
}

/**
 * Replace an authority's register with `rows` (an import replaces the whole register). The replace is a
 * system line of the authority's audit log (how many academies, never which), written in the same
 * transaction.
 */
export async function replaceRegister(
  authorityId: string,
  rows: readonly RegisterAcademy[],
): Promise<number> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    await em.execute(`DELETE FROM academy_register`);
    for (const a of rows) {
      await em.execute(
        `INSERT INTO academy_register (authority_id, academy_ref, office_ids, area_paths, sports,
           licence_status, licence_expires_on, reports_through, last_reported_on)
         VALUES (?, ?, ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ?, ?::date, ?, ?::date)`,
        [
          authorityId,
          a.academyRef,
          json(a.officeIds),
          json(a.areaPaths),
          json(a.sports),
          a.licenceStatus,
          a.licenceExpiresOn,
          a.reportsThrough,
          a.lastReportedOn,
        ],
      );
    }
    await appendAuditLine(em, authorityId, {
      actor: { kind: "system" },
      kind: "system",
      what: { key: "oversight.audit.text.register_replaced", params: { academies: rows.length } },
      academy: { kind: "all" },
    });
    return rows.length;
  });
}

/** Every authority with a register, cells or a run: the figures job's list (SELECT only). */
export async function authoritiesToWorkOut(): Promise<string[]> {
  return withFiguresJobList(await getOrm(), async (em) => {
    const rows = await em.execute<{ authority_id: string }[]>(
      `SELECT authority_id FROM academy_register
       UNION SELECT authority_id FROM authority_figure_cells
       UNION SELECT authority_id FROM authority_figure_runs
       ORDER BY authority_id`,
    );
    return rows.map((r) => r.authority_id);
  });
}
