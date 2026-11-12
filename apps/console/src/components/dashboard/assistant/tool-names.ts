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
};

export const toolKey = (name: string): AcademorixMessageKey =>
  (Object.hasOwn(TOOL_KEY, name) && TOOL_KEY[name]) || "assistant.tool.other";
