import { UI_ACTION_NAMES } from "@academorix/domain";

import { AGENT_TOOL_NAMES } from "../../agent/functions/names.function";

/*
 * How many tools one model request may carry, and which ones (ACA-2131). Pure.
 *
 * Where the limit comes from. Every step goes through the engine (`ai.step`,
 * services/platform/ai/src/modules/ai/functions/step-call.function.ts), whose guard refuses a call with more than
 * `ENGINE_TOOL_GUARD` (12) tools ("at most 12 tools"). The guard runs on the parsed call before the
 * engine picks a provider, so it is the same for Anthropic and for Bedrock (GLM-5 on Converse).
 * Neither provider's own documented limit is below it, but a request near it is slow and the model
 * picks worse the more tools it reads, so each engine gets its own lower cap below.
 *
 * What counts. The loop (agent/turn.ts `toolDefinitions`) adds `ask_user` and `show_blocks` to
 * every request, so they count against the cap: the product tools get `cap - PROTOCOL_TOOLS`.
 *
 * Which tools. Selection only ever REMOVES from the list the caller already may use (grants,
 * flags, AI permissions are applied before; nothing is added here). Order of keeping:
 *   1. the page's own tools: the domain tools of the record or section on screen
 *      (`PAGE_TOOLS_BY_KIND`, `PAGE_TOOLS_BY_SECTION`), then the UI actions the screen registered,
 *      at most `PAGE_TOOL_BUDGET` of them together, so a screen that registers every action
 *      cannot crowd out the core set. Every write tool belongs to at least one page of its role
 *      (ACA-2159): a write is never in the core set, so a write no page names is never offered;
 *   2. the core set (`CORE_TOOLS`): the always-on tools, navigate and guides plus the first read
 *      each audience has;
 *   3. whatever room is left, in the catalogue order.
 * The same page and the same offered list always give the same result. Dropped tools are logged
 * once per request by name only (`droppedLogFields`): never a question, id or person.
 */

/** The engine's own refusal (services/platform/ai/src/modules/ai/functions/step-call.function.ts `MAX_TOOLS`); both providers. */
export const ENGINE_TOOL_GUARD = 12;

/** One cap per engine, each below the guard (headroom for a protocol tool added later). */
export const TOOL_CAP_BY_ENGINE = {
  anthropic: 10,
  bedrock: 10,
} as const satisfies Record<string, number>;
export type ToolEngine = keyof typeof TOOL_CAP_BY_ENGINE;

/** The cap every request must meet: the smallest of the engines (the product does not pick one). */
export const REQUEST_TOOL_CAP = Math.min(...Object.values(TOOL_CAP_BY_ENGINE));

/** `ask_user` and `show_blocks` ride on every request (agent/turn.ts `toolDefinitions`). */
export const PROTOCOL_TOOLS = 2;

/** What the product's own tools (reads, writes, UI actions, guide) may take of a request. */
export const PRODUCT_TOOL_BUDGET = REQUEST_TOOL_CAP - PROTOCOL_TOOLS;

/** At most this many of the budget go to the page's own tools; the rest is for the core set. */
export const PAGE_TOOL_BUDGET = 5;

/** The always-on tools, in the order they are kept (the ones the caller may not use are absent). */
export const CORE_TOOLS: readonly string[] = [
  "navigate",
  "compose_guide",
  "my_schedule",
  "my_teams",
  "children",
  "family_week",
  "my_goals",
  "next_session_prep",
  "academy_trends",
  "overdue_invoices",
  // The role tool set's first reads (ACA-2722): the owner's day and the front desk's day.
  "today_overview",
  "todays_sessions",
];

/** The domain tools that belong to the record on screen (`context.kind`). */
export const PAGE_TOOLS_BY_KIND: Readonly<Record<string, readonly string[]>> = {
  athlete: ["athlete_summary", "child_progress", "send_guardian_note"],
  event: ["session_details", "mark_attendance", "missed_sessions"],
  register: ["session_details", "mark_attendance", "missed_sessions"],
  team: ["team_goals", "missed_sessions"],
  invoice: ["billing_overview", "payment_status", "overdue_invoices", "send_payment_reminder"],
  lead: ["trials_pipeline", "trials_today", "book_trial"],
  board: ["my_boards"],
  fixture: ["video_match_stats", "video_match_events"],
  // Planner advice (ACA-1310): only ever offered on a planner page (agent/functions/planner-rule.function.ts).
  plan: ["planner_advise_options"],
  venue_plan: ["planner_advise_options"],
};

/** The domain tools of the section on screen: the first path segment of `context.route`. */
export const PAGE_TOOLS_BY_SECTION: Readonly<Record<string, readonly string[]>> = {
  schedule: ["my_schedule", "session_details", "book_session", "cancel_booking"],
  calendar: ["my_schedule", "session_details", "book_session", "cancel_booking"],
  sessions: ["my_schedule", "session_details", "book_session", "cancel_booking"],
  attendance: [
    "mark_attendance",
    "attendance_report",
    "missed_sessions",
    "session_details",
    "send_guardian_note",
  ],
  people: [
    "athlete_summary",
    "athlete_lookup",
    "children",
    "send_guardian_note",
    "credentials_expiring",
  ],
  athletes: ["athlete_summary", "child_progress", "send_guardian_note"],
  teams: ["my_teams", "team_goals"],
  finance: [
    "overdue_invoices",
    "payment_status",
    "send_payment_reminder",
    "unusual_invoices",
    "revenue_summary",
    "billing_overview",
  ],
  billing: ["billing_overview", "booking_quote", "book_session", "cancel_booking"],
  studio: ["my_boards", "draft_session_plan"],
  development: ["team_goals", "my_goals", "goal_checkin"],
  goals: ["my_goals", "goal_checkin"],
  competition: ["video_match_stats", "video_match_events"],
  fixtures: ["video_match_stats", "video_match_events"],
  reports: ["academy_trends", "attendance_report", "today_overview", "draft_report_writeup"],
  // The role tool set (ACA-2722): the enrolment pipeline, the front desk and the help.
  enrollment: ["trials_pipeline", "register_lead", "book_trial", "trials_today"],
  "front-desk": ["todays_sessions", "checkin_list", "trials_today", "book_trial", "register_lead"],
  help: ["help_search"],
  facilities: ["venue_bookings", "venue_occupancy"],
  family: ["family_week", "my_tasks", "book_session", "cancel_booking"],
  communication: ["send_guardian_note"],
  planner: ["planner_advise_options"],
};

/** The UI actions a screen keeps first when it registered more than it has room for. */
const UI_ORDER: readonly string[] = [
  "navigate",
  "open_record",
  "open_drawer",
  "set_filter",
  "set_search",
  "spotlight",
  "open_create",
  "close_drawer",
  "set_colour_mode",
  "set_density",
  "set_sidebar",
  "set_language",
  "switch_academy",
  "switch_scope",
  "start_device_sign_in",
];

/** What a request knows about the page: the record kind and the route, both optional. */
export interface ToolPage {
  kind?: string | null;
  route?: string | null;
}

/** The first path segment of a route, lower-case ("/finance/invoices?x" gives "finance"). */
export function sectionOf(route: string | null | undefined): string | null {
  const first = (route ?? "").split(/[?#]/)[0]!.split("/").find(Boolean);
  return first ? first.toLowerCase() : null;
}

/** The page's own domain tools by name (record first, then section), no repeats. */
export function pageToolNames(page: ToolPage): string[] {
  const kind = page.kind?.trim().toLowerCase() ?? "";
  const section = sectionOf(page.route);
  const byKind = Object.hasOwn(PAGE_TOOLS_BY_KIND, kind) ? PAGE_TOOLS_BY_KIND[kind]! : [];
  const bySection =
    section && Object.hasOwn(PAGE_TOOLS_BY_SECTION, section) ? PAGE_TOOLS_BY_SECTION[section]! : [];
  return [...new Set([...byKind, ...bySection])];
}

/** Catalogue order: reads / writes as declared in names.ts, then the UI actions, then the rest. */
const CATALOGUE: readonly string[] = [...AGENT_TOOL_NAMES, ...UI_ORDER, ...UI_ACTION_NAMES];
const catalogueRank = (name: string): number => {
  const i = CATALOGUE.indexOf(name);
  return i < 0 ? CATALOGUE.length : i;
};

export interface ToolSelection<T> {
  kept: T[];
  /** Names only, in the order they were dropped. */
  dropped: string[];
}

/**
 * Keep at most `limit` of `offered`: page tools first, then the core set, then the rest. Never
 * adds a tool; the order of `kept` is the keeping order, so the same input gives the same output.
 */
export function selectForRequest<T extends { name: string; kind?: string }>(
  offered: readonly T[],
  page: ToolPage = {},
  limit: number = PRODUCT_TOOL_BUDGET,
): ToolSelection<T> {
  const room = Math.max(0, Math.floor(limit));
  const by = new Map<string, T>();
  for (const t of offered) if (!by.has(t.name)) by.set(t.name, t);
  const pick = (names: Iterable<string>): T[] =>
    [...names].flatMap((n) => (by.has(n) ? [by.get(n)!] : []));

  const pageDomain = pick(pageToolNames(page)).filter((t) => t.kind !== "ui");
  // The screen's UI actions: every offered UI tool is one the screen registered (agent/tools/ui.ts).
  const pageUi = [...by.values()]
    .filter((t) => t.kind === "ui")
    .sort((a, b) => catalogueRank(a.name) - catalogueRank(b.name));
  const pageTier = [...pageDomain, ...pageUi].slice(0, Math.min(PAGE_TOOL_BUDGET, room));
  const core = pick(CORE_TOOLS);
  const rest = [...by.values()].sort((a, b) => catalogueRank(a.name) - catalogueRank(b.name));

  const kept: T[] = [];
  const seen = new Set<string>();
  for (const t of [...pageTier, ...core, ...rest]) {
    if (kept.length >= room) break;
    if (seen.has(t.name)) continue;
    seen.add(t.name);
    kept.push(t);
  }
  const dropped = offered.filter((t) => !seen.has(t.name)).map((t) => t.name);
  return { kept, dropped: [...new Set(dropped)] };
}

/** The log fields for a drop: tool names and counts only (no question, id, route or person). */
export function droppedLogFields(sel: ToolSelection<{ name: string }>): {
  dropped: string[];
  kept: number;
  cap: number;
} {
  return { dropped: sel.dropped, kept: sel.kept.length, cap: REQUEST_TOOL_CAP };
}

export const DROPPED_MESSAGE = "assistant tools dropped for the request";

/** Log a drop once, names only (`log` is the caller's logger: `info` from encore.dev/log). */
export function reportDropped(
  sel: ToolSelection<{ name: string }>,
  log: (message: string, fields: Record<string, unknown>) => void,
): void {
  if (sel.dropped.length) log(DROPPED_MESSAGE, droppedLogFields(sel));
}
