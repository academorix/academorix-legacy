import { createHash } from "node:crypto";

/*
 * The figures of the overview and the wall (ACA-845, CTO ruling of 26 Nov): pure rules, no I/O.
 *
 * - The figures job turns an authority's register into CELLS: one per distinct reach signature
 *   (offices, area paths, sports). Every academy lands in exactly one cell, so a sum over the cells
 *   in an official's reach counts each academy once, whatever number of areas or sports it has.
 * - The read keeps only the cells inside the caller's reach (and the view filter `scope`, honoured
 *   only inside reach) and adds them up. Counts of academies only: never a person, never a name.
 *
 * Reach follows the contract (`@academorix/oversight-api/privacy` reach.ts): all of the jurisdiction,
 * or the offices' academies, or areas granted directly with everything under them; a sport list keeps
 * the academies with at least one of those sports (an academy with no sport recorded passes). The
 * register names the office that licenses each academy, which stands for "the office's areas".
 */

/*
 * The unions are spelled out (not derived from the lists) because they travel on the wire and the
 * Encore parser reads only plain unions.
 */

/** The contract's licence words (`LicenceStatus` in the Oversight contract's common.ts). */
export type LicenceStatus =
  | "licensed"
  | "conditions"
  | "expiring"
  | "lapsed"
  | "paused"
  | "suspended"
  | "revoked"
  | "applicant";
export const LICENCE_STATUSES: readonly LicenceStatus[] = [
  "licensed",
  "conditions",
  "expiring",
  "lapsed",
  "paused",
  "suspended",
  "revoked",
  "applicant",
];

/** How an academy reports to its authority (the contract's `ReportsThrough`). */
export type ReportsThrough = "academorix" | "portal" | "import";
export const REPORTS_THROUGH: readonly ReportsThrough[] = ["academorix", "portal", "import"];

/** A licence still held: the academy may run. */
const HELD: ReadonlySet<LicenceStatus> = new Set(["licensed", "conditions", "expiring"]);

/** One academy on the register, as the figures job reads it. */
export interface RegisterAcademy {
  academyRef: string;
  officeIds: readonly string[];
  /** One root-first path per branch area: "uae/dubai/south". */
  areaPaths: readonly string[];
  sports: readonly string[];
  licenceStatus: LicenceStatus;
  /** YYYY-MM-DD, or null. */
  licenceExpiresOn: string | null;
  reportsThrough: ReportsThrough;
  /** YYYY-MM-DD of the last nightly report received, or null. */
  lastReportedOn: string | null;
}

/** The counts, every one a number of academies. */
export interface FigureCounts {
  /** Every academy on the register except applicants. */
  academies: number;
  /** Holding a licence: licensed, with conditions or expiring. */
  licensed: number;
  lapsed: number;
  pausedOrSuspended: number;
  revoked: number;
  applicants: number;
  /** Holding a licence that ends within 30 days (today included). */
  expiringIn30Days: number;
  /** Holding a licence and reporting through Academorix. */
  reportingThroughAcademorix: number;
  /** Reporting through Academorix with no report since the day before yesterday ("late"). */
  lateLastNight: number;
}

export const FIGURE_KEYS = [
  "academies",
  "licensed",
  "lapsed",
  "pausedOrSuspended",
  "revoked",
  "applicants",
  "expiringIn30Days",
  "reportingThroughAcademorix",
  "lateLastNight",
] as const satisfies readonly (keyof FigureCounts)[];

/** Zero of every figure. */
export const zeroCounts = (): FigureCounts => ({
  academies: 0,
  licensed: 0,
  lapsed: 0,
  pausedOrSuspended: 0,
  revoked: 0,
  applicants: 0,
  expiringIn30Days: 0,
  reportingThroughAcademorix: 0,
  lateLastNight: 0,
});

/** A precomputed cell: the reach signature and its counts. */
export interface FigureCell {
  cell: string;
  officeIds: readonly string[];
  areaPaths: readonly string[];
  sports: readonly string[];
  counts: FigureCounts;
}

/** The caller's reach, as the authority principal carries it (lib/auth-data.ts). */
export interface FiguresReach {
  allReach: boolean;
  officeIDs: readonly string[];
  areaIDs: readonly string[];
  /** null = every sport. */
  sports: readonly string[] | null;
}

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of a date `days` after `isoDay`. */
export function addDays(isoDay: string, days: number): string {
  return new Date(Date.parse(`${isoDay}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

const sortedUnique = (xs: readonly string[]) => [...new Set(xs)].sort();

/** The cell id of a reach signature: SHA-256 of its sorted parts. */
export function cellIdOf(sig: {
  officeIds: readonly string[];
  areaPaths: readonly string[];
  sports: readonly string[];
}): string {
  const body = JSON.stringify([
    sortedUnique(sig.officeIds),
    sortedUnique(sig.areaPaths),
    sortedUnique(sig.sports),
  ]);
  return createHash("sha256").update(body).digest("hex");
}

/** Add one academy's counts into `c`, as of `today` (YYYY-MM-DD, the job's day in UTC). */
export function countAcademy(c: FigureCounts, a: RegisterAcademy, today: string): void {
  if (a.licenceStatus === "applicant") {
    c.applicants += 1;
    return;
  }
  c.academies += 1;
  if (a.licenceStatus === "lapsed") c.lapsed += 1;
  if (a.licenceStatus === "paused" || a.licenceStatus === "suspended") c.pausedOrSuspended += 1;
  if (a.licenceStatus === "revoked") c.revoked += 1;
  if (!HELD.has(a.licenceStatus)) return;
  c.licensed += 1;
  if (
    a.licenceExpiresOn !== null &&
    a.licenceExpiresOn >= today &&
    a.licenceExpiresOn <= addDays(today, 30)
  )
    c.expiringIn30Days += 1;
  if (a.reportsThrough !== "academorix") return;
  c.reportingThroughAcademorix += 1;
  if (a.lastReportedOn === null || a.lastReportedOn < addDays(today, -1)) c.lateLastNight += 1;
}

/** The figures job: an authority's register → its cells (sorted by cell id). */
export function computeFigureCells(
  register: readonly RegisterAcademy[],
  today: string,
): FigureCell[] {
  const cells = new Map<string, FigureCell>();
  for (const a of register) {
    const sig = {
      officeIds: sortedUnique(a.officeIds),
      areaPaths: sortedUnique(a.areaPaths),
      sports: sortedUnique(a.sports),
    };
    const id = cellIdOf(sig);
    let cell = cells.get(id);
    if (!cell) {
      cell = { cell: id, ...sig, counts: zeroCounts() };
      cells.set(id, cell);
    }
    countAcademy(cell.counts, a, today);
  }
  return [...cells.values()].sort((x, y) => x.cell.localeCompare(y.cell));
}

const segmentsOf = (path: string) => path.split("/").filter((s) => s !== "");

/** Whether a cell is inside the reach. */
export function cellInReach(
  cell: Pick<FigureCell, "officeIds" | "areaPaths" | "sports">,
  reach: FiguresReach,
): boolean {
  if (reach.sports !== null && cell.sports.length > 0) {
    if (!cell.sports.some((s) => reach.sports!.includes(s))) return false;
  }
  if (reach.allReach) return true;
  if (cell.officeIds.some((o) => reach.officeIDs.includes(o))) return true;
  return cell.areaPaths.some((p) => segmentsOf(p).some((s) => reach.areaIDs.includes(s)));
}

/** Whether a cell is in the view filter `scope` (an office id or an area id). */
export function cellInScope(cell: FigureCell, scope: string): boolean {
  return (
    cell.officeIds.includes(scope) || cell.areaPaths.some((p) => segmentsOf(p).includes(scope))
  );
}

/**
 * Whether `scope` lies inside the reach. Granted directly, or the whole jurisdiction and some academy
 * is there, or an area at or under a granted area (or in a granted office) on some in-reach cell.
 * Anything else, a wider area above the grant included, is outside.
 */
export function scopeInReach(
  scope: string,
  reach: FiguresReach,
  cells: readonly FigureCell[],
): boolean {
  if (reach.officeIDs.includes(scope) || reach.areaIDs.includes(scope)) return true;
  return cells.some((c) => {
    if (!cellInReach(c, reach) || !cellInScope(c, scope)) return false;
    if (reach.allReach) return true;
    if (c.officeIds.some((o) => reach.officeIDs.includes(o))) return true;
    return c.areaPaths.some((p) => {
      const segs = segmentsOf(p);
      const at = segs.indexOf(scope);
      return at >= 0 && segs.slice(0, at + 1).some((s) => reach.areaIDs.includes(s));
    });
  });
}

/** Sum the cells' counts. */
export function sumCounts(cells: readonly FigureCell[]): FigureCounts {
  const out = zeroCounts();
  for (const c of cells) for (const k of FIGURE_KEYS) out[k] += c.counts[k];
  return out;
}

/**
 * The read: the cells inside the reach (and the scope), added up. `null` when the scope lies outside
 * the reach (the caller answers `not_found`).
 */
export function figuresFor(
  cells: readonly FigureCell[],
  reach: FiguresReach,
  scope: string | null,
): FigureCounts | null {
  if (scope !== null && !scopeInReach(scope, reach, cells)) return null;
  return sumCounts(
    cells.filter((c) => cellInReach(c, reach) && (scope === null || cellInScope(c, scope))),
  );
}

/** The cache key part of a read: SHA-256 of the reach and the scope (never a person). */
export function readKeyOf(reach: FiguresReach, scope: string | null): string {
  const body = JSON.stringify([
    reach.allReach,
    sortedUnique(reach.officeIDs),
    sortedUnique(reach.areaIDs),
    reach.sports === null ? null : sortedUnique(reach.sports),
    scope,
  ]);
  return createHash("sha256").update(body).digest("hex");
}

/* Register input checks (the internal register write). */

const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const PATH = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}){0,7}$/;
const SPORT = /^[a-z][a-z0-9_]{0,39}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The first problem with a register row, as a short field path; null when it is fine. */
export function registerRowProblem(a: RegisterAcademy): string | null {
  if (!REF.test(a.academyRef)) return "academyRef";
  if (a.officeIds.length > 8 || !a.officeIds.every((o) => ID.test(o))) return "officeIds";
  if (a.areaPaths.length < 1 || a.areaPaths.length > 32 || !a.areaPaths.every((p) => PATH.test(p)))
    return "areaPaths";
  if (a.sports.length > 32 || !a.sports.every((s) => SPORT.test(s))) return "sports";
  if (!(LICENCE_STATUSES as readonly string[]).includes(a.licenceStatus)) return "licenceStatus";
  if (a.licenceExpiresOn !== null && !isDay(a.licenceExpiresOn)) return "licenceExpiresOn";
  if (!(REPORTS_THROUGH as readonly string[]).includes(a.reportsThrough)) return "reportsThrough";
  if (a.lastReportedOn !== null && !isDay(a.lastReportedOn)) return "lastReportedOn";
  return null;
}

/** The most register rows one write takes. */
export const MAX_REGISTER_ROWS = 5000;
