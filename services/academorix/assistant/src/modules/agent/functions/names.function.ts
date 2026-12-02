import { PLANNER_TOOL_NAMES } from "./planner-names.function";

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
  // The hand-written role tool set (ACA-2722, plan ai-surface §5), each only with
  // `ai.tools.roleSet` and its persona's flag on (agent/tools/index.ts).
  "today_overview",
  "attendance_report",
  "trials_pipeline",
  "athlete_lookup",
  "credentials_expiring",
  "help_search",
  "todays_sessions",
  "trials_today",
  "checkin_list",
  "book_trial",
  "register_lead",
  "payment_status",
  "revenue_summary",
  "mark_attendance",
  // Planner advice (ACA-1310), read-only, offered only on a planner page: declared by the planner's
  // tool module (agent/functions/planner-names.function.ts) and only registered here.
  ...PLANNER_TOOL_NAMES,
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/**
 * The phase 4 personas (plan ai-full-scope §2), each behind its own flag, plus the front desk
 * (ACA-2722, `ai.personas.frontdesk`, off everywhere).
 */
export const PERSONA_KEYS: readonly [
  "coach",
  "family",
  "athlete",
  "owner",
  "finance",
  "frontdesk",
] = ["coach", "family", "athlete", "owner", "finance", "frontdesk"];
export type PersonaKey = (typeof PERSONA_KEYS)[number];

/** Each persona's flag (packages/academorix/api/src/core/flags.ts). */
export const PERSONA_FLAG: Record<PersonaKey, string> = {
  coach: "ai.personas.coach",
  family: "ai.personas.family",
  athlete: "ai.personas.athlete",
  owner: "ai.personas.owner",
  finance: "ai.personas.finance",
  frontdesk: "ai.personas.frontdesk",
};

/** The tools each persona flag adds (agent/tools/{coach,family,athlete,owner,finance}.ts). */
export const PERSONA_TOOL_NAMES: Record<PersonaKey, readonly AgentToolName[]> = {
  coach: ["team_goals", "draft_session_plan", "missed_sessions", "send_guardian_note"],
  family: ["my_tasks", "child_progress"],
  athlete: ["my_goals", "goal_checkin", "next_session_prep"],
  owner: ["academy_trends", "draft_report_writeup"],
  finance: ["overdue_invoices", "unusual_invoices", "send_payment_reminder"],
  // Every front desk tool is in the role tool set (ROLE_SET_TOOL_NAMES).
  frontdesk: [],
};

/** Every persona flag off (the default everywhere). */
export const NO_PERSONAS: Readonly<Record<PersonaKey, boolean>> = {
  coach: false,
  family: false,
  athlete: false,
  owner: false,
  finance: false,
  frontdesk: false,
};

/** The persona keys that are on. */
export const personasOn = (flags: Readonly<Record<PersonaKey, boolean>>): PersonaKey[] =>
  PERSONA_KEYS.filter((k) => flags[k]);

/**
 * The hand-written role tool set's flag (ACA-2722): off in every environment and in no all-on
 * list; staging may turn it on for the demo academy only. Off: exactly the tools above.
 */
export const ROLE_SET_FLAG = "ai.tools.roleSet";

/**
 * The tools the role tool set adds to each persona (owner-desk, frontdesk, finance-desk and
 * attendance-mark .ts), each only with `ai.tools.roleSet` AND that persona's own flag on, and
 * then only for a caller whose grants give the persona. They compose the owning services' own
 * endpoints as the caller; they never restate a rule the service decides.
 */
export const ROLE_SET_TOOL_NAMES: Record<PersonaKey, readonly AgentToolName[]> = {
  coach: ["mark_attendance"],
  family: [],
  athlete: [],
  owner: [
    "today_overview",
    "attendance_report",
    "trials_pipeline",
    "athlete_lookup",
    "credentials_expiring",
    "help_search",
  ],
  finance: ["payment_status", "revenue_summary"],
  frontdesk: ["todays_sessions", "trials_today", "checkin_list", "book_trial", "register_lead"],
};

/** The roles of the plan's tool table (plan ai-surface §5). */
export type ToolRole = "owner" | "frontdesk" | "finance" | "coach" | "guardian";
export const TOOL_ROLES: readonly ToolRole[] = [
  "owner",
  "frontdesk",
  "finance",
  "coach",
  "guardian",
];

/**
 * The guardian's billing tools on the MCP server (MCP_TOOLS in
 * services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts, "the existing five");
 * agent/tools/role-set.test.ts reads them out of that file. In the chat they are the agent tools
 * on the right (ROLE_TOOL_IN_CHAT).
 */
export const GUARDIAN_MCP_TOOLS: readonly string[] = [
  "child_balances",
  "explain_charges",
  "booking_quote",
  "book_session",
  "cancel_booking",
];

/** The chat agent's tool for an MCP-only name of the table (the rest are agent tools). */
export const ROLE_TOOL_IN_CHAT: Readonly<Record<string, AgentToolName>> = {
  child_balances: "billing_overview",
  explain_charges: "billing_overview",
};

/**
 * The plan's tool table, role by role (plan ai-surface §5; ACA-2722): what each role works with.
 * Each name is an agent tool (AGENT_TOOL_NAMES) or a guardian MCP tool (GUARDIAN_MCP_TOOLS).
 */
export const ROLE_TOOL_SET: Readonly<Record<ToolRole, readonly string[]>> = {
  owner: [
    "today_overview",
    "academy_trends",
    "attendance_report",
    "trials_pipeline",
    "athlete_lookup",
    "venue_occupancy",
    "credentials_expiring",
    "help_search",
    "draft_report_writeup",
  ],
  frontdesk: [
    "todays_sessions",
    "trials_today",
    "checkin_list",
    "venue_bookings",
    "book_trial",
    "register_lead",
  ],
  finance: [
    "overdue_invoices",
    "unusual_invoices",
    "payment_status",
    "revenue_summary",
    "send_payment_reminder",
  ],
  coach: [
    "my_schedule",
    "session_details",
    "my_teams",
    "team_goals",
    "missed_sessions",
    "mark_attendance",
    "draft_session_plan",
    "send_guardian_note",
  ],
  guardian: [...GUARDIAN_MCP_TOOLS, "family_week", "child_progress"],
};

/** The agent tool that serves a name of the table in the chat. */
export const chatToolOf = (name: string): string => ROLE_TOOL_IN_CHAT[name] ?? name;
