import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * The agent's tools by their localised names (shared `assistant.tool.*` keys, also used by the
 * mobile app). The server sends tool names only — never arguments or results — in step frames
 * and source blocks; an unknown name reads as a generic lookup.
 */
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

export const toolKey = (name: string): AcademorixMessageKey =>
  (Object.hasOwn(TOOL_KEY, name) && TOOL_KEY[name]) || "assistant.tool.other";
