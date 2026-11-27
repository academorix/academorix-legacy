import type { DashboardWidgetInstance } from "@academorix/domain";

import { sortNeedsYou, waitingItems } from "../../platform/activity/activity-model";

/*
 * Role homes (R1-20, R1-31, R1-44): which starting layout (a "home kind") a console role lands
 * on, which permission opens each one, and the small rules of the band above the widgets.
 * Pure TypeScript, tested by `role-home-model.test.ts` under node:test. The server still says
 * the role and answers every read behind a widget; the permission here only lets the page say
 * "your role cannot see this" instead of showing a failed tile.
 */

/** The starting layouts. Marketing and enrolment have no console role of their own: any role
 * holding their permission (and an owner or admin through the picker) can open them. */
export const HOME_KINDS = [
  "overview",
  "coach",
  "desk",
  "finance",
  "medical",
  "marketing",
  "enrolment",
  "safeguarding",
] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

export interface HomeKindDef {
  kind: HomeKind;
  /** The Dashboard Studio id its layouts are stored under (`dashboard.layouts`); never renamed. */
  dashboardId: string;
  /** The permission that opens this home at all. */
  requires: string;
  /** Medical keeps its home as it is: no band, no Assistant prompt. */
  band: boolean;
}

export const HOME_KIND_DEFS: Readonly<Record<HomeKind, HomeKindDef>> = {
  overview: { kind: "overview", dashboardId: "overview", requires: "reports.view", band: true },
  coach: { kind: "coach", dashboardId: "coach", requires: "attendance.view", band: true },
  desk: { kind: "desk", dashboardId: "desk", requires: "reception.use", band: true },
  finance: { kind: "finance", dashboardId: "finance", requires: "reports.finance", band: true },
  medical: {
    kind: "medical",
    dashboardId: "medical",
    requires: "medical.status.read",
    band: false,
  },
  marketing: {
    kind: "marketing",
    dashboardId: "marketing",
    requires: "marketing.view",
    band: true,
  },
  enrolment: { kind: "enrolment", dashboardId: "enrolment", requires: "leads.manage", band: true },
  safeguarding: {
    kind: "safeguarding",
    dashboardId: "safeguarding",
    requires: "safeguarding.cases.read",
    band: true,
  },
};

/**
 * The home a role lands on. A team-scoped coach gets the coach home; the front desk, finance,
 * medical and the designated safeguarding lead their own; owners, admins and branch managers (and
 * anyone else with reports) the academy overview; anyone left the desk's "today".
 */
export function homeKindForRole(input: {
  role: string | null | undefined;
  teamScoped: boolean;
  canReports: boolean;
}): HomeKind {
  if (input.teamScoped) return "coach";
  switch (input.role) {
    case "front_desk":
      return "desk";
    case "finance":
      return "finance";
    case "medical":
      return "medical";
    case "dsl":
      return "safeguarding";
    default:
      return input.canReports ? "overview" : "desk";
  }
}

/** Is this a kind we know (a stored or typed value may be anything)? */
export const isHomeKind = (v: unknown): v is HomeKind =>
  typeof v === "string" && (HOME_KINDS as readonly string[]).includes(v);

/** The picker's order: the person's own home first, the rest in the standard order. */
export function pickerKinds(mine: HomeKind): HomeKind[] {
  return [mine, ...HOME_KINDS.filter((k) => k !== mine)];
}

/** "morning", "afternoon" or "evening" for a local hour (0–23). */
export function greetingPeriod(hour: number): "morning" | "afternoon" | "evening" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

/** A widget that may carry the permission its reads need. */
export interface GatedWidget {
  id: string;
  permission?: string;
}

/** The ids in `layout` the person may not see (their layout names them; the home says so). */
export function widgetsWithoutAccess(
  layout: readonly Pick<DashboardWidgetInstance, "id">[],
  widgets: readonly GatedWidget[],
  holds: (permission: string) => boolean,
): string[] {
  const byId = new Map(widgets.map((w) => [w.id, w]));
  return layout
    .map((l) => byId.get(l.id))
    .filter((w): w is GatedWidget => !!w && !!w.permission && !holds(w.permission))
    .map((w) => w.id);
}

/** The notification a morning brief arrives with (`schedule.ai_brief_ready`, `data.periodKey`). */
export const BRIEF_NOTIFICATION = { category: "schedule", kind: "ai_brief_ready" } as const;

/** Is this the "brief ready" notification of the brief filed under `period`? */
export function isBriefFor(
  n: { category?: string; kind?: string; data?: Record<string, unknown> },
  period: string | null,
): boolean {
  return (
    period !== null &&
    n.category === BRIEF_NOTIFICATION.category &&
    n.kind === BRIEF_NOTIFICATION.kind &&
    n.data?.periodKey === period
  );
}

/**
 * What "Needs you" shows on a home: what still waits (not archived, not answered), most urgent
 * first, up to `limit`; `more` is how many more wait behind them. The brief the Today card already
 * shows (`coveredBrief`, its period) is left out, so a brief is listed in one place; `covered`
 * says how many waiting rows that took out of the server's count.
 */
export function needsYouRows<
  T extends Parameters<typeof waitingItems>[0][number] &
    Parameters<typeof sortNeedsYou>[0][number] & {
      category?: string;
      kind?: string;
      data?: Record<string, unknown>;
    },
>(
  items: readonly T[],
  limit: number,
  coveredBrief: string | null = null,
): { rows: T[]; more: number; covered: number } {
  const all = waitingItems(items);
  const waiting = sortNeedsYou(all.filter((n) => !isBriefFor(n, coveredBrief)));
  return {
    rows: waiting.slice(0, limit),
    more: Math.max(0, waiting.length - limit),
    covered: all.length - waiting.length,
  };
}

/**
 * What the academy-set default for a role needs from the server (R1-44). Today the academy
 * default is the tenant value of the `dashboard.layouts` setting, keyed by dashboard id: that
 * holds one default per home kind, and owners and admins can set it from the customiser. It
 * cannot yet tell roles apart that share a kind (owner, admin and branch manager share the
 * overview; coach and head coach the coach home), nor let an owner read another role's default
 * without holding its permissions. The store that closes both:
 */
export interface RoleDefaultsStore {
  /** The default set for `role` (a console role key), or null: the built-in starting layout. */
  read(
    role: string,
  ): Promise<{ layout: readonly DashboardWidgetInstance[]; version: number } | null>;
  /** Owners and admins only (`settings.tenant.edit`); `expectedVersion` guards a stale write. */
  write(
    role: string,
    layout: readonly DashboardWidgetInstance[],
    expectedVersion: number | undefined,
  ): Promise<{ version: number }>;
  /** Back to the built-in layout for the role. */
  clear(role: string, expectedVersion: number | undefined): Promise<void>;
}
