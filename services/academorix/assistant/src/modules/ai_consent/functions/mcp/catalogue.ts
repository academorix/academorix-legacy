import type { AiPermissionId } from "@academorix/domain";

import {
  offered,
  type AgentProfile,
  type ToolAudience,
} from "../../../chat/functions/profile.function";

/*
 * Which tools an outside assistant sees, and may call (ACA-2725). Pure.
 *
 * The server's tools are the assistant's own: the hand-written billing tools (billing-tools.ts,
 * shared with the chat agent through agent/tools/billing.ts) and the chat agent's tools for every
 * role (agent-tools.ts adapts them, the same objects the chat runs). Nothing here grants access:
 * each tool calls the owning service as the person, and that service's own permission and rule
 * files decide. This only decides what is LISTED, and refuses a call to anything not listed.
 *
 * `tools/list` is filtered per caller by four layers, every one of which only narrows (plan §5,
 * "Effective access"):
 *
 *   scope       the OAuth grant holds the tool's connector scope (the person chose it on consent)
 *   iam         the person's own grants give them one of the tool's audiences (agent/profile.ts)
 *   permission  their AI permissions allow it (`ai.permissions`; null = flag off = no change)
 *   academy     the academy's tool switch allows it: a hand-written tool unless switched off, a
 *               generated one only once switched on (`ai.academy.tools`, tool-policy.ts)
 *
 * A tool on `MCP_NEVER_TOOLS` is never an outside tool whatever its scope (safety lines: message
 * sends and in-app-only tools), and a chat tool without a connector scope here is never one either.
 */

export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties: false;
}

export interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint: false;
}

/** One tool as the server knows it (its listing plus the four layers' facts). */
export interface McpToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchemaObject;
  annotations: McpToolAnnotations;
  kind: "read" | "write";
  /** The connector scope a grant must hold. */
  scope: string;
  /** The AI permission it needs (`AI_TOOL_PERMISSION`). */
  permission: AiPermissionId;
  /** Who it is for (the person's own grants, agent/profile.ts). */
  audiences: readonly ToolAudience[];
  /** True for a generated tool: listed only once the academy switches it on. */
  optIn: boolean;
}

/** The listing an MCP client gets (`Tool`): never the layers' facts. */
export interface McpToolListing {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchemaObject;
  annotations: McpToolAnnotations;
}

export const listing = (t: McpToolDef): McpToolListing => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: t.inputSchema,
  annotations: t.annotations,
});

/**
 * The connector scope of each chat agent tool an outside assistant may use (plan §5 area scopes;
 * the grants of ACA-2716 issue them). The OAuth server only issues scopes in its catalogue
 * (`@academorix/domain` AI_CONNECTOR_SCOPES), so a tool whose scope isn't there yet is listed to
 * nobody: the map fails closed.
 *
 * A tool's scope must be one whose AI permissions (`AI_CONNECTOR_SCOPE_DEFS[].aiPermissions`)
 * include the tool's own (`AI_TOOL_PERMISSION`); otherwise a grant reaches a tool the consent
 * screen never described. ACA-3133: `family_week` needs `schedule.read`, so it sits under the
 * `schedule.read` scope, never `family.read` (which covers `billing.read` and `athletes.read`).
 * `my_goals` (an athlete's own goals, `athletes.drafts`) had no scope of its own that covers its
 * permission (it sat under `people.read`), so it is not an outside tool for this release (CTO
 * ruling 2 Dec, ACA-3133): it stays an in-app chat tool and is on `MCP_NEVER_TOOLS`.
 */
export const MCP_AGENT_TOOL_SCOPE: Readonly<Record<string, string>> = {
  my_schedule: "schedule.read",
  session_details: "schedule.read",
  my_teams: "schedule.read",
  next_session_prep: "schedule.read",
  my_tasks: "schedule.read",
  venue_bookings: "schedule.read",
  venue_occupancy: "schedule.read",
  family_week: "schedule.read",
  children: "family.read",
  billing_overview: "family.read",
  child_progress: "family.read",
  athlete_summary: "people.read",
  team_goals: "people.read",
  missed_sessions: "people.read",
  academy_trends: "reports.read",
  overdue_invoices: "finance.read",
  unusual_invoices: "finance.read",
  send_payment_reminder: "finance.remind",
  draft_session_plan: "drafts.write",
  draft_report_writeup: "drafts.write",
};

/**
 * Never an outside assistant's tool, whatever a grant holds (safety lines, ADR 0054 decision 4):
 * a message to a family (message bodies and sends are never AI-reachable outside the app), and
 * tools that only make sense inside our app (guides, the match on screen, Studio boards, an
 * athlete's own goals and the check-in written for the athlete's app).
 */
export const MCP_NEVER_TOOLS: readonly string[] = [
  "send_guardian_note",
  "compose_guide",
  "video_match_events",
  "video_match_stats",
  "my_boards",
  "goal_checkin",
  "my_goals",
];

/** Whether a chat agent tool may be adapted at all: a connector scope and not on the never list. */
export function agentToolEligible(name: string): boolean {
  return Object.hasOwn(MCP_AGENT_TOOL_SCOPE, name) && !MCP_NEVER_TOOLS.includes(name);
}

/** The academy's tool switch (`ai.academy.tools`): generated tools on, hand-written tools off. */
export interface AcademyToolPolicy {
  on: readonly string[];
  off: readonly string[];
}

export const DEFAULT_ACADEMY_TOOL_POLICY: AcademyToolPolicy = { on: [], off: [] };

/**
 * Whether the academy allows a tool for outside assistants. No policy (the settings service could
 * not answer) allows nothing: an academy's "off" is never lost to an outage.
 */
export function academyAllows(
  t: Pick<McpToolDef, "name" | "optIn">,
  p: AcademyToolPolicy | null,
): boolean {
  if (!p) return false;
  return t.optIn ? p.on.includes(t.name) : !p.off.includes(t.name);
}

/** The facts the four layers read for one caller. */
export interface VisibilityFacts {
  /** The grant's scopes. */
  scopes: readonly string[];
  /** The person's profile from their own grants. */
  profile: AgentProfile;
  /** Their AI permissions; null while `ai.permissions` is off. */
  allowed: ReadonlySet<AiPermissionId> | null;
  /** The academy's tool switch; null when it could not be read (nothing is listed). */
  policy: AcademyToolPolicy | null;
}

/** Why a tool isn't this caller's, or null when it is (the first layer that refuses). */
export type ToolRefusal = "scope_missing" | "not_offered" | "not_permitted" | "academy_off";

export function toolRefusal(t: McpToolDef, f: VisibilityFacts): ToolRefusal | null {
  if (!f.scopes.includes(t.scope)) return "scope_missing";
  if (!offered(f.profile, t.audiences)) return "not_offered";
  if (f.allowed && !f.allowed.has(t.permission)) return "not_permitted";
  if (!academyAllows(t, f.policy)) return "academy_off";
  return null;
}

/** The tools this caller may see and call, in catalogue order. */
export const visibleTools = (all: readonly McpToolDef[], f: VisibilityFacts): McpToolDef[] =>
  all.filter((t) => toolRefusal(t, f) === null);

/** One name per tool: the first definition wins (hand-written tools come first). */
export function uniqueTools(all: readonly McpToolDef[]): McpToolDef[] {
  const seen = new Set<string>();
  return all.filter((t) => {
    if (seen.has(t.name)) return false;
    seen.add(t.name);
    return true;
  });
}

// --- the academy setting's value --------------------------------------------------------------

export const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;
const MAX_POLICY_TOOLS = 300;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Validates `ai.academy.tools`: `{ on: string[], off: string[] }`, known shape, no overlap. */
export function validateAcademyToolPolicy(v: unknown): string | null {
  if (!isRecord(v)) return "ai.academy.tools is { on: [], off: [] }";
  const keys = Object.keys(v);
  if (keys.some((k) => k !== "on" && k !== "off")) return "ai.academy.tools takes on and off only";
  for (const k of ["on", "off"] as const) {
    const list = v[k];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return `ai.academy.tools.${k} is a list`;
    if (list.length > MAX_POLICY_TOOLS)
      return `ai.academy.tools.${k} lists at most ${MAX_POLICY_TOOLS}`;
    if (!list.every((x) => typeof x === "string" && TOOL_NAME.test(x)))
      return `ai.academy.tools.${k} lists tool names`;
    if (new Set(list).size !== list.length) return `ai.academy.tools.${k} lists a tool twice`;
  }
  const on = Array.isArray(v.on) ? v.on : [];
  const off = Array.isArray(v.off) ? v.off : [];
  if (on.some((x) => off.includes(x))) return "a tool is both on and off";
  return null;
}

/** Reads the stored value; anything malformed is the default (nothing generated on, nothing off). */
export function parseAcademyToolPolicy(v: unknown): AcademyToolPolicy {
  if (validateAcademyToolPolicy(v) !== null || !isRecord(v)) return DEFAULT_ACADEMY_TOOL_POLICY;
  const strings = (x: unknown): string[] =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  return { on: strings(v.on), off: strings(v.off) };
}
