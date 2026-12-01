// Academorix file contract:
// Purpose: the Ops Academies list's derived parts (board OpsAcademies): the header figures, the
//   figure tiles that filter, the pages of the list and the "Export" file.
// Boundary: pure; reads only the operator academies list and subscriptions (names, addresses,
//   states, counts and amounts); the export never carries the owner (a person), and a cell that
//   could run as a formula is quoted safely.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0015-ops-console.md

import {
  billingOf,
  lifecycleOf,
  type Billing,
  type BillingInput,
  type Lifecycle,
  type LifecycleInput,
  type SubscriptionLike,
} from "./lifecycle.function.ts";

export interface AcademyRow extends LifecycleInput, BillingInput {
  id: string;
  name: string;
  slug: string;
  plan: string | null;
  dataRegion: string;
  country: string | null;
  createdAt: string;
  usage: { athletes: number | null; staffLogins: number | null };
  limits: { athletes: number | null; staffLogins: number | null };
  /** ACA-2633: the plan's monthly amount (integer minor units); absent or null when not read. */
  monthly?: { amountMinor: number; currency: string } | null;
  /** ACA-2633: when anyone in the academy was last active (ISO); absent or null when unknown. */
  lastActiveAt?: string | null;
  /** ACA-2633: the founding offer key the academy holds; absent or null without one. */
  foundingOffer?: string | null;
}

/** Whether the academy holds a founding offer (the "Founding offer" tile and view). */
export const holdsFoundingOffer = (a: Pick<AcademyRow, "foundingOffer">): boolean =>
  typeof a.foundingOffer === "string" && a.foundingOffer.length > 0;

/* ---------------------------------------------------------------- header figures */

export interface AcademyFigures {
  total: number;
  live: number;
  trial: number;
  pastDue: number;
  /** Athletes across every academy whose count was read; null when none could be read. */
  athletes: number | null;
  /** The data regions that hold at least one live academy. */
  liveRegions: number;
  /** Academies holding a founding offer (board: "Founding offer", ACA-2633). */
  founding: number;
}

export function academyFigures(
  rows: readonly AcademyRow[],
  subs: ReadonlyMap<string, SubscriptionLike>,
): AcademyFigures {
  let live = 0;
  let trial = 0;
  let pastDue = 0;
  let founding = 0;
  let athletes: number | null = null;
  const regions = new Set<string>();
  for (const a of rows) {
    if (lifecycleOf(a) === "live") {
      live += 1;
      regions.add(a.dataRegion);
    }
    const billing = billingOf(a, subs.get(a.id) ?? null);
    if (billing === "trial") trial += 1;
    if (billing === "pastDue") pastDue += 1;
    if (a.usage.athletes !== null) athletes = (athletes ?? 0) + a.usage.athletes;
    if (holdsFoundingOffer(a)) founding += 1;
  }
  return {
    total: rows.length,
    live,
    trial,
    pastDue,
    athletes,
    liveRegions: regions.size,
    founding,
  };
}

/* ---------------------------------------------------------------- figure tiles that filter */

/** The figure tiles (board: Live, On trial, Past due); each one sets the matching filter. */
export const QUICK_VIEWS = ["live", "trial", "pastDue"] as const;
export type QuickView = (typeof QUICK_VIEWS)[number];

export interface StateFilter {
  lifecycle: Lifecycle | "all";
  billing: Billing | "all";
}

/** The filters a tile sets: Live is a lifecycle; On trial and Past due are billing states. */
export function quickViewFilter(view: QuickView): StateFilter {
  if (view === "live") return { lifecycle: "live", billing: "all" };
  return { lifecycle: "all", billing: view };
}

/** The tile the filters show exactly, so it reads as pressed; null when none does. */
export function selectedQuickView(filter: StateFilter): QuickView | null {
  for (const view of QUICK_VIEWS) {
    const f = quickViewFilter(view);
    if (f.lifecycle === filter.lifecycle && f.billing === filter.billing) return view;
  }
  return null;
}

/** Pressing a tile turns its filter on, or back to every academy when it is the one already on. */
export function toggleQuickView(filter: StateFilter, view: QuickView): StateFilter {
  return selectedQuickView(filter) === view
    ? { lifecycle: "all", billing: "all" }
    : quickViewFilter(view);
}

/* ---------------------------------------------------------------- pages */

/** Rows per page on the Academies list. */
export const ACADEMIES_PAGE_SIZE = 25;

export const pageCount = (total: number, size: number): number =>
  Math.max(1, Math.ceil(total / Math.max(1, size)));

/** A page number kept inside 1 … pages (a filter can shrink the list under the current page). */
export const clampPage = (page: number, total: number, size: number): number =>
  Math.min(Math.max(1, Math.trunc(page) || 1), pageCount(total, size));

export function pageSlice<T>(rows: readonly T[], page: number, size: number): T[] {
  const p = clampPage(page, rows.length, size);
  return rows.slice((p - 1) * size, p * size);
}

/** "1 to 25 of 60": the first and last row shown (both 0 when the list is empty). */
export function pageRange(
  page: number,
  total: number,
  size: number,
): { from: number; to: number; total: number } {
  if (total === 0) return { from: 0, to: 0, total };
  const p = clampPage(page, total, size);
  return { from: (p - 1) * size + 1, to: Math.min(total, p * size), total };
}

/** The page buttons: every page up to seven, else the first, the last and the current ±1 with gaps. */
export function pageWindow(current: number, pages: number): (number | "gap")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, current - 1, current, current + 1]);
  const out: (number | "gap")[] = [];
  let last = 0;
  for (let n = 1; n <= pages; n += 1) {
    if (!keep.has(n)) continue;
    if (n - last > 1) out.push("gap");
    out.push(n);
    last = n;
  }
  return out;
}

/* ---------------------------------------------------------------- export */

/** The export's columns, in order (stable machine names, like every Ops export). */
export const ACADEMIES_CSV_HEAD = [
  "academy",
  "address",
  "lifecycle",
  "billing",
  "plan",
  "athletes",
  "athletes_limit",
  "staff_logins",
  "staff_logins_limit",
  "country",
  "region",
  "created",
  "monthly_minor",
  "monthly_currency",
  "last_active",
  "founding_offer",
] as const;

const count = (n: number | null): string => (n === null ? "" : String(n));

/** One CSV cell: quoted when needed; a cell a spreadsheet would run as a formula starts with '. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The academies shown (filters applied, every page), one row each. */
export function academiesCsv(
  rows: readonly AcademyRow[],
  subs: ReadonlyMap<string, SubscriptionLike>,
): string {
  const body = rows.map((a) =>
    [
      a.name,
      a.slug,
      lifecycleOf(a),
      billingOf(a, subs.get(a.id) ?? null),
      a.plan ?? "",
      count(a.usage.athletes),
      count(a.limits.athletes),
      count(a.usage.staffLogins),
      count(a.limits.staffLogins),
      a.country ?? "",
      a.dataRegion,
      a.createdAt,
      a.monthly ? String(a.monthly.amountMinor) : "",
      a.monthly?.currency ?? "",
      a.lastActiveAt ?? "",
      a.foundingOffer ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [ACADEMIES_CSV_HEAD.join(","), ...body].join("\n") + "\n";
}
