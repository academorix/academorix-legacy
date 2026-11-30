/**
 * The AI activity view's rules (ACA-2745): which sealed audit events are AI activity, of which
 * kind, and how one becomes a row of ids, words and counts only.
 *
 * Owners and admins with `audit.view` see every AI connection and action in their academy
 * (grants, channel links, tool calls, approvals, refusals and revokes) by person, client and
 * channel; a member sees their own under Connected apps. The events are the ones the Assistant,
 * the MCP server and the OAuth server already seal onto the academy's chain, so the view is a
 * projection of the audit log, never a second store.
 *
 * Pure: the endpoints in `ai-activity.ts` build their SQL from the same tables, and
 * `ai-activity-rules.test.ts` drives both. What a row may carry is an allow-list:
 *
 *   - a tool name only when it is shaped like one (registry names: the MCP server refuses an
 *     unknown name before anything is audited), a code only when it is one word;
 *   - numbers as counts, scope keys as ids, field names for a settings change;
 *   - never a reason, a target label (except an outside app's own name), a before / after value
 *     that is not a word or a number, a child's id, a request id or a hash.
 *
 * Special-category words (medical, safeguarding, clinical, injuries, clearances, pickup) in a
 * tool, a code or a record type are hidden unless the reader holds `audit.reveal_special`.
 */
import {
  AUDIT_ACTIONS,
  isAuditAction,
  type AuditAction,
  type AuditEvent,
  type RevealGrant,
} from "@academorix/audit";

// --- kinds and channels ------------------------------------------------------------------------

/** What an AI activity row is. */
export type AiActivityKind =
  | "grant"
  | "revoke"
  | "channel_link"
  | "tool_call"
  | "approval"
  | "refusal"
  | "control";

export const AI_ACTIVITY_KINDS: readonly AiActivityKind[] = [
  "grant",
  "revoke",
  "channel_link",
  "tool_call",
  "approval",
  "refusal",
  "control",
];

/** The way a row reached the Assistant: in the app (`chat`), an outside assistant, a chat app. */
export type AiActivityChannel = "chat" | "mcp" | "whatsapp" | "telegram" | "email" | "apple";

export const AI_ACTIVITY_CHANNELS: readonly AiActivityChannel[] = [
  "chat",
  "mcp",
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

export const isAiActivityKind = (v: string): v is AiActivityKind =>
  AI_ACTIVITY_KINDS.some((k) => k === v);

export const isAiActivityChannel = (v: string): v is AiActivityChannel =>
  AI_ACTIVITY_CHANNELS.some((c) => c === v);

/**
 * Where an action's channel is read from:
 *   mcp      always an outside assistant (OAuth, a pasted connector, an outside approval);
 *   target   the target id is the channel word (`ai_channel`, a channel provider);
 *   changes  the event's `channel` change (`tool_executed`, chat-app approvals);
 *   none     not about one channel (a policy change, a leaver's erasure of every channel).
 */
export type AiChannelSource = "mcp" | "target" | "changes" | "none";

export interface AiActionRule {
  kind: AiActivityKind;
  channel: AiChannelSource;
  /** The target is an outside app's grant: its label is the app's own name. */
  client: boolean;
}

const rule = (kind: AiActivityKind, channel: AiChannelSource, client = false): AiActionRule => ({
  kind,
  channel,
  client,
});

/**
 * Every audit action the view shows, with its kind. Keyed by the typed catalogue, so a renamed
 * or removed action fails to compile; `AI_ACTIVITY_EXCLUDED` names the AI actions it leaves out,
 * and the test fails on an `assistant.`, `oauth.` or `ai_` action that is in neither (a new
 * writer has to be placed here when it lands, as ACA-2718's chat-link actions were).
 */
export const AI_ACTIVITY_ACTIONS: Readonly<Partial<Record<AuditAction, AiActionRule>>> = {
  // connections made
  "assistant.connector_granted": rule("grant", "mcp", true),
  "oauth.grant_issued": rule("grant", "mcp", true),
  // connections and links ended
  "assistant.connector_revoked": rule("revoke", "mcp", true),
  "oauth.grant_revoked": rule("revoke", "mcp", true),
  "oauth.token_revoked": rule("revoke", "mcp", true),
  "assistant.channel_unlinked": rule("revoke", "target"),
  "assistant.channel_stopped": rule("revoke", "target"),
  "assistant.channels_erased": rule("revoke", "none"),
  // a member's chat-app channel switched on or off, linked, moved or confirmed (ACA-2718)
  "assistant.channel_consent_changed": rule("channel_link", "target"),
  "assistant.channel_linked": rule("channel_link", "target"),
  "assistant.channel_link_moved": rule("channel_link", "target"),
  "assistant.channel_stepped_up": rule("channel_link", "target"),
  // tools used
  "assistant.tool_executed": rule("tool_call", "changes"),
  "assistant.connector_used": rule("tool_call", "mcp", true),
  "assistant.mcp_tool_called": rule("tool_call", "mcp", true),
  // approvals
  "assistant.approval_approved": rule("approval", "changes"),
  "assistant.approval_changed": rule("approval", "changes"),
  "assistant.approval_cancelled": rule("approval", "changes"),
  "assistant.outside_approval_requested": rule("approval", "mcp"),
  "assistant.outside_approval_approved": rule("approval", "mcp"),
  "assistant.outside_approval_declined": rule("approval", "mcp"),
  // refusals
  "assistant.approval_refused": rule("refusal", "changes"),
  "assistant.mcp_tool_refused": rule("refusal", "mcp", true),
  // a blocked outside app tried again (ACA-2895); its target label is the grant or client id
  "assistant.ai_client_refused": rule("refusal", "mcp"),
  "assistant.outside_approval_refused": rule("refusal", "mcp"),
  "oauth.replay_refused": rule("refusal", "mcp", true),
  // the academy's and the member's AI controls
  "assistant.ai_policy_changed": rule("control", "none"),
  "assistant.ai_policy_ceiling_changed": rule("control", "none"),
  "assistant.academy_features_changed": rule("control", "none"),
  "assistant.connectors_staff_changed": rule("control", "none"),
  "assistant.permissions_changed": rule("control", "none"),
  "assistant.channel_provider_recorded": rule("control", "target"),
  "assistant.channel_provider_removed": rule("control", "target"),
  "assistant.brief_opted_in": rule("control", "none"),
  "assistant.brief_changed": rule("control", "none"),
  "assistant.brief_opted_out": rule("control", "none"),
  "assistant.workflow_opted_in": rule("control", "none"),
  "assistant.workflow_opted_out": rule("control", "none"),
  "ai_settings.changed": rule("control", "none"),
  "ai_member_cap.changed": rule("control", "none"),
};

/** AI actions the view leaves out, each with why. */
export const AI_ACTIVITY_EXCLUDED: Readonly<Partial<Record<AuditAction, string>>> = {
  "oauth.token_issued":
    "a token for a connection the view already shows as its grant (one per hour of use)",
  "oauth.token_refreshed":
    "a token for a connection the view already shows as its grant (one per hour of use)",
  "assistant.guide_saved": "an app guide the member saved for themself, not a connection or action",
  "ai_credits.purchased": "a purchase, shown with the credits and usage (ACA-2751)",
  "ai_feedback.reviewed": "an operator's support review, shown in the Support activity view",
  "ai_activity.exported": "this view's own export; it stays in the audit log",
};

/** Prefixes of the actions that are AI by name (the classification test walks them). */
export const AI_ACTION_PREFIXES: readonly string[] = ["assistant.", "oauth.", "ai_"];

/** The rule for an action, or null when it isn't AI activity. */
export function aiActionRule(action: string): AiActionRule | null {
  if (!isAuditAction(action)) return null;
  return AI_ACTIVITY_ACTIONS[action] ?? null;
}

/** The actions of one kind (every AI action when `kind` is absent), in catalogue order. */
export function aiActionsOf(kind?: AiActivityKind): AuditAction[] {
  return Object.keys(AUDIT_ACTIONS)
    .filter(isAuditAction)
    .filter((a) => {
      const r = AI_ACTIVITY_ACTIONS[a];
      return r !== undefined && (kind === undefined || r.kind === kind);
    });
}

/** The actions whose channel comes from `source`, in catalogue order. */
export function aiActionsByChannelSource(source: AiChannelSource): AuditAction[] {
  return aiActionsOf().filter((a) => AI_ACTIVITY_ACTIONS[a]?.channel === source);
}

/** The target types of an outside app's grant (their label is the app's own name). */
export const CLIENT_TARGET_TYPES: readonly string[] = ["oauth_grant", "ai_connector_grant"];

// --- filters -----------------------------------------------------------------------------------

export const AI_ACTIVITY_PAGE_MAX = 50;
export const AI_ACTIVITY_EXPORT_MAX = 2000;

/** A filter as it arrives (query strings), before it is checked. */
export interface AiActivityFilterInput {
  person?: string;
  client?: string;
  channel?: string;
  kind?: string;
}

/** A checked filter. */
export interface AiActivityFilter {
  person: string | null;
  client: string | null;
  channel: AiActivityChannel | null;
  kind: AiActivityKind | null;
}

export type AiActivityFilterProblem =
  | "audit_ai_kind_unknown"
  | "audit_ai_channel_unknown"
  | "audit_ai_person_invalid"
  | "audit_ai_client_invalid";

const USER_ID = /^usr_[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/;

/** A control character (a line break, a bell): never part of a name or a filter value. */
const isControlChar = (c: string): boolean => {
  const n = c.charCodeAt(0);
  return n < 0x20 || n === 0x7f;
};

const hasControlChar = (s: string): boolean => Array.from(s).some(isControlChar);

/** A checked filter, or the code of the first part that is wrong. */
export function parseAiActivityFilter(
  f: AiActivityFilterInput,
): { ok: true; filter: AiActivityFilter } | { ok: false; problem: AiActivityFilterProblem } {
  const kind = f.kind?.trim() || null;
  if (kind !== null && !isAiActivityKind(kind))
    return { ok: false, problem: "audit_ai_kind_unknown" };
  const channel = f.channel?.trim() || null;
  if (channel !== null && !isAiActivityChannel(channel))
    return { ok: false, problem: "audit_ai_channel_unknown" };
  const person = f.person?.trim() || null;
  if (person !== null && !USER_ID.test(person))
    return { ok: false, problem: "audit_ai_person_invalid" };
  const client = f.client?.trim() || null;
  if (client !== null && (client.length > 200 || hasControlChar(client)))
    return { ok: false, problem: "audit_ai_client_invalid" };
  return { ok: true, filter: { person, client, channel, kind } };
}

/** A SQL condition with `?` placeholders (MikroORM `raw`). */
export interface SqlPart {
  sql: string;
  params: unknown[];
}

const list = (n: number): string => Array.from({ length: n }, () => "?").join(", ");

const changeHas = (field: string, after: string): string => JSON.stringify([{ field, after }]);

/**
 * The SQL that keeps a row of `audit_events` (alias `al`) to AI activity matching `f`. Tenant and
 * scope are the caller's own and are added by the endpoint (RLS and `withScope`), never here.
 */
export function aiActivitySql(al: string, f: AiActivityFilter): SqlPart {
  const parts: string[] = [];
  const params: unknown[] = [];
  const actions = aiActionsOf(f.kind ?? undefined);
  parts.push(`${al}.action IN (${list(actions.length)})`);
  params.push(...actions);
  if (f.person !== null) {
    // The person the event is about: its actor, the member an operator acted for, or (for a
    // system event such as STOP in a chat app or a leaver's erasure) the member it names.
    parts.push(
      `(${al}.actor_user_id = ? OR ${al}.event->'actor'->'onBehalfOf'->>'userId' = ?` +
        ` OR (${al}.actor_user_id IS NULL AND ${al}.event->'changes' @> ?::jsonb)` +
        ` OR (${al}.target_type = 'user' AND ${al}.target_id = ?))`,
    );
    params.push(f.person, f.person, changeHas("member", f.person), f.person);
  }
  if (f.client !== null) {
    const types = CLIENT_TARGET_TYPES;
    parts.push(
      `(${al}.target_type IN (${list(types.length)}) AND (${al}.event->'target'->>'label' = ?` +
        ` OR ${al}.event->'changes' @> ?::jsonb))`,
    );
    params.push(...types, f.client.slice(0, 120), changeHas("clientId", f.client));
  }
  if (f.channel !== null) {
    const or: string[] = [];
    const mcp = aiActionsByChannelSource("mcp");
    if (f.channel === "mcp" && mcp.length) {
      or.push(`${al}.action IN (${list(mcp.length)})`);
      params.push(...mcp);
    }
    const byTarget = aiActionsByChannelSource("target");
    if (byTarget.length) {
      or.push(`(${al}.action IN (${list(byTarget.length)}) AND ${al}.target_id = ?)`);
      params.push(...byTarget, f.channel);
    }
    const byChanges = aiActionsByChannelSource("changes");
    if (byChanges.length) {
      or.push(
        `(${al}.action IN (${list(byChanges.length)}) AND ${al}.event->'changes' @> ?::jsonb)`,
      );
      params.push(...byChanges, changeHas("channel", f.channel));
    }
    parts.push(or.length ? `(${or.join(" OR ")})` : "FALSE");
  }
  return { sql: parts.join(" AND "), params };
}

// --- one row -----------------------------------------------------------------------------------

/** One AI activity row: ids, words and counts only. */
export interface AiActivityItem {
  /** The audit event's id (`aud_…`); the full event is in the audit log for `audit.view`. */
  id: string;
  seq: number;
  occurredAt: string;
  kind: AiActivityKind;
  action: string;
  /** The catalogue's label for the action ("Outside app used a tool"). */
  label: string;
  /** The person it is about (null for an academy-wide system fact); the name may be filled later. */
  person: { userId: string | null; name: string | null };
  /** Who recorded it: the person, an operator acting for them, or the system. */
  by: { kind: "person" | "operator" | "system"; name: string };
  /** The outside app, for a connection or an outside assistant's call. */
  client: { id: string; name: string } | null;
  channel: AiActivityChannel | null;
  tool: string | null;
  /** The outcome, refusal reason, on / off or kind word recorded with it. */
  code: string | null;
  /** The record it touched (a grant, an approval set, a channel), unless it is special. */
  subject: { type: string; id: string } | null;
  counts: { field: string; value: number }[];
  /** Connection scopes (ids such as `academy.read`). */
  scopes: string[];
  /** The fields a settings change touched (`control` rows only). */
  fields: string[];
  /** A special-category value was hidden from this reader. */
  redacted: boolean;
}

const TOOL = /^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/;
const WORD = /^[a-z][a-z0-9_]{0,63}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;
const SCOPE = /^[a-z][a-z0-9_.:-]{0,79}$/;

/** Words that make a tool, a code or a record type special-category (AGENTS.md PII table). */
export const SPECIAL_WORDS: ReadonlySet<string> = new Set([
  "medical",
  "medication",
  "medications",
  "allergy",
  "allergies",
  "immunisation",
  "immunisations",
  "immunization",
  "immunizations",
  "diagnosis",
  "clinical",
  "injury",
  "injuries",
  "clearance",
  "clearances",
  "safeguarding",
  "safeguard",
  "case",
  "cases",
  "concern",
  "concerns",
  "dsl",
  "pickup",
]);

/** The words of an identifier: `getMedicalCard`, `medical_card` and `medical.card` all hold "medical". */
export function identifierWords(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export const isSpecialIdentifier = (s: string): boolean =>
  identifierWords(s).some((w) => SPECIAL_WORDS.has(w));

/** A short, single-line name (an outside app's own name), or null. */
export function cleanName(v: unknown, max = 80): string | null {
  if (typeof v !== "string") return null;
  const s = Array.from(v, (c) => (isControlChar(c) ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s.slice(0, max) : null;
}

const changeAfter = (e: AuditEvent, field: string): unknown =>
  e.changes.find((c) => c.field === field)?.after;

const word = (v: unknown): string | null => (typeof v === "string" && WORD.test(v) ? v : null);

function personOf(e: AuditEvent): AiActivityItem["person"] {
  const actor = e.actor;
  if (actor.onBehalfOf) return { userId: actor.onBehalfOf.userId, name: actor.onBehalfOf.name };
  if (actor.userId) return { userId: actor.userId, name: actor.name };
  const member = changeAfter(e, "member");
  if (typeof member === "string" && USER_ID.test(member)) return { userId: member, name: null };
  if (e.target.type === "user" && USER_ID.test(e.target.id))
    return { userId: e.target.id, name: null };
  return { userId: null, name: null };
}

function byOf(e: AuditEvent): AiActivityItem["by"] {
  const actor = e.actor;
  if (actor.userId === null) return { kind: "system", name: cleanName(actor.name) ?? "Academorix" };
  if (actor.onBehalfOf) return { kind: "operator", name: cleanName(actor.name) ?? "Support" };
  return { kind: "person", name: cleanName(actor.name) ?? "" };
}

function channelOf(e: AuditEvent, r: AiActionRule): AiActivityChannel | null {
  if (r.channel === "mcp") return "mcp";
  const v =
    r.channel === "target"
      ? e.target.id
      : r.channel === "changes"
        ? changeAfter(e, "channel")
        : null;
  return typeof v === "string" && isAiActivityChannel(v) ? v : null;
}

function clientOf(e: AuditEvent, r: AiActionRule): AiActivityItem["client"] {
  if (!r.client || !CLIENT_TARGET_TYPES.includes(e.target.type)) return null;
  const name = cleanName(e.target.label);
  const id = cleanName(changeAfter(e, "clientId"), 200) ?? name;
  if (id === null) return null;
  return { id, name: name ?? id };
}

/** The first word of these changes that the row's code is. */
const CODE_FIELDS: readonly string[] = ["outcome", "reason", "consent", "kind"];

/**
 * One sealed event as an AI activity row for a reader with `grant`, or null when the event is
 * not AI activity. Everything not named here stays in the audit log.
 */
export function aiActivityItem(e: AuditEvent, grant: RevealGrant): AiActivityItem | null {
  const r = aiActionRule(e.action);
  if (!r) return null;
  let redacted = false;
  const hideSpecial = (v: string | null): string | null => {
    if (v === null || grant.special || !isSpecialIdentifier(v)) return v;
    redacted = true;
    return null;
  };

  const rawTool = changeAfter(e, "tool");
  const shapedTool = typeof rawTool === "string" && TOOL.test(rawTool) ? rawTool : null;
  if (rawTool !== undefined && rawTool !== null && shapedTool === null) redacted = true;
  const tool = hideSpecial(shapedTool);

  let code: string | null = null;
  for (const f of CODE_FIELDS) {
    code = word(changeAfter(e, f));
    if (code !== null) break;
  }
  code = hideSpecial(code);

  const specialSubject =
    !grant.special && (isSpecialIdentifier(e.target.type) || isSpecialIdentifier(e.target.id));
  if (specialSubject) redacted = true;
  const subject =
    specialSubject || e.target.type === "user" ? null : { type: e.target.type, id: e.target.id };

  const counts: AiActivityItem["counts"] = [];
  for (const c of e.changes)
    if (typeof c.after === "number" && Number.isFinite(c.after) && FIELD.test(c.field))
      counts.push({ field: c.field, value: c.after });

  const rawScopes = changeAfter(e, "scopes");
  const scopes = Array.isArray(rawScopes)
    ? rawScopes.filter((s): s is string => typeof s === "string" && SCOPE.test(s)).slice(0, 30)
    : [];

  const fields =
    r.kind === "control"
      ? [...new Set(e.changes.map((c) => c.field).filter((f) => FIELD.test(f)))].slice(0, 30)
      : [];

  return {
    id: e.id,
    seq: e.seq,
    occurredAt: e.occurredAt,
    kind: r.kind,
    action: e.action,
    label: AUDIT_ACTIONS[e.action].label,
    person: personOf(e),
    by: byOf(e),
    client: clientOf(e, r),
    channel: channelOf(e, r),
    tool,
    code,
    subject,
    counts,
    scopes,
    fields,
    redacted,
  };
}

// --- export ------------------------------------------------------------------------------------

export const AI_ACTIVITY_CSV_COLUMNS: readonly string[] = [
  "occurredAt",
  "kind",
  "action",
  "personId",
  "personName",
  "recordedBy",
  "clientId",
  "clientName",
  "channel",
  "tool",
  "code",
  "subjectType",
  "subjectId",
  "counts",
  "scopes",
  "fields",
  "redacted",
  "eventId",
];

/** One CSV cell: quoted, and a leading formula character is neutralised. */
export function csvCell(v: string | number | boolean | null): string {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The rows as CSV (header first, CRLF line ends). */
export function aiActivityCsv(items: readonly AiActivityItem[]): string {
  const lines = [AI_ACTIVITY_CSV_COLUMNS.map(csvCell).join(",")];
  for (const i of items)
    lines.push(
      [
        i.occurredAt,
        i.kind,
        i.action,
        i.person.userId,
        i.person.name,
        `${i.by.kind}:${i.by.name}`,
        i.client?.id ?? null,
        i.client?.name ?? null,
        i.channel,
        i.tool,
        i.code,
        i.subject?.type ?? null,
        i.subject?.id ?? null,
        i.counts.map((c) => `${c.field}=${c.value}`).join(";"),
        i.scopes.join(" "),
        i.fields.join(" "),
        i.redacted,
        i.id,
      ]
        .map(csvCell)
        .join(","),
    );
  return `${lines.join("\r\n")}\r\n`;
}
