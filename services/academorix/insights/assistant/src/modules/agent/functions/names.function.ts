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
  // Phase 4 persona additions, each only with its `ai.personas.*` flag on.
  "team_goals",
  "draft_session_plan",
  "missed_sessions",
  "send_guardian_note",
  "my_tasks",
  "child_progress",
  "my_goals",
  "goal_checkin",
  "next_session_prep",
  "academy_trends",
  "draft_report_writeup",
  "overdue_invoices",
  "unusual_invoices",
  "send_payment_reminder",
  // AI guides (plan ai-full-scope §15), only with `ai.guides` on (agent/tools/guide.ts). The UI
  // tools (ADR 0037) are the domain catalogue's names, offered by agent/tools/ui.ts.
  "compose_guide",
  // Video analysis (phase 5a), only with `ai.video.summaries` on (agent/tools/video.ts).
  "video_match_stats",
  // "Ask about this match" (AI scope wave 2), only with `ai.video.ask` on for a US-region
  // academy (agent/tools/video-ask.ts).
  "video_match_events",
  // Facilities, read-only, staff with facilities.view (agent/tools/venue.ts, ACA-1512).
  "venue_bookings",
  "venue_occupancy",
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/** The phase 4 personas (plan ai-full-scope §2), each behind its own flag, off everywhere. */
export const PERSONA_KEYS = ["coach", "family", "athlete", "owner", "finance"] as const;
export type PersonaKey = (typeof PERSONA_KEYS)[number];

/** Each persona's flag (packages/academorix/api/src/core/flags.ts). */
export const PERSONA_FLAG: Record<PersonaKey, string> = {
  coach: "ai.personas.coach",
  family: "ai.personas.family",
  athlete: "ai.personas.athlete",
  owner: "ai.personas.owner",
  finance: "ai.personas.finance",
};

/** The tools each persona flag adds (agent/tools/{coach,family,athlete,owner,finance}.ts). */
export const PERSONA_TOOL_NAMES: Record<PersonaKey, readonly AgentToolName[]> = {
  coach: ["team_goals", "draft_session_plan", "missed_sessions", "send_guardian_note"],
  family: ["my_tasks", "child_progress"],
  athlete: ["my_goals", "goal_checkin", "next_session_prep"],
  owner: ["academy_trends", "draft_report_writeup"],
  finance: ["overdue_invoices", "unusual_invoices", "send_payment_reminder"],
};

/** Every persona flag off (the default everywhere). */
export const NO_PERSONAS: Readonly<Record<PersonaKey, boolean>> = {
  coach: false,
  family: false,
  athlete: false,
  owner: false,
  finance: false,
};

/** The persona keys that are on. */
export const personasOn = (flags: Readonly<Record<PersonaKey, boolean>>): PersonaKey[] =>
  PERSONA_KEYS.filter((k) => flags[k]);
