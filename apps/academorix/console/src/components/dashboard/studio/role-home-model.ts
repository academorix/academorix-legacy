import type { DashboardWidgetInstance } from "@academorix/domain";

import { sortNeedsYou, waitingItems } from "#components/platform/activity/activity-model";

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

// --- the boot: the top section paints in its final shape --------------------------------------

/*
 * No layout shift on the home (CTO 27 Nov). The reads that change the shape of what sits above
 * the widgets are waited for, at most the boot wait (`TODAY_BOOT_WAIT_MS`), before it paints:
 *   - set-up mode (`useSetup`): the set-up card above the page header, and the taller greeting
 *     band with its chips. The header waits for it, so the card never pushes a painted header down.
 *   - the Today card's presence (`useTodayBootSettled`): the body (band, Today, Needs you, widgets)
 *     waits for it too.
 * Set-up mode is the console's one decision for this page visit (`setup/setup-visit.tsx`), the
 * same one the set-up strip above the top bar shows: at once on a repeat visit (the answer kept on
 * this device), and kept for the visit past the boot wait: the card, the band's height and the
 * strip never change after it (going live shows on the next page; the set-up guide at the rail's
 * foot follows the read live). Needs you
 * does not gate the page (ui.md: one widget never blocks a page); its body reserves a fixed height
 * instead. The first-run cards below it, and the person's layout, are waited for by the dashboard
 * within the same wait (`first-run-model.ts`).
 */

/** What the role home may paint yet. Each part opens once and stays open. */
export interface HomeBoot {
  /** The page header, and the set-up card above it: once the set-up read has answered. */
  header: boolean;
  /** The body under the header: once the Today reads have answered too. */
  body: boolean;
  /** Whether this home shows set-up mode (the card and the band's chips), decided when the header opens. */
  setupActive: boolean;
}

export const HOME_BOOT_CLOSED: HomeBoot = { header: false, body: false, setupActive: false };

/** What the reads (or the wait running out) allow right now. `enabled` false holds nothing. */
export function homeBootOpen(input: {
  enabled: boolean;
  setupSettled: boolean;
  todaySettled: boolean;
  waited: boolean;
}): { header: boolean; body: boolean } {
  if (!input.enabled || input.waited) return { header: true, body: true };
  return { header: input.setupSettled, body: input.setupSettled && input.todaySettled };
}

/**
 * The boot after this render: what was open stays open, the body never opens before the header,
 * and set-up mode is the answer at the moment the header opened (false when the wait ran out
 * first), never changed after. Returns `prev` itself when nothing changed.
 */
export function latchHomeBoot(
  prev: HomeBoot,
  open: { header: boolean; body: boolean },
  setupActive: boolean,
): HomeBoot {
  const header = prev.header || open.header;
  const body = header && (prev.body || open.body);
  const active = prev.header ? prev.setupActive : header && setupActive;
  return header === prev.header && body === prev.body && active === prev.setupActive
    ? prev
    : { header, body, setupActive: active };
}

/** The greeting band's row: taller with the set-up chips. Fed the boot's decided set-up mode. */
export function homeBandRowClass(chips: boolean): string {
  return chips ? "min-h-30 py-6 sm:ps-6" : "min-h-16 py-3";
}

/**
 * The height of Needs you's body in every state (loading, rows, nothing waiting, failed), with the
 * "more" line inside it: the widgets below never move when its reads answer or its rows change.
 * Three rows and the "more" line fit in English; whatever is longer scrolls inside.
 */
export const NEEDS_YOU_BODY_HEIGHT = "h-56";

/** What Needs you's body shows. */
export type NeedsYouView = "skeleton" | "rows" | "empty" | "error";

export function needsYouView(input: {
  failed: boolean;
  pending: boolean;
  rows: number;
}): NeedsYouView {
  if (input.failed) return "error";
  if (input.pending) return "skeleton";
  return input.rows > 0 ? "rows" : "empty";
}

/**
 * The Assistant prompt's body height, the same for both of its forms (the ask field with this
 * role's suggestions, or "AI is not available for this role") and while the answer is out: the
 * server's answer never changes the card's height. What does not fit (suggestions wrapping on a
 * phone) scrolls inside.
 */
export const ASSISTANT_PROMPT_BODY_HEIGHT = "h-26";

/** Which form the Assistant prompt shows: decided once, from the server's availability answer. */
export type PromptForm = "ask" | "notForRole";

/**
 * The prompt's form after this render: the first answered form, never changed after (null while
 * the availability read is out; a failed read asks, and the Assistant says what it can do).
 */
export function decidePrompt(
  prev: PromptForm | null,
  availability: { settled: boolean; notForRole: boolean },
): PromptForm | null {
  if (prev) return prev;
  if (!availability.settled) return null;
  return availability.notForRole ? "notForRole" : "ask";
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
