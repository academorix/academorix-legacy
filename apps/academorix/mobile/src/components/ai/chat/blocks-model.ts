import type { AssistantBlock, AssistantBlockItem } from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * The answer blocks' pure rules for the mobile sheet (blocks-model.test.ts): where a block's
 * record opens, how blocks group, which tools an answer used, and a figure's change. Every
 * number here comes from a block the server resolved from a tool result, never from the model's
 * text (apps/academorix/help/src/internal/standards/ui.md "Assistant answers").
 */

/** The app's own screen for a record kind (a booking, a tool or an unknown kind has none). */
export type BlockRoute =
  | { pathname: "/players/[id]"; params: { id: string } }
  | { pathname: "/teams/[id]"; params: { id: string } }
  | { pathname: "/events/[id]"; params: { id: string } }
  | { pathname: "/invoices/[id]"; params: { id: string } }
  | { pathname: "/studio/board/[id]"; params: { id: string } };

const ROUTE: Readonly<Record<string, BlockRoute["pathname"]>> = {
  athlete: "/players/[id]",
  team: "/teams/[id]",
  session: "/events/[id]",
  event: "/events/[id]",
  invoice: "/invoices/[id]",
  board: "/studio/board/[id]",
};

/** Ids the server hands out (`evt_…`, uuids); anything else never becomes a route. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Where a block's record opens in the app, or null. */
export function blockRoute(item: Pick<AssistantBlockItem, "kind" | "id">): BlockRoute | null {
  const pathname = Object.hasOwn(ROUTE, item.kind) ? ROUTE[item.kind] : undefined;
  if (!pathname || !SAFE_ID.test(item.id)) return null;
  return { pathname, params: { id: item.id } } as BlockRoute;
}

/** The longest instruction Studio AI takes (the server already cut it to this). */
const STUDIO_INSTRUCTION_MAX = 500;

/**
 * Where a studio proposal opens (item 13): the board in Coach Studio. The instruction goes with
 * it in memory (studio-handoff.ts), never as a route param, so a crafted link can't pass as the
 * assistant's. Null for anything but a board, a bad id or an empty instruction.
 */
export function studioProposalRoute(
  record: Pick<AssistantBlockItem, "kind" | "id">,
  instruction: string,
): BlockRoute | null {
  const ai = instruction.trim().slice(0, STUDIO_INSTRUCTION_MAX);
  if (record.kind !== "board" || !SAFE_ID.test(record.id) || !ai) return null;
  return { pathname: "/studio/board/[id]", params: { id: record.id } };
}

/**
 * The server's mark that the answer used the demo engine's video output (a `sample` block): the
 * sheet shows the "Sample result" notice first (apps/academorix/help/src/internal/standards/ui.md "Sample results").
 */
export const hasSampleBlock = (blocks: readonly AssistantBlock[]): boolean =>
  blocks.some((b) => b.kind === "sample");

/**
 * The server's mark that the answer used video output processed in the EU or the US (a
 * `processed_in` block): the sheet shows `ProcessedInNotice` beside the sample notice
 * (apps/academorix/help/src/internal/standards/ui.md "Processing location"). Undefined when there is none.
 */
export const processedInOfBlocks = (
  blocks: readonly AssistantBlock[],
): AssistantBlock["processedIn"] => blocks.find((b) => b.kind === "processed_in")?.processedIn;

/** Server marks shown as notices, never as a block of their own. */
const NOTICE_KINDS: ReadonlySet<AssistantBlock["kind"]> = new Set(["sample", "processed_in"]);

/**
 * Consecutive figures share one group; everything else keeps its order; sources go apart; the
 * sample and processing marks are no group (`hasSampleBlock`, `processedInOfBlocks`).
 */
export function groupBlocks(blocks: readonly AssistantBlock[]): {
  groups: AssistantBlock[][];
  sources: string[];
  /** A web answer's pages (item 11): http(s) links only, each once. */
  pages: { url: string; label: string }[];
} {
  const groups: AssistantBlock[][] = [];
  for (const b of blocks) {
    if (b.kind === "source" || NOTICE_KINDS.has(b.kind)) continue;
    const last = groups.at(-1);
    if (b.kind === "kpi" && last?.[0]?.kind === "kpi") last.push(b);
    else groups.push([b]);
  }
  const items = blocks.filter((b) => b.kind === "source").flatMap((b) => b.items ?? []);
  const sources = [
    ...new Set(
      items
        .filter((it) => it.kind !== "web")
        .map((it) => it.id || it.label)
        .filter(Boolean),
    ),
  ];
  const pages: { url: string; label: string }[] = [];
  for (const it of items)
    if (it.kind === "web" && /^https?:\/\//i.test(it.id) && !pages.some((p) => p.url === it.id))
      pages.push({ url: it.id, label: it.label || it.id });
  return { groups, sources, pages };
}

/** A figure's change as a direction and a signed number (never colour alone: the sign prints). */
export function kpiChange(
  delta: number | undefined,
): { direction: "up" | "down" | "neutral"; delta: number } | null {
  if (delta === undefined || !Number.isFinite(delta)) return null;
  return { direction: delta > 0 ? "up" : delta < 0 ? "down" : "neutral", delta };
}

/** The agent's tools by their localised names (shared `assistant.tool.*` keys). */
const TOOL_KEY: Readonly<Record<string, AcademorixMessageKey>> = {
  ask_user: "assistant.tool.ask_user",
  athlete_summary: "assistant.tool.athlete_summary",
  billing_overview: "assistant.tool.billing_overview",
  book_session: "assistant.tool.book_session",
  booking_quote: "assistant.tool.booking_quote",
  cancel_booking: "assistant.tool.cancel_booking",
  children: "assistant.tool.children",
  family_week: "assistant.tool.family_week",
  my_boards: "assistant.tool.my_boards",
  my_schedule: "assistant.tool.my_schedule",
  my_teams: "assistant.tool.my_teams",
  session_details: "assistant.tool.session_details",
  show_blocks: "assistant.tool.show_blocks",
  // Phase 4 persona additions.
  academy_trends: "assistant.tool.academy_trends",
  child_progress: "assistant.tool.child_progress",
  draft_report_writeup: "assistant.tool.draft_report_writeup",
  draft_session_plan: "assistant.tool.draft_session_plan",
  goal_checkin: "assistant.tool.goal_checkin",
  missed_sessions: "assistant.tool.missed_sessions",
  my_goals: "assistant.tool.my_goals",
  my_tasks: "assistant.tool.my_tasks",
  next_session_prep: "assistant.tool.next_session_prep",
  overdue_invoices: "assistant.tool.overdue_invoices",
  send_guardian_note: "assistant.tool.send_guardian_note",
  send_payment_reminder: "assistant.tool.send_payment_reminder",
  team_goals: "assistant.tool.team_goals",
  unusual_invoices: "assistant.tool.unusual_invoices",
  // ADR 0037 client UI tools (one name for all) and AI guides (plan §15).
  compose_guide: "assistant.tool.compose_guide",
  close_drawer: "assistant.tool.ui_action",
  navigate: "assistant.tool.ui_action",
  open_create: "assistant.tool.ui_action",
  open_drawer: "assistant.tool.ui_action",
  open_record: "assistant.tool.ui_action",
  set_colour_mode: "assistant.tool.ui_action",
  set_density: "assistant.tool.ui_action",
  set_filter: "assistant.tool.ui_action",
  set_language: "assistant.tool.ui_action",
  set_search: "assistant.tool.ui_action",
  set_sidebar: "assistant.tool.ui_action",
  spotlight: "assistant.tool.ui_action",
  start_device_sign_in: "assistant.tool.ui_action",
  switch_academy: "assistant.tool.ui_action",
  switch_scope: "assistant.tool.ui_action",
};

/** A tool's display name key; an unknown name reads as a generic lookup. */
export const toolKey = (name: string): AcademorixMessageKey =>
  (Object.hasOwn(TOOL_KEY, name) && TOOL_KEY[name]) || "assistant.tool.other";
