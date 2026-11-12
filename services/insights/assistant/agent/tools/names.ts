/** Every tool the chat agent can be offered (a closed set; agent/tools.test.ts checks it). */
export const AGENT_TOOL_NAMES = [
  "my_schedule",
  "session_details",
  "athlete_summary",
  "my_teams",
  "children",
  "family_week",
  "billing_overview",
  "booking_quote",
  "book_session",
  "cancel_booking",
  // Item 13, only with `ai.studio.agent` on (agent/tools/studio.ts).
  "my_boards",
  // Video analysis (phase 5a), only with `ai.video.summaries` on (agent/tools/video.ts).
  "video_match_stats",
  // "Ask about this match" (AI scope wave 2), only with `ai.video.ask` on for a US-region
  // academy (agent/tools/video-ask.ts).
  "video_match_events",
] as const;
