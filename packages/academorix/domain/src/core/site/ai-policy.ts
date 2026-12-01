/*
 * The academy's AI policy (ACA-2744, services/academorix/assistant/src/modules/ai_consent/functions/policy, flag `ai.policies`, off in
 * production): what the owner and admins allow the Assistant to do outside the app, and an
 * organization's ceiling over its academies. Pure: the server reads both on every call and decides
 * with the functions below; a client only shows what the server answered.
 *
 *   channels        which channels may carry the Assistant: MCP (outside assistants), WhatsApp,
 *                   Telegram, email and Apple Messages. On top of each channel's own flag and the
 *                   member's own consent: the policy only ever takes away.
 *   connectRoles    which roles may connect an outside assistant or link a chat app.
 *   tools           which generated tools are on, by role (opt-in: none until an admin picks them;
 *                   only names the catalogue's safety lines let through can be stored, and the
 *                   server checks each against that list again).
 *   approvalMode    where a person approves a change the Assistant prepared, in ACA-2723's own words:
 *                   `elicitation_or_app` (the app, a notification, a chat-app button, an outside
 *                   assistant's form), `app_only` (the app or a notification opened in it) or `off`
 *                   (outside assistants and chat apps change nothing). ACA-2723 reads the stricter of
 *                   its `ai.approvals.mode` setting and this. The model never approves, in any mode.
 *   brief           whether the morning brief may run here, and for which roles.
 *   transcriptDays  how long chat transcripts are kept, inside 7 to 90 days.
 *
 * The organization's ceiling has the same parts as upper bounds: an academy may choose less, never
 * more. `applyAiPolicyCeiling` is the effective policy; `aiPolicyAboveCeiling` lists what a chosen
 * policy would exceed (a save that exceeds it is refused, never trimmed silently).
 */

// Explicit unions (not `(typeof X)[number]`): the Encore parser reads these on wire types.
export type AiPolicyChannel = "mcp" | "whatsapp" | "telegram" | "email" | "apple";
export const AI_POLICY_CHANNELS: readonly AiPolicyChannel[] = [
  "mcp",
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

/** The roles a policy names (several grant roles map to one: branch manager → admin). */
export type AiPolicyRole =
  | "owner"
  | "admin"
  | "finance"
  | "front_desk"
  | "coach"
  | "guardian"
  | "athlete";
export const AI_POLICY_ROLES: readonly AiPolicyRole[] = [
  "owner",
  "admin",
  "finance",
  "front_desk",
  "coach",
  "guardian",
  "athlete",
];

/** The same words as ACA-2723's `OutsideApprovalMode` (insights/assistant approvals/outside-rule.ts). */
export type AiApprovalMode = "elicitation_or_app" | "app_only" | "off";
/** From the most open to the strictest. */
export const AI_APPROVAL_MODES: readonly AiApprovalMode[] = [
  "elicitation_or_app",
  "app_only",
  "off",
];

const APPROVAL_RANK: Readonly<Record<AiApprovalMode, number>> = {
  elicitation_or_app: 2,
  app_only: 1,
  off: 0,
};

/** The stricter of two approval modes (a policy and its ceiling, a setting and its policy). */
export const stricterApprovalMode = (x: AiApprovalMode, y: AiApprovalMode): AiApprovalMode =>
  APPROVAL_RANK[x] <= APPROVAL_RANK[y] ? x : y;

/** How far an organization lets its academies switch generated tools on. */
export type AiGeneratedToolsCeiling = "off" | "reads" | "reads_and_acts";
export const AI_GENERATED_TOOLS_CEILINGS: readonly AiGeneratedToolsCeiling[] = [
  "off",
  "reads",
  "reads_and_acts",
];

/** What a generated tool is (the catalogue's safety lines decide; anything else is no tool). */
export type AiGeneratedToolKind = "read" | "approved_act";

export interface AiPolicyChannels {
  mcp: boolean;
  whatsapp: boolean;
  telegram: boolean;
  email: boolean;
  apple: boolean;
}

export interface AiPolicyRoleTools {
  role: AiPolicyRole;
  /** Generated tool names, sorted, no repeats. */
  tools: string[];
}

export interface AiPolicyBrief {
  enabled: boolean;
  roles: AiPolicyRole[];
}

export interface AiPolicy {
  channels: AiPolicyChannels;
  connectRoles: AiPolicyRole[];
  tools: AiPolicyRoleTools[];
  approvalMode: AiApprovalMode;
  brief: AiPolicyBrief;
  transcriptDays: number;
}

export interface AiPolicyCeiling {
  channels: AiPolicyChannels;
  connectRoles: AiPolicyRole[];
  generatedTools: AiGeneratedToolsCeiling;
  /** The most open approval mode an academy may choose (`app_only`: approvals in the app at most). */
  approvalMode: AiApprovalMode;
  brief: boolean;
  transcriptDaysMax: number;
}

/** The allowed range for chat transcripts (channel transcripts are never kept past 90 days). */
export const AI_POLICY_TRANSCRIPT_MIN_DAYS = 7;
export const AI_POLICY_TRANSCRIPT_MAX_DAYS = 90;

/** At most this many generated tools per role (the catalogue holds far fewer eligible rows). */
export const AI_POLICY_MAX_TOOLS_PER_ROLE = 200;

const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;

/** Approval sources that count in `app_only` and `off`: a press in the person's own app. */
export const AI_APP_APPROVAL_SOURCES: readonly string[] = ["in_app_press", "out_of_band_push"];
/** Every source that ever counts (security/approval-source.ts ACCEPTED_APPROVAL_SOURCES). */
export const AI_ANY_APPROVAL_SOURCES: readonly string[] = [
  "in_app_press",
  "elicitation",
  "channel_button",
  "out_of_band_push",
];

/**
 * The policy an academy has before an admin saves one. It takes nothing away that today's switches
 * allow, except where a choice is opt-in by design: outside assistants (MCP) on and every role may
 * connect (each flag, role rule and consent still applies), every new chat channel off until an
 * admin turns it on, no generated tool (ADR 0054: each is off until picked), approvals as ACA-2723
 * allows, the brief for every role it covers, transcripts 90 days.
 */
export const DEFAULT_AI_POLICY: AiPolicy = {
  channels: { mcp: true, whatsapp: false, telegram: false, email: false, apple: false },
  connectRoles: [...AI_POLICY_ROLES],
  tools: [],
  approvalMode: "elicitation_or_app",
  brief: { enabled: true, roles: [...AI_POLICY_ROLES] },
  transcriptDays: AI_POLICY_TRANSCRIPT_MAX_DAYS,
};

/** No ceiling: what an academy outside an organization (or one with no ceiling saved) has. */
export const DEFAULT_AI_POLICY_CEILING: AiPolicyCeiling = {
  channels: { mcp: true, whatsapp: true, telegram: true, email: true, apple: true },
  connectRoles: [...AI_POLICY_ROLES],
  generatedTools: "reads_and_acts",
  approvalMode: "elicitation_or_app",
  brief: true,
  transcriptDaysMax: AI_POLICY_TRANSCRIPT_MAX_DAYS,
};

// --- reading values --------------------------------------------------------------------------------

export const isAiPolicyChannel = (v: unknown): v is AiPolicyChannel =>
  typeof v === "string" && AI_POLICY_CHANNELS.some((c) => c === v);
export const isAiPolicyRole = (v: unknown): v is AiPolicyRole =>
  typeof v === "string" && AI_POLICY_ROLES.some((r) => r === v);
export const isAiApprovalMode = (v: unknown): v is AiApprovalMode =>
  typeof v === "string" && AI_APPROVAL_MODES.some((m) => m === v);
export const isAiGeneratedToolsCeiling = (v: unknown): v is AiGeneratedToolsCeiling =>
  typeof v === "string" && AI_GENERATED_TOOLS_CEILINGS.some((m) => m === v);
export const isAiPolicyToolName = (v: unknown): v is string =>
  typeof v === "string" && TOOL_NAME.test(v);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const isDays = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= AI_POLICY_TRANSCRIPT_MIN_DAYS &&
  v <= AI_POLICY_TRANSCRIPT_MAX_DAYS;

/** Roles in the fixed order, no repeats. */
function sortRoles(roles: readonly AiPolicyRole[]): AiPolicyRole[] {
  return AI_POLICY_ROLES.filter((r) => roles.includes(r));
}

function channelsProblem(v: unknown, what: string): string | null {
  if (!isRecord(v)) return `${what} is an object`;
  for (const k of Object.keys(v))
    if (!isAiPolicyChannel(k)) return `unknown channel ${k.slice(0, 20)}`;
  for (const c of AI_POLICY_CHANNELS)
    if (typeof v[c] !== "boolean") return `${what}.${c} is true or false`;
  return null;
}

function readChannels(v: Record<string, unknown>): AiPolicyChannels {
  return {
    mcp: v.mcp === true,
    whatsapp: v.whatsapp === true,
    telegram: v.telegram === true,
    email: v.email === true,
    apple: v.apple === true,
  };
}

function rolesProblem(v: unknown, what: string): string | null {
  if (!Array.isArray(v)) return `${what} is a list`;
  if (v.length > AI_POLICY_ROLES.length * 2) return `${what} is too long`;
  for (const r of v) if (!isAiPolicyRole(r)) return `${what} holds an unknown role`;
  return null;
}

function readRoles(v: readonly unknown[]): AiPolicyRole[] {
  return sortRoles(v.filter(isAiPolicyRole));
}

function toolsProblem(v: unknown): string | null {
  if (!Array.isArray(v)) return "tools is a list";
  const seen = new Set<string>();
  for (const entry of v) {
    if (!isRecord(entry)) return "each tools entry is an object";
    if (!isAiPolicyRole(entry.role)) return "a tools entry names an unknown role";
    if (seen.has(entry.role)) return "a role appears twice in tools";
    seen.add(entry.role);
    if (!Array.isArray(entry.tools)) return "a tools entry's tools is a list";
    if (entry.tools.length > AI_POLICY_MAX_TOOLS_PER_ROLE) return "too many tools for one role";
    for (const name of entry.tools)
      if (!isAiPolicyToolName(name)) return "a tool name is not valid";
  }
  return null;
}

function readTools(v: readonly unknown[]): AiPolicyRoleTools[] {
  const out: AiPolicyRoleTools[] = [];
  for (const role of AI_POLICY_ROLES) {
    const entry = v.find((e) => isRecord(e) && e.role === role);
    if (!isRecord(entry) || !Array.isArray(entry.tools)) continue;
    const tools = [...new Set(entry.tools.filter(isAiPolicyToolName))].sort();
    if (tools.length) out.push({ role, tools });
  }
  return out;
}

/** Why a stored or proposed policy is not valid, or null. Every part is required. */
export function validateAiPolicy(v: unknown): string | null {
  if (!isRecord(v)) return "the AI policy is an object";
  const known = ["channels", "connectRoles", "tools", "approvalMode", "brief", "transcriptDays"];
  for (const k of Object.keys(v)) if (!known.includes(k)) return `unknown part ${k.slice(0, 20)}`;
  const channels = channelsProblem(v.channels, "channels");
  if (channels) return channels;
  const roles = rolesProblem(v.connectRoles, "connectRoles");
  if (roles) return roles;
  const tools = toolsProblem(v.tools);
  if (tools) return tools;
  if (!isAiApprovalMode(v.approvalMode))
    return "approvalMode is elicitation_or_app | app_only | off";
  if (!isRecord(v.brief)) return "brief is an object";
  if (typeof v.brief.enabled !== "boolean") return "brief.enabled is true or false";
  const briefRoles = rolesProblem(v.brief.roles, "brief.roles");
  if (briefRoles) return briefRoles;
  if (!isDays(v.transcriptDays))
    return `transcriptDays is a whole number from ${AI_POLICY_TRANSCRIPT_MIN_DAYS} to ${AI_POLICY_TRANSCRIPT_MAX_DAYS}`;
  return null;
}

/**
 * A stored policy or ceiling that is not valid (a broken row, or one saved before its shape
 * changed). It is never read as the default policy or as no ceiling: those are open where today's
 * switches are, so an academy that turned MCP or approvals off, or an organization's ceiling, would
 * silently open up again. The read throws instead, and the store lets that fail the caller's
 * operation (services/academorix/assistant/src/modules/ai_consent/functions/policy/store.ts); a shape change ships with a migration
 * that rewrites the saved rows.
 */
export class AiPolicyUnreadableError extends Error {
  constructor(
    readonly part: "policy" | "ceiling",
    readonly problem: string,
  ) {
    super(`the saved AI ${part} cannot be read: ${problem}`);
    this.name = "AiPolicyUnreadableError";
  }
}

/**
 * A stored policy in its normal form. Throws `AiPolicyUnreadableError` for anything that is not
 * valid (never the default: that would open up what the academy switched off).
 */
export function parseAiPolicy(v: unknown): AiPolicy {
  const problem = validateAiPolicy(v);
  if (problem !== null) throw new AiPolicyUnreadableError("policy", problem);
  if (!isRecord(v)) throw new AiPolicyUnreadableError("policy", "the AI policy is an object");
  const brief = isRecord(v.brief) ? v.brief : {};
  return {
    channels: readChannels(isRecord(v.channels) ? v.channels : {}),
    connectRoles: readRoles(Array.isArray(v.connectRoles) ? v.connectRoles : []),
    tools: readTools(Array.isArray(v.tools) ? v.tools : []),
    approvalMode: isAiApprovalMode(v.approvalMode) ? v.approvalMode : "app_only",
    brief: {
      enabled: brief.enabled === true,
      roles: readRoles(Array.isArray(brief.roles) ? brief.roles : []),
    },
    transcriptDays: isDays(v.transcriptDays) ? v.transcriptDays : AI_POLICY_TRANSCRIPT_MAX_DAYS,
  };
}

/** Why a stored or proposed ceiling is not valid, or null. Every part is required. */
export function validateAiPolicyCeiling(v: unknown): string | null {
  if (!isRecord(v)) return "the AI ceiling is an object";
  const known = [
    "channels",
    "connectRoles",
    "generatedTools",
    "approvalMode",
    "brief",
    "transcriptDaysMax",
  ];
  for (const k of Object.keys(v)) if (!known.includes(k)) return `unknown part ${k.slice(0, 20)}`;
  const channels = channelsProblem(v.channels, "channels");
  if (channels) return channels;
  const roles = rolesProblem(v.connectRoles, "connectRoles");
  if (roles) return roles;
  if (!isAiGeneratedToolsCeiling(v.generatedTools))
    return "generatedTools is off | reads | reads_and_acts";
  if (!isAiApprovalMode(v.approvalMode))
    return "approvalMode is elicitation_or_app | app_only | off";
  if (typeof v.brief !== "boolean") return "brief is true or false";
  if (!isDays(v.transcriptDaysMax))
    return `transcriptDaysMax is a whole number from ${AI_POLICY_TRANSCRIPT_MIN_DAYS} to ${AI_POLICY_TRANSCRIPT_MAX_DAYS}`;
  return null;
}

/**
 * A stored ceiling in its normal form. Throws `AiPolicyUnreadableError` for anything that is not
 * valid (never "no ceiling": that would lift the organization's bounds from every academy).
 */
export function parseAiPolicyCeiling(v: unknown): AiPolicyCeiling {
  const problem = validateAiPolicyCeiling(v);
  if (problem !== null) throw new AiPolicyUnreadableError("ceiling", problem);
  if (!isRecord(v)) throw new AiPolicyUnreadableError("ceiling", "the AI ceiling is an object");
  return {
    channels: readChannels(isRecord(v.channels) ? v.channels : {}),
    connectRoles: readRoles(Array.isArray(v.connectRoles) ? v.connectRoles : []),
    generatedTools: isAiGeneratedToolsCeiling(v.generatedTools) ? v.generatedTools : "off",
    approvalMode: isAiApprovalMode(v.approvalMode) ? v.approvalMode : "app_only",
    brief: v.brief === true,
    transcriptDaysMax: isDays(v.transcriptDaysMax)
      ? v.transcriptDaysMax
      : AI_POLICY_TRANSCRIPT_MIN_DAYS,
  };
}

// --- changing a policy -----------------------------------------------------------------------------

/** Only the parts to change (the console sends the parts on screen). */
export interface AiPolicyPatch {
  channels?: Partial<AiPolicyChannels>;
  connectRoles?: readonly string[];
  tools?: readonly { role: string; tools: readonly string[] }[];
  approvalMode?: string;
  brief?: { enabled?: boolean; roles?: readonly string[] };
  transcriptDays?: number;
}

export type AiPolicyPatchResult = { ok: true; policy: AiPolicy } | { ok: false; problem: string };

/** The current policy with a patch applied, validated as a whole (nothing is trimmed silently). */
export function applyAiPolicyPatch(current: AiPolicy, patch: AiPolicyPatch): AiPolicyPatchResult {
  const next = {
    channels: { ...current.channels, ...patch.channels },
    connectRoles: patch.connectRoles ? [...patch.connectRoles] : [...current.connectRoles],
    tools: patch.tools
      ? patch.tools.map((t) => ({ role: t.role, tools: [...t.tools] }))
      : current.tools.map((t) => ({ role: t.role, tools: [...t.tools] })),
    approvalMode: patch.approvalMode ?? current.approvalMode,
    brief: {
      enabled: patch.brief?.enabled ?? current.brief.enabled,
      roles: patch.brief?.roles ? [...patch.brief.roles] : [...current.brief.roles],
    },
    transcriptDays: patch.transcriptDays ?? current.transcriptDays,
  };
  const problem = validateAiPolicy(next);
  return problem ? { ok: false, problem } : { ok: true, policy: parseAiPolicy(next) };
}

/** Whether a patch names nothing to change. */
export function aiPolicyPatchEmpty(patch: AiPolicyPatch): boolean {
  return (
    !patch.channels &&
    !patch.connectRoles &&
    !patch.tools &&
    patch.approvalMode === undefined &&
    !patch.brief &&
    patch.transcriptDays === undefined
  );
}

// --- the ceiling -----------------------------------------------------------------------------------

/** How a tool name reads in the catalogue: its kind, or null when it is no tool. */
export type AiToolKindOf = (name: string) => AiGeneratedToolKind | null;

function toolUnderCeiling(
  kind: AiGeneratedToolKind | null,
  ceiling: AiGeneratedToolsCeiling,
): boolean {
  if (kind === null || ceiling === "off") return false;
  return ceiling === "reads_and_acts" || kind === "read";
}

/**
 * The policy in effect: the academy's choice inside its organization's ceiling. Only ever takes
 * away. A tool the catalogue does not list (or no longer lists) is dropped whatever was saved.
 */
export function applyAiPolicyCeiling(
  policy: AiPolicy,
  ceiling: AiPolicyCeiling,
  kindOf: AiToolKindOf,
): AiPolicy {
  const channels = { ...policy.channels };
  for (const c of AI_POLICY_CHANNELS) channels[c] = policy.channels[c] && ceiling.channels[c];
  const tools: AiPolicyRoleTools[] = [];
  for (const t of policy.tools) {
    const kept = t.tools.filter((name) => toolUnderCeiling(kindOf(name), ceiling.generatedTools));
    if (kept.length) tools.push({ role: t.role, tools: kept });
  }
  return {
    channels,
    connectRoles: policy.connectRoles.filter((r) => ceiling.connectRoles.includes(r)),
    tools,
    approvalMode: stricterApprovalMode(policy.approvalMode, ceiling.approvalMode),
    brief: { enabled: policy.brief.enabled && ceiling.brief, roles: [...policy.brief.roles] },
    transcriptDays: Math.min(policy.transcriptDays, ceiling.transcriptDaysMax),
  };
}

/** One part of a chosen policy that its ceiling does not allow. */
export interface AiPolicyLock {
  /** channels.whatsapp | connectRoles.coach | tools.coach.team_list | approvalMode | brief | transcriptDays */
  field: string;
}

/**
 * What a chosen policy would exceed: a save with any of these is refused (the console shows them
 * locked). Unknown tools count too, so a stale or made-up name is never stored.
 */
export function aiPolicyAboveCeiling(
  policy: AiPolicy,
  ceiling: AiPolicyCeiling,
  kindOf: AiToolKindOf,
): AiPolicyLock[] {
  const out: AiPolicyLock[] = [];
  for (const c of AI_POLICY_CHANNELS)
    if (policy.channels[c] && !ceiling.channels[c]) out.push({ field: `channels.${c}` });
  for (const r of policy.connectRoles)
    if (!ceiling.connectRoles.includes(r)) out.push({ field: `connectRoles.${r}` });
  for (const t of policy.tools)
    for (const name of t.tools)
      if (!toolUnderCeiling(kindOf(name), ceiling.generatedTools))
        out.push({ field: `tools.${t.role}.${name}` });
  if (APPROVAL_RANK[policy.approvalMode] > APPROVAL_RANK[ceiling.approvalMode])
    out.push({ field: "approvalMode" });
  if (policy.brief.enabled && !ceiling.brief) out.push({ field: "brief" });
  if (policy.transcriptDays > ceiling.transcriptDaysMax) out.push({ field: "transcriptDays" });
  return out;
}

// --- decisions on every call -----------------------------------------------------------------------

const GRANT_ROLE: Readonly<Record<string, AiPolicyRole>> = {
  owner: "owner",
  admin: "admin",
  branch_manager: "admin",
  finance: "finance",
  front_desk: "front_desk",
  head_coach: "coach",
  coach: "coach",
  parent_guardian: "guardian",
  guardian: "guardian",
  athlete: "athlete",
};

/** The policy roles of a member, from their own grants (server-side; never a client field). */
export function aiPolicyRolesOf(grants: readonly { role?: string | null }[]): AiPolicyRole[] {
  const roles: AiPolicyRole[] = [];
  for (const g of grants) {
    const r = g.role && Object.hasOwn(GRANT_ROLE, g.role) ? GRANT_ROLE[g.role] : undefined;
    if (r) roles.push(r);
  }
  return sortRoles(roles);
}

/** Whether a channel may carry the Assistant here. */
export const aiPolicyChannelOn = (p: AiPolicy, channel: AiPolicyChannel): boolean =>
  p.channels[channel];

/** Whether a member with these roles may connect an outside assistant or link a chat app. */
export const aiPolicyMayConnect = (p: AiPolicy, roles: readonly AiPolicyRole[]): boolean =>
  roles.some((r) => p.connectRoles.includes(r));

/** The generated tools on for a member with these roles (sorted, no repeats). */
export function aiPolicyToolsFor(p: AiPolicy, roles: readonly AiPolicyRole[]): string[] {
  const names = new Set<string>();
  for (const t of p.tools) if (roles.includes(t.role)) for (const n of t.tools) names.add(n);
  return [...names].sort();
}

/** Whether one generated tool is on for a member with these roles. */
export const aiPolicyToolOn = (
  p: AiPolicy,
  roles: readonly AiPolicyRole[],
  name: string,
): boolean => p.tools.some((t) => roles.includes(t.role) && t.tools.includes(name));

/** Whether an approval from this source counts under the policy (unknown sources never do). */
export function aiPolicyApprovalSourceAllowed(p: AiPolicy, source: string): boolean {
  const allowed =
    p.approvalMode === "elicitation_or_app" ? AI_ANY_APPROVAL_SOURCES : AI_APP_APPROVAL_SOURCES;
  return allowed.includes(source);
}

/** Whether the morning brief may run for a member with these roles. */
export const aiPolicyBriefFor = (p: AiPolicy, roles: readonly AiPolicyRole[]): boolean =>
  p.brief.enabled && roles.some((r) => p.brief.roles.includes(r));

// --- the audit -------------------------------------------------------------------------------------

/** One changed part, as the audit records it (codes, role names, tool names and counts only). */
export interface AiPolicyChange {
  field: string;
  before: string;
  after: string;
}

const onList = (c: AiPolicyChannels): string =>
  AI_POLICY_CHANNELS.filter((x) => c[x]).join(",") || "none";
const roleList = (r: readonly AiPolicyRole[]): string => r.join(",") || "none";
const toolList = (names: readonly string[]): string => {
  if (!names.length) return "none";
  const shown = names.slice(0, 20).join(",");
  return names.length > 20 ? `${shown} +${names.length - 20}` : shown;
};

/** The parts that differ between two policies, in a fixed order. */
export function diffAiPolicy(before: AiPolicy, after: AiPolicy): AiPolicyChange[] {
  const out: AiPolicyChange[] = [];
  const add = (field: string, b: string, a: string) => {
    if (b !== a) out.push({ field, before: b, after: a });
  };
  add("channels", onList(before.channels), onList(after.channels));
  add("connectRoles", roleList(before.connectRoles), roleList(after.connectRoles));
  for (const role of AI_POLICY_ROLES) {
    const b = before.tools.find((t) => t.role === role)?.tools ?? [];
    const a = after.tools.find((t) => t.role === role)?.tools ?? [];
    add(`tools.${role}`, toolList(b), toolList(a));
  }
  add("approvalMode", before.approvalMode, after.approvalMode);
  add("brief.enabled", String(before.brief.enabled), String(after.brief.enabled));
  add("brief.roles", roleList(before.brief.roles), roleList(after.brief.roles));
  add("transcriptDays", String(before.transcriptDays), String(after.transcriptDays));
  return out;
}

/** The parts that differ between two ceilings, in a fixed order. */
export function diffAiPolicyCeiling(
  before: AiPolicyCeiling,
  after: AiPolicyCeiling,
): AiPolicyChange[] {
  const out: AiPolicyChange[] = [];
  const add = (field: string, b: string, a: string) => {
    if (b !== a) out.push({ field, before: b, after: a });
  };
  add("channels", onList(before.channels), onList(after.channels));
  add("connectRoles", roleList(before.connectRoles), roleList(after.connectRoles));
  add("generatedTools", before.generatedTools, after.generatedTools);
  add("approvalMode", before.approvalMode, after.approvalMode);
  add("brief", String(before.brief), String(after.brief));
  add("transcriptDaysMax", String(before.transcriptDaysMax), String(after.transcriptDaysMax));
  return out;
}
