/*
 * AI permissions: what Academorix AI may do for me (cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md §14).
 * The shared, pure part. No Encore, no I/O.
 *
 * Three layers, each one can only narrow the one before it:
 *
 *   1. the academy's ceiling   tenant setting `ai.academy.features` (owners / admins, Academy tab)
 *   2. the person's grants     the AI runs AS the person: a tool their role lacks is never offered
 *   3. the person's choice     user setting `ai.permissions` (Read only / Ask before acting /
 *                              Custom), Sidekick settings → Permissions
 *
 * Every agent tool, card capability, answer action and UI action maps to one permission here, so
 * the server filters the agent's tool list before the model sees a tool. Some things are never a
 * permission on any setting (`AI_NEVER`): paying, deleting, sending for you, changing permissions —
 * the AI points to the control and the person presses it. Approvals stay server-side whatever the
 * setting: "Ask before acting" is the most an act ever gets (there is no "act without asking").
 */

import { UI_ACTION_NAMES, UI_ACTIONS } from "../ui/ui-actions";

/** Who a permission is for; a person sees the groups their server profile has. */
export type AiAudience = "staff" | "family" | "athlete";

/** read = answers from records; draft = text the person reviews; act = an action (approval card). */
export type AiPermissionKind = "read" | "draft" | "act";

/** The academy's ceiling switches (tenant setting `ai.academy.features`). */
export type AiAcademyFeature =
  | "chat"
  | "familyBilling"
  | "studio"
  | "scheduledBriefs"
  | "webSearch"
  | "uiTools"
  | "guides";

export const AI_ACADEMY_FEATURES: readonly AiAcademyFeature[] = [
  "chat",
  "familyBilling",
  "studio",
  "scheduledBriefs",
  "webSearch",
  "uiTools",
  "guides",
];

export type AiAcademyFeatures = Record<AiAcademyFeature, boolean>;

/**
 * Every switch on: the ceiling then changes nothing (each feature keeps its own flag and rules,
 * such as web search's allowed domains). An owner narrows from here.
 */
export const DEFAULT_AI_ACADEMY_FEATURES: AiAcademyFeatures = {
  chat: true,
  familyBilling: true,
  studio: true,
  scheduledBriefs: true,
  webSearch: true,
  uiTools: true,
  guides: true,
};

// Spelled out (not `(typeof …)[number]`): the Encore parser reads it on wire types.
export type AiPermissionId =
  | "answers.ask"
  | "schedule.read"
  | "schedule.drafts"
  | "athletes.read"
  | "athletes.drafts"
  | "messages.drafts"
  | "messages.send"
  | "goals.checkin"
  | "finance.read"
  | "finance.remind"
  | "billing.read"
  | "billing.book"
  | "studio.drafts"
  | "reports.drafts"
  | "setup.drafts"
  | "app.navigate"
  | "app.appearance"
  | "app.ask_first"
  | "app.guides"
  | "web.search"
  | "briefs.scheduled";

export type AiPermissionGroupId =
  | "answers"
  | "schedule"
  | "athletes"
  | "messages"
  | "billing"
  | "finance"
  | "studio"
  | "reports"
  | "setup"
  | "app"
  | "web"
  | "briefs";

export interface AiPermissionDef {
  id: AiPermissionId;
  group: AiPermissionGroupId;
  kind: AiPermissionKind;
  audiences: readonly AiAudience[];
  /** The academy switch above it (layer 1). */
  feature: AiAcademyFeature;
}

const ALL: readonly AiAudience[] = ["staff", "family", "athlete"];

/** Every permission, in the order the Permissions tab lists them. */
export const AI_PERMISSIONS: readonly AiPermissionDef[] = [
  { id: "answers.ask", group: "answers", kind: "read", audiences: ALL, feature: "chat" },
  { id: "schedule.read", group: "schedule", kind: "read", audiences: ALL, feature: "chat" },
  {
    id: "schedule.drafts",
    group: "schedule",
    kind: "draft",
    audiences: ["staff"],
    feature: "chat",
  },
  {
    id: "athletes.read",
    group: "athletes",
    kind: "read",
    audiences: ["staff", "family"],
    feature: "chat",
  },
  { id: "athletes.drafts", group: "athletes", kind: "draft", audiences: ALL, feature: "chat" },
  // Drafts only: the AI never reads message text and never sends for you.
  {
    id: "messages.drafts",
    group: "messages",
    kind: "draft",
    audiences: ["staff", "family"],
    feature: "chat",
  },
  // Phase 4 (coach): a note to a child's guardians, sent only after the person approves the
  // exact text and recipients on the server-built card. The AI never reads message text.
  {
    id: "messages.send",
    group: "messages",
    kind: "act",
    audiences: ["staff"],
    feature: "chat",
  },
  // Phase 4 (adult athlete): a check-in on their own goal, after they approve it.
  {
    id: "goals.checkin",
    group: "athletes",
    kind: "act",
    audiences: ["athlete"],
    feature: "chat",
  },
  // Phase 4 (finance / front desk): overdue and unusual invoices explained; a payment reminder
  // to the payer only after the person approves it. Never takes or refunds a payment.
  { id: "finance.read", group: "finance", kind: "read", audiences: ["staff"], feature: "chat" },
  { id: "finance.remind", group: "finance", kind: "act", audiences: ["staff"], feature: "chat" },
  {
    id: "billing.read",
    group: "billing",
    kind: "read",
    audiences: ["family"],
    feature: "familyBilling",
  },
  // Book or cancel, always behind the server-built approval card. Never pays.
  {
    id: "billing.book",
    group: "billing",
    kind: "act",
    audiences: ["family"],
    feature: "familyBilling",
  },
  { id: "studio.drafts", group: "studio", kind: "draft", audiences: ["staff"], feature: "studio" },
  {
    id: "reports.drafts",
    group: "reports",
    kind: "draft",
    audiences: ["staff", "family"],
    feature: "chat",
  },
  { id: "setup.drafts", group: "setup", kind: "draft", audiences: ["staff"], feature: "chat" },
  { id: "app.navigate", group: "app", kind: "act", audiences: ALL, feature: "uiTools" },
  { id: "app.appearance", group: "app", kind: "act", audiences: ALL, feature: "uiTools" },
  { id: "app.ask_first", group: "app", kind: "act", audiences: ALL, feature: "uiTools" },
  { id: "app.guides", group: "app", kind: "read", audiences: ALL, feature: "guides" },
  { id: "web.search", group: "web", kind: "read", audiences: ALL, feature: "webSearch" },
  {
    id: "briefs.scheduled",
    group: "briefs",
    kind: "draft",
    audiences: ["staff", "family"],
    feature: "scheduledBriefs",
  },
];

export const AI_PERMISSION_IDS: readonly AiPermissionId[] = AI_PERMISSIONS.map((p) => p.id);

export const AI_PERMISSION_GROUPS: readonly AiPermissionGroupId[] = [
  "answers",
  "schedule",
  "athletes",
  "messages",
  "billing",
  "finance",
  "studio",
  "reports",
  "setup",
  "app",
  "web",
  "briefs",
];

export const isAiPermissionId = (v: unknown): v is AiPermissionId =>
  typeof v === "string" && (AI_PERMISSION_IDS as readonly string[]).includes(v);

export const aiPermissionDef = (id: AiPermissionId): AiPermissionDef =>
  AI_PERMISSIONS.find((p) => p.id === id)!;

/** Never on any setting: the AI points to the control and the person presses it. */
export type AiNeverAction = "pay" | "delete" | "send_for_you" | "change_permissions";
export const AI_NEVER: readonly AiNeverAction[] = [
  "pay",
  "delete",
  "send_for_you",
  "change_permissions",
];

// --- what maps to what ----------------------------------------------------------------------------

/** Every chat agent tool (services/academorix/insights/assistant/src/modules/agent/functions/names.function.ts) → its permission. */
export const AI_TOOL_PERMISSION: Readonly<Record<string, AiPermissionId>> = {
  my_schedule: "schedule.read",
  session_details: "schedule.read",
  my_teams: "schedule.read",
  family_week: "schedule.read",
  athlete_summary: "athletes.read",
  children: "athletes.read",
  billing_overview: "billing.read",
  booking_quote: "billing.read",
  book_session: "billing.book",
  cancel_booking: "billing.book",
  my_boards: "studio.drafts",
  // Phase 4 persona additions (agent/tools/{coach,family,athlete,owner,finance}.ts).
  team_goals: "athletes.read",
  draft_session_plan: "schedule.drafts",
  missed_sessions: "athletes.read",
  send_guardian_note: "messages.send",
  my_tasks: "schedule.read",
  child_progress: "athletes.read",
  my_goals: "athletes.drafts",
  goal_checkin: "goals.checkin",
  next_session_prep: "schedule.read",
  academy_trends: "reports.drafts",
  draft_report_writeup: "reports.drafts",
  overdue_invoices: "finance.read",
  unusual_invoices: "finance.read",
  send_payment_reminder: "finance.remind",
  // AI guides (plan §15), only with `ai.guides` on (agent/tools/guide.ts).
  compose_guide: "app.guides",
  // Video analysis (phase 5a), only with `ai.video.summaries` on (agent/tools/video.ts).
  video_match_stats: "athletes.read",
  // "Ask about this match" (AI scope wave 2), only with `ai.video.ask` on (agent/tools/video-ask.ts).
  video_match_events: "athletes.read",
  // Facilities, read-only (agent/tools/venue.ts, ACA-1512); facilities.view is still checked.
  venue_bookings: "schedule.read",
  venue_occupancy: "schedule.read",
};

/** Every capability the engine is called with (cards, chat, web, workflows) → its permission. */
export const AI_CAPABILITY_PERMISSION: Readonly<Record<string, AiPermissionId>> = {
  "assistant.ask": "answers.ask",
  "assistant.chat": "answers.ask",
  "assistant.title": "answers.ask",
  // Help vs records on the small tier (the question alone; services/academorix/insights/assistant/src/modules/help/functions/question-kind.function.ts).
  "assistant.classify": "answers.ask",
  "assistant.web": "web.search",
  "coach.brief": "schedule.drafts",
  "coach.session-notes": "schedule.drafts",
  "coach.player-summary": "athletes.drafts",
  "coach.assessment-wording": "athletes.drafts",
  "athlete.progress": "athletes.drafts",
  "athlete.drill": "athletes.drafts",
  // The athlete's stored wearable session numbers (ACA-1514, only with the wearables module on).
  "athlete.wearables": "athletes.drafts",
  "family.week": "reports.drafts",
  "family.thread-summary": "messages.drafts",
  "family.translate": "messages.drafts",
  "family.billing": "billing.read",
  "onboarding.structure": "setup.drafts",
  "onboarding.guide": "setup.drafts",
  "workflow.coach-brief": "briefs.scheduled",
  "workflow.family-weekly": "briefs.scheduled",
  // Operator-triggered term report drafts for a coach (workflows/term-reports.ts).
  "workflow.term-report": "athletes.drafts",
  // Match Day (plan §16): the coach's half-time talk points and the per-role reports a coach
  // approves (match-reports.ts, behind `ai.match.halfTime` / `ai.match.reports`).
  "match.halftime-points": "schedule.drafts",
  "match.report.coach": "reports.drafts",
  "match.report.guardian": "reports.drafts",
  "match.report.athlete": "reports.drafts",
  "match.report.owner": "reports.drafts",
  // Auto stories (plan §17): a story draft's caption, approved by the team's coach or a media
  // admin before anything posts (stories/generator.ts, behind `ai.stories.captions`).
  "stories.caption": "reports.drafts",
  // Video analysis (phase 5a, behind `ai.video.summaries`): a match summary from approved numbers.
  "video.match-summary": "reports.drafts",
};

/** Actions under an answer (services/academorix/insights/assistant/src/modules/chat/functions/blocks.function.ts) → their permission. */
export const AI_BLOCK_ACTION_PERMISSION: Readonly<Record<string, AiPermissionId>> = {
  // A link to the pay screen: the person pays there themselves.
  pay_invoice: "billing.read",
  open_record: "answers.ask",
  studio_proposal: "studio.drafts",
  // A message draft (ACA-2434): Use opens the announcement composer prefilled; the person sends.
  message_draft: "messages.drafts",
};

/** The interface tiers of plan §6. */
export type AiUiTier = "automatic" | "undo" | "ask" | "never";

export interface AiUiActionDef {
  id: string;
  tier: AiUiTier;
  /** The permission it needs, or the never-list entry it falls under. */
  permission: AiPermissionId | null;
  never: AiNeverAction | null;
}

const ui = (id: string, tier: AiUiTier, permission: AiPermissionId): AiUiActionDef => ({
  id,
  tier,
  permission,
  never: null,
});
const uiNever = (id: string, never: AiNeverAction): AiUiActionDef => ({
  id,
  tier: "never",
  permission: null,
  never,
});

/**
 * Every UI action the AI can be offered, with its tier: the catalogue (ui-actions.ts, ADR 0037)
 * plus `compose_guide` (AI guides), then the never-list (not in the catalogue: the person presses).
 */
export const AI_UI_ACTIONS: readonly AiUiActionDef[] = [
  ...UI_ACTION_NAMES.map((n) =>
    ui(
      n,
      UI_ACTIONS[n].tier === "ask_first" ? "ask" : UI_ACTIONS[n].tier,
      UI_ACTIONS[n].permission,
    ),
  ),
  ui("compose_guide", "automatic", "app.guides"),
  uiNever("submit_form", "send_for_you"),
  uiNever("pay", "pay"),
  uiNever("delete", "delete"),
  uiNever("change_permissions", "change_permissions"),
  uiNever("change_shared_settings", "change_permissions"),
];

// --- the person's own setting ---------------------------------------------------------------------

export type AiPermissionPreset = "read_only" | "ask_first" | "custom";
export const AI_PERMISSION_PRESETS: readonly AiPermissionPreset[] = [
  "read_only",
  "ask_first",
  "custom",
];

/** User setting `ai.permissions`. `custom` is read only while the preset is `custom`. */
export interface AiPermissionsSetting {
  preset: AiPermissionPreset;
  custom: Partial<Record<AiPermissionId, boolean>>;
}

/** Ask before acting: everything the person's role allows, every act behind the approval card. */
export const DEFAULT_AI_PERMISSIONS: AiPermissionsSetting = { preset: "ask_first", custom: {} };

/** The preset's answer for one permission (Custom: the person's switch, else Ask before acting). */
export function presetAllows(s: AiPermissionsSetting, id: AiPermissionId): boolean {
  if (s.preset === "read_only") return aiPermissionDef(id).kind !== "act";
  if (s.preset === "custom") return s.custom[id] ?? true;
  return true;
}

export function validateAiPermissions(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "ai.permissions is an object";
  const o = v as Record<string, unknown>;
  if (!AI_PERMISSION_PRESETS.includes(o.preset as AiPermissionPreset))
    return `preset is ${AI_PERMISSION_PRESETS.join(" | ")}`;
  const keys = Object.keys(o);
  if (keys.some((k) => k !== "preset" && k !== "custom")) return "only preset and custom";
  const c = o.custom;
  if (!c || typeof c !== "object" || Array.isArray(c)) return "custom is an object";
  for (const [k, val] of Object.entries(c as Record<string, unknown>)) {
    if (!isAiPermissionId(k)) return `unknown permission ${k.slice(0, 40)}`;
    if (typeof val !== "boolean") return `${k} is true or false`;
  }
  return null;
}

/** A stored value, or the default when it is missing or no longer valid. */
export function parseAiPermissions(v: unknown): AiPermissionsSetting {
  if (validateAiPermissions(v) !== null) return DEFAULT_AI_PERMISSIONS;
  const o = v as AiPermissionsSetting;
  return { preset: o.preset, custom: { ...o.custom } };
}

export function validateAiAcademyFeatures(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "ai.academy.features is an object";
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!AI_ACADEMY_FEATURES.includes(k as AiAcademyFeature))
      return `unknown feature ${k.slice(0, 40)}`;
    if (typeof val !== "boolean") return `${k} is true or false`;
  }
  return null;
}

/** The ceiling: stored switches over the defaults (a missing switch stays on). */
export function parseAiAcademyFeatures(v: unknown): AiAcademyFeatures {
  if (validateAiAcademyFeatures(v) !== null) return { ...DEFAULT_AI_ACADEMY_FEATURES };
  return { ...DEFAULT_AI_ACADEMY_FEATURES, ...(v as Partial<AiAcademyFeatures>) };
}

// --- the three layers -----------------------------------------------------------------------------

export interface AiPermissionRow {
  id: AiPermissionId;
  kind: AiPermissionKind;
  /** The person's own choice (layer 3). */
  chosen: boolean;
  /** What the AI may do: the academy's ceiling ∩ the person's role ∩ their choice. */
  allowed: boolean;
  /** Why the person cannot turn it on: the academy switched the area off. */
  locked: "academy" | null;
}

export interface AiPermissionGroupView {
  id: AiPermissionGroupId;
  permissions: AiPermissionRow[];
  /** Counts for the group's "3 of 4" line. */
  allowed: number;
  total: number;
}

export interface AiPermissionsResolution {
  /** What the AI may do for this person (never more than their role). */
  allowed: ReadonlySet<AiPermissionId>;
  /** The groups this person sees (by role), in order; a group with no row is left out. */
  groups: AiPermissionGroupView[];
  /** Rows the academy switched off. */
  lockedByAcademy: number;
}

/** Resolve the three layers for one person. Pure. */
export function resolveAiPermissions(input: {
  setting: AiPermissionsSetting;
  features: AiAcademyFeatures;
  audiences: readonly AiAudience[];
}): AiPermissionsResolution {
  const allowed = new Set<AiPermissionId>();
  const groups: AiPermissionGroupView[] = [];
  let lockedByAcademy = 0;
  for (const g of AI_PERMISSION_GROUPS) {
    const rows: AiPermissionRow[] = [];
    for (const p of AI_PERMISSIONS) {
      if (p.group !== g || !p.audiences.some((a) => input.audiences.includes(a))) continue;
      const ceiling = input.features[p.feature] !== false;
      const chosen = presetAllows(input.setting, p.id);
      const ok = ceiling && chosen;
      if (ok) allowed.add(p.id);
      if (!ceiling) lockedByAcademy++;
      rows.push({
        id: p.id,
        kind: p.kind,
        chosen,
        allowed: ok,
        locked: ceiling ? null : "academy",
      });
    }
    if (rows.length)
      groups.push({
        id: g,
        permissions: rows,
        allowed: rows.filter((r) => r.allowed).length,
        total: rows.length,
      });
  }
  return { allowed, groups, lockedByAcademy };
}

/** Whether a mapped thing (tool, capability, action) is allowed; an unmapped one never is. */
export function aiAllows(
  allowed: ReadonlySet<AiPermissionId>,
  map: Readonly<Record<string, AiPermissionId>>,
  name: string,
): boolean {
  const p = map[name];
  return !!p && allowed.has(p);
}

// --- outside assistants (the billing MCP connector) -----------------------------------------------

/** What an outside assistant may be granted. Paying is never a scope. */
export type AiConnectorScope = "billing.read" | "bookings.with_confirmation";
export const AI_CONNECTOR_SCOPES: readonly AiConnectorScope[] = [
  "billing.read",
  "bookings.with_confirmation",
];

/** A grant lasts this long, then the person connects again. */
export const AI_CONNECTOR_GRANT_DAYS = 90;

/** The billing MCP tools (services/academorix/insights/assistant/src/modules/connectors/actions/mcp.action.ts) → the scope each needs. */
export const AI_CONNECTOR_TOOL_SCOPE: Readonly<Record<string, AiConnectorScope>> = {
  child_balances: "billing.read",
  explain_charges: "billing.read",
  booking_quote: "billing.read",
  book_session: "bookings.with_confirmation",
  cancel_booking: "bookings.with_confirmation",
};

export const isAiConnectorScope = (v: unknown): v is AiConnectorScope =>
  typeof v === "string" && (AI_CONNECTOR_SCOPES as readonly string[]).includes(v);

/** Requested scopes: at least one, each known, no repeats. Anything about paying is refused. */
export function validateConnectorScopes(v: unknown): string | null {
  if (!Array.isArray(v) || !v.length) return "Choose what the assistant may do";
  if (v.some((s) => typeof s === "string" && /pay/i.test(s))) return "Paying is never a scope";
  if (!v.every(isAiConnectorScope)) return "Unknown scope";
  if (new Set(v).size !== v.length) return "A scope is listed twice";
  return null;
}

/** An outside assistant's client id: lower-case letters, digits, dot, dash, underscore. */
export const CONNECTOR_CLIENT_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** A client name for the consent screen and Connected apps: one line, at most 60 characters. */
export function cleanConnectorClientName(v: unknown, fallback: string): string {
  const s =
    typeof v === "string"
      ? v
          .replace(/[\p{C}<>]/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  return (s || fallback).slice(0, 60);
}
