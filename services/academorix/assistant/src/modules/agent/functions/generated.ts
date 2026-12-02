import type { AiConnectorAreaScope, AiPermissionId } from "@academorix/domain";

import {
  assertConfirmed,
  canonicalArgs,
  writeKey,
  type ConfirmBinding,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "../../chat/functions/confirm-rule.function";
import { tenantArgumentPaths } from "../../ai_consent/functions/security/deputy-rules";
import {
  argumentValueLines,
  toolInputRefusal,
  toolKind,
  toolRowRefusal,
  type CatalogueRow,
  type ToolRefusal,
} from "../../ai_consent/functions/security/safety-lines";
import {
  fieldPathRefusal,
  guardModelFacts,
  pickAllowed,
  withoutHiddenCharacters,
  type FactsGuardReport,
} from "../../ai_consent/functions/security/tool-output";
import type { ApprovalPreview } from "../../chat/functions/types.function";

/*
 * Generated AI tools (ACA-2721; ADR 0054 decisions 2 to 6; AI surface plan §5): one tool per
 * action-catalogue row the safety lines allow, written by `pnpm academorix gen ai-tool-table` into
 * generated/tool-table.ts from apps/academorix/docs/src/internal/api/mcp-manifest.json. Pure: no Encore, no I/O. The transport
 * (the MCP server module, ACA-2725) binds `GeneratedInvoke` to the owning endpoint called AS the
 * signed-in person, and reads the gate with generated-gate.ts.
 *
 * What holds, each enforced here and tested (generated.test.ts, security/generated-tools.test.ts):
 *
 * - Threat SL: only an L0-L1 read or a write behind the person's approval is a tool. L3 and L4,
 *   any sensitive row, the never-tool services (medical, safeguarding and the rest of care/safety,
 *   documents and signatures, messaging, marketing, audit, identity, support, OCR) and every
 *   never-pattern (payroll and bank, exports, pickup, consents, message sends, deletes, secrets)
 *   are refused by `toolRowRefusal`, again on every use (`generatedToolRefusal`), whatever the
 *   table says. A tool on by default, an output field that crosses a line (judged by its path:
 *   a bare `name` under `taggedAthletes` or at the top of a visitor's answer is a person's, a
 *   `pickupList` is on a never line), an argument naming a tenant, an argument whose name crosses
 *   a line (a consent, a pickup person, a medical or custody note, a document) or whose keys the
 *   model would pick (an open map, an untyped value) (`argument_line`, every key sent is checked
 *   again at call time), or a write that reaches people outside the app with text the model
 *   writes (`channelWriteRefusal`) is refused the same way (`toolInputRefusal`).
 * - Never for an athlete under 18 or a role that gets no AI (medical, safeguarding).
 * - Off unless switched on: the flag `ai.tools.generated` (off in production) AND the academy's
 *   own list `ai.tools.generated.on` (empty by default), then the person's iam permissions, the
 *   connector grant's scopes (an outside assistant) and their AI permissions (`ai.permissions`).
 * - Threat TI: the academy and scope come from the session or grant only. Any argument naming a
 *   tenant, academy, organisation or scope, at any depth, is refused; so is any argument the tool
 *   does not declare, and the invoke never receives a tenant.
 * - Threats EX and PI: the model reads only the tool's output allow-list (`pickAllowed`), then the
 *   last gate (`guardModelFacts`: no free text, no hidden characters, pages of 50 rows). No tool
 *   names a person, so a child with no AI consent is only ever counted.
 * - Threats SA and RP: a write first returns the server-built preview; it runs only with a
 *   `ConfirmedWrite` (made by `consumeConfirmation` from a single-use, unexpired token bound to
 *   exactly these arguments and, outside chat, a press from a control the model can't operate),
 *   and calls the endpoint with an Idempotency-Key derived from that token, so a replay runs once.
 */

/** The flag that switches generated tools on (packages/academorix/api/src/core/flags.ts). */
export const GENERATED_TOOLS_FLAG = "ai.tools.generated";

/** The JSON Schema subset a generated tool's input uses (draft 2020-12, as the manifest writes it). */
export interface JsonSchemaNode {
  type?: string | readonly string[];
  enum?: readonly unknown[];
  const?: unknown;
  properties?: Readonly<Record<string, JsonSchemaNode>>;
  required?: readonly string[];
  items?: JsonSchemaNode;
  additionalProperties?: boolean | JsonSchemaNode;
  anyOf?: readonly JsonSchemaNode[];
  oneOf?: readonly JsonSchemaNode[];
  allOf?: readonly JsonSchemaNode[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  format?: string;
  description?: string;
  title?: string;
}

/** The MCP annotations of a tool (derived by the manifest, never written by hand). */
export interface GeneratedToolHints {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/** One generated tool, as generated/tool-table.ts holds it. */
export interface GeneratedToolSpec {
  /** The tool's name (`attendance_todays_sessions`). */
  name: string;
  /** The catalogue key `<service>.<endpoint>`. */
  key: string;
  /** The declaring file (`services/<area>/<service>/…`), for the safety lines' service check. */
  source: string;
  kind: "read" | "approved_act";
  write: boolean;
  risk: string;
  riskSource: string;
  /** The listing permission (the manifest's `permission`); `member` = any signed-in member. */
  permission: string;
  /** Every iam permission the handler checks; the caller must hold each one to be offered it. */
  permissions: readonly string[];
  actors: readonly string[];
  description: string;
  input: JsonSchemaNode;
  /** The output allow-list: the answer's dotted leaf paths the model may read. */
  fields: readonly string[];
  effects: readonly string[];
  hints: GeneratedToolHints;
  idempotency: string;
  method: string;
  path: string;
  /** The AI permission (`ai.permissions`) the tool needs, or null when none fits (then it is offered only while that flag is off). */
  aiPermission: AiPermissionId | null;
  /** The connector area scope an outside assistant's grant needs, or null (never through a connector). */
  scope: AiConnectorAreaScope | null;
  /** Always false: every tool is off until the academy switches it on. */
  default: boolean;
}

/** Why a generated tool is not offered (or not run) for this caller. */
export type GeneratedRefusal =
  | "unknown_tool"
  | "unsafe"
  | "caller_excluded"
  | "flag_off"
  | "academy_off"
  | "policy_off"
  | "permission_missing"
  | "scope_missing"
  | "ai_permission_missing";

/** Why a spec can never be a tool, whatever any switch says. */
export type GeneratedSpecRefusal =
  | ToolRefusal
  | "not_tool_kind"
  | "kind_mismatch"
  | "on_by_default"
  | "tenant_argument"
  | "field_refused";

/** The endpoint's name of a catalogue key (`checkInVisitor` of `frontdesk.checkInVisitor`). */
export function endpointOf(key: string): string {
  return key.slice(key.indexOf(".") + 1);
}

/** The catalogue row a spec stands for, so the safety lines judge it as they judge the catalogue. */
export function specRow(spec: GeneratedToolSpec): CatalogueRow {
  return {
    key: spec.key,
    name: endpointOf(spec.key),
    source: spec.source,
    write: spec.write,
    risk: spec.risk,
    riskSource: spec.riskSource,
    sensitive: false,
    actors: spec.actors,
    endpoint: { expose: true, auth: true, path: spec.path, method: spec.method },
    tool: { name: spec.name, default: spec.default, fields: spec.fields },
  };
}

/** Every property path an input schema declares, as an object skeleton (for `tenantArgumentPaths`). */
function schemaSkeleton(s: JsonSchemaNode | undefined, depth = 0): unknown {
  if (!s || depth > 8) return 1;
  if (s.properties)
    return Object.fromEntries(
      Object.entries(s.properties).map(([k, v]) => [k, schemaSkeleton(v, depth + 1)]),
    );
  if (s.items) return [schemaSkeleton(s.items, depth + 1)];
  const alts = s.anyOf ?? s.oneOf ?? s.allOf;
  if (alts) return Object.assign({}, ...alts.map((a) => schemaSkeleton(a, depth + 1)));
  return 1;
}

/**
 * Why this spec can never be a tool, or null. Runs the catalogue's safety lines over the spec as a
 * row, plus what a table entry adds: the kind must be the one the lines give, it must be off by
 * default, no argument may name a tenant or scope, no argument may cross a line by its name
 * (`argument_line`: `consents`, `canPickUp`, `medicalNotes`, `custodyNote` …), a write that reaches
 * people outside the app may take no free text (`channel_text`), and no allow-listed field may cross a line where it
 * sits (`fieldPathRefusal`). The service's special fields (apps/academorix/docs/src/internal/privacy/field-classes.json) and a
 * handler that reaches Messages are applied by the manifest.
 */
export function generatedToolRefusal(spec: GeneratedToolSpec): GeneratedSpecRefusal | null {
  const row = specRow(spec);
  const lines = toolRowRefusal(row);
  if (lines) return lines;
  const kind = toolKind(row);
  if (kind === null) return "not_tool_kind";
  if (kind !== spec.kind) return "kind_mismatch";
  if (spec.default !== false) return "on_by_default";
  if (tenantArgumentPaths(schemaSkeleton(spec.input)).length) return "tenant_argument";
  const input = toolInputRefusal({
    write: spec.write,
    effects: spec.effects,
    input: spec.input,
  });
  if (input) return input;
  const none = { special: new Set<string>(), personal: new Set<string>() };
  const endpoint = endpointOf(spec.key);
  for (const f of spec.fields) if (fieldPathRefusal(f, none, endpoint)) return "field_refused";
  return null;
}

/** The specs of a table that can never be tools (the table check and the denylist test). */
export function unsafeSpecs(
  table: readonly GeneratedToolSpec[],
): { name: string; refusal: GeneratedSpecRefusal }[] {
  const out: { name: string; refusal: GeneratedSpecRefusal }[] = [];
  for (const spec of table) {
    const r = generatedToolRefusal(spec);
    if (r) out.push({ name: spec.name, refusal: r });
  }
  return out;
}

// --- the gate ----------------------------------------------------------------------------------

/**
 * What decides whether a generated tool is offered, read from the session on every use
 * (generated-gate.ts): never from tool input or message text.
 */
export interface GeneratedGate {
  /**
   * The caller gets no AI at all: an athlete under 18 (the minors rule) or a member whose only
   * roles get none (medical, safeguarding: role-rule.ts).
   */
  callerExcluded: boolean;
  /** `ai.tools.generated` for the session's academy. */
  flagOn: boolean;
  /** The academy's `ai.tools.generated.on` (the session's academy, never one a request names). */
  academyOn: ReadonlySet<string>;
  /**
   * The generated tools the academy's AI policy (ACA-2744) has on for the caller's roles, or null
   * while `ai.policies` is off there (no narrowing). Only ever takes away from `academyOn`.
   */
  policyOn: ReadonlySet<string> | null;
  /** Whether the caller holds an iam permission (from their AuthData). */
  holds: (permission: string) => boolean;
  /** The caller's AI permissions in force, or null while `ai.permissions` is off (no narrowing). */
  aiAllowed: ReadonlySet<AiPermissionId> | null;
  /** A connector grant's scopes in force; null when the call is not through a connector. */
  grantScopes: ReadonlySet<AiConnectorAreaScope> | null;
}

/** Whether this tool is offered to this caller, or why not. */
export function generatedToolDecision(
  spec: GeneratedToolSpec,
  gate: GeneratedGate,
): GeneratedRefusal | null {
  if (generatedToolRefusal(spec)) return "unsafe";
  if (gate.callerExcluded) return "caller_excluded";
  if (!gate.flagOn) return "flag_off";
  if (!gate.academyOn.has(spec.name)) return "academy_off";
  if (gate.policyOn !== null && !gate.policyOn.has(spec.name)) return "policy_off";
  if (!spec.permissions.every((p) => p === "member" || gate.holds(p))) return "permission_missing";
  if (gate.grantScopes !== null && (spec.scope === null || !gate.grantScopes.has(spec.scope)))
    return "scope_missing";
  if (
    gate.aiAllowed !== null &&
    (spec.aiPermission === null || !gate.aiAllowed.has(spec.aiPermission))
  )
    return "ai_permission_missing";
  return null;
}

/** The tools of a table this caller is offered (tools/list), in table order. */
export function offeredGeneratedTools(
  table: readonly GeneratedToolSpec[],
  gate: GeneratedGate,
): GeneratedToolSpec[] {
  return table.filter((spec) => generatedToolDecision(spec, gate) === null);
}

/** The tool a call names, only if this caller is offered it. */
export function findGeneratedTool(
  table: readonly GeneratedToolSpec[],
  name: unknown,
  gate: GeneratedGate,
): { spec: GeneratedToolSpec } | { refusal: GeneratedRefusal } {
  const spec = typeof name === "string" ? table.find((t) => t.name === name) : undefined;
  if (!spec) return { refusal: "unknown_tool" };
  const refusal = generatedToolDecision(spec, gate);
  return refusal ? { refusal } : { spec };
}

// --- arguments ---------------------------------------------------------------------------------

/** The largest argument object a generated tool takes (its JSON text). */
export const MAX_ARGUMENT_BYTES = 32_768;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function typeMatches(t: string, v: unknown): boolean {
  switch (t) {
    case "string":
      return typeof v === "string";
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
      return typeof v === "number" && Number.isInteger(v);
    case "boolean":
      return typeof v === "boolean";
    case "null":
      return v === null;
    case "object":
      return isPlainObject(v);
    case "array":
      return Array.isArray(v);
    default:
      return false;
  }
}

/**
 * The paths where a value breaks an input schema (empty: it fits). Strict: an object takes only the
 * properties its schema declares, unless the schema names a schema for the others.
 */
export function schemaErrors(s: JsonSchemaNode, v: unknown, path = "", depth = 0): string[] {
  const at = path || "(arguments)";
  if (depth > 16) return [`${at}: nested too deep`];
  if (s.allOf) {
    const errs = s.allOf.flatMap((x) => schemaErrors(x, v, path, depth + 1));
    if (errs.length) return errs;
  }
  const alts = s.anyOf ?? s.oneOf;
  if (alts && !alts.some((x) => schemaErrors(x, v, path, depth + 1).length === 0))
    return [`${at}: fits none of its forms`];
  if (s.type !== undefined) {
    const types = typeof s.type === "string" ? [s.type] : s.type;
    if (!types.some((t) => typeMatches(t, v))) return [`${at}: not ${types.join(" or ")}`];
  }
  if (s.enum && !s.enum.some((e) => e === v)) return [`${at}: not one of its values`];
  if (s.const !== undefined && s.const !== v) return [`${at}: not its value`];
  if (typeof v === "string") {
    if (s.minLength !== undefined && [...v].length < s.minLength) return [`${at}: too short`];
    if (s.maxLength !== undefined && [...v].length > s.maxLength) return [`${at}: too long`];
    if (s.pattern !== undefined && !new RegExp(s.pattern, "u").test(v))
      return [`${at}: not in its pattern`];
  }
  if (typeof v === "number") {
    if (s.minimum !== undefined && v < s.minimum) return [`${at}: below ${s.minimum}`];
    if (s.maximum !== undefined && v > s.maximum) return [`${at}: above ${s.maximum}`];
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) return [`${at}: too few items`];
    if (s.maxItems !== undefined && v.length > s.maxItems) return [`${at}: too many items`];
    const items = s.items;
    if (items) return v.flatMap((x, i) => schemaErrors(items, x, `${path}[${i}]`, depth + 1));
  }
  const objectTyped =
    s.type === "object" || (Array.isArray(s.type) && s.type.some((t) => t === "object"));
  if (isPlainObject(v) && (s.properties || objectTyped || s.additionalProperties)) {
    const errs: string[] = [];
    const props = s.properties ?? {};
    for (const r of s.required ?? [])
      if (!Object.hasOwn(v, r) || v[r] === undefined)
        errs.push(`${path ? `${path}.` : ""}${r}: missing`);
    for (const [k, x] of Object.entries(v)) {
      const p = path ? `${path}.${k}` : k;
      const ps = Object.hasOwn(props, k) ? props[k] : undefined;
      if (ps) errs.push(...schemaErrors(ps, x, p, depth + 1));
      else if (isPlainObject(s.additionalProperties))
        errs.push(...schemaErrors(s.additionalProperties, x, p, depth + 1));
      else errs.push(`${p}: not an argument of this tool`);
    }
    return errs;
  }
  return [];
}

/** Why a call's arguments are refused. */
export type ArgumentRefusal =
  | "tenant_argument"
  | "argument_line"
  | "not_an_object"
  | "too_large"
  | "invalid";

/**
 * The arguments, checked before anything runs: an object, at most MAX_ARGUMENT_BYTES, no key that
 * names a tenant, academy or scope at any depth (refused, never read: threat TI), no key that
 * crosses a safety line at any depth (a consent, a pickup person, a medical or custody fact, a
 * document: `argument_line`, threat SL, ACA-2721 D9; judged on the keys sent, so a key no schema
 * names is caught too), nothing the tool does not declare (an approval token in tool input is one:
 * threat SA), and every value of the declared shape.
 */
export function checkGeneratedArgs(
  spec: GeneratedToolSpec,
  args: unknown,
):
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; refusal: ArgumentRefusal; paths: string[] } {
  if (!isPlainObject(args)) return { ok: false, refusal: "not_an_object", paths: [] };
  const tenant = tenantArgumentPaths(args);
  if (tenant.length) return { ok: false, refusal: "tenant_argument", paths: tenant };
  const lines = argumentValueLines(args);
  if (lines.length)
    return {
      ok: false,
      refusal: "argument_line",
      paths: lines.map((l) => `${l.path} (${l.line})`),
    };
  if (JSON.stringify(args).length > MAX_ARGUMENT_BYTES)
    return { ok: false, refusal: "too_large", paths: [] };
  const errors = schemaErrors(spec.input, args);
  if (errors.length) return { ok: false, refusal: "invalid", paths: errors };
  return { ok: true, args };
}

// --- running -----------------------------------------------------------------------------------

/**
 * The owning endpoint, called AS the signed-in person (the transport binds their AuthData): the
 * tenant is theirs, never an argument. A write carries the Idempotency-Key derived from the
 * person's single-use approval token.
 */
export type GeneratedInvoke = (call: {
  key: string;
  method: string;
  path: string;
  args: Readonly<Record<string, unknown>>;
  idempotencyKey: string | null;
}) => Promise<unknown>;

/** What the model reads from a generated tool, and what the guard changed (paths and counts). */
export interface GeneratedOutput {
  model: unknown;
  /** Rows in the answer's lists (audited as a count, never the rows). */
  records: number;
  report: FactsGuardReport;
}

function rowCount(v: unknown): number {
  if (Array.isArray(v)) return v.length;
  if (!isPlainObject(v)) return 0;
  return Object.values(v).reduce<number>((n, x) => n + (Array.isArray(x) ? x.length : 0), 0);
}

/** An answer as the model may read it: the allow-list first, then the last gate. */
export function generatedFacts(spec: GeneratedToolSpec, answer: unknown): GeneratedOutput {
  const picked = pickAllowed(answer, spec.fields);
  const { value, report } = guardModelFacts(picked);
  return { model: value, records: rowCount(picked), report };
}

/** A refusal a transport shows the model (a code and a fixed sentence, never the arguments). */
export interface GeneratedRefused {
  refused: GeneratedRefusal | ArgumentRefusal | "not_a_read" | "not_a_write";
  message: string;
}

const REFUSAL_TEXT: Readonly<Record<GeneratedRefused["refused"], string>> = {
  unknown_tool: "There is no such tool.",
  unsafe: "This tool is not available.",
  caller_excluded: "Academorix AI is not available for this account.",
  flag_off: "This tool is not switched on.",
  academy_off: "Your academy has not switched this tool on.",
  policy_off: "Your academy's AI policy doesn't switch this tool on for your role.",
  permission_missing: "Your role doesn't allow this.",
  scope_missing: "This connection wasn't given that permission.",
  ai_permission_missing:
    "Your AI permissions don't allow this. Change them in Sidekick settings → Permissions.",
  tenant_argument:
    "This tool doesn't take that argument. The academy and scope always come from the person's sign-in, never from a tool argument.",
  argument_line:
    "This tool never writes consents, pickup people, medical or custody facts, or documents. The person changes those themselves.",
  not_an_object: "The arguments must be an object.",
  too_large: "The arguments are too large.",
  invalid: "Those arguments don't fit this tool.",
  not_a_read: "This tool changes something: it needs the person's approval first.",
  not_a_write: "This tool only reads.",
};

const refused = (r: GeneratedRefused["refused"]): GeneratedRefused => ({
  refused: r,
  message: REFUSAL_TEXT[r],
});

/** Run a read: the gate, the arguments, the endpoint as the person, then the allow-list. */
export async function runGeneratedRead(
  table: readonly GeneratedToolSpec[],
  name: unknown,
  args: unknown,
  gate: GeneratedGate,
  invoke: GeneratedInvoke,
): Promise<GeneratedOutput | GeneratedRefused> {
  const found = findGeneratedTool(table, name, gate);
  if ("refusal" in found) return refused(found.refusal);
  const { spec } = found;
  if (spec.kind !== "read") return refused("not_a_read");
  const checked = checkGeneratedArgs(spec, args);
  if (!checked.ok) return refused(checked.refusal);
  const answer = await invoke({
    key: spec.key,
    method: spec.method,
    path: spec.path,
    args: checked.args,
    idempotencyKey: null,
  });
  return generatedFacts(spec, answer);
}

/** The longest value a preview line shows. */
const PREVIEW_VALUE_CHARS = 80;

function previewValue(v: unknown): string {
  const text = typeof v === "string" ? v : JSON.stringify(v);
  const clean = withoutHiddenCharacters(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > PREVIEW_VALUE_CHARS ? `${clean.slice(0, PREVIEW_VALUE_CHARS - 1)}…` : clean;
}

/** What a pending generated write is bound to (confirm-rule.ts), and the card the person sees. */
export interface GeneratedProposal {
  preview: ApprovalPreview;
  subject: Record<string, unknown>;
  binding: ConfirmBinding;
}

/**
 * Propose a write: the gate and the arguments, then the server-built card (never written by the
 * model) and the binding a single-use confirmation is stored under. Nothing is called.
 */
export function proposeGeneratedWrite(
  table: readonly GeneratedToolSpec[],
  name: unknown,
  args: unknown,
  gate: GeneratedGate,
  channel: ConfirmChannel,
  call: { turnId?: string | null; toolCallId?: string | null } = {},
): GeneratedProposal | GeneratedRefused {
  const found = findGeneratedTool(table, name, gate);
  if ("refusal" in found) return refused(found.refusal);
  const { spec } = found;
  if (spec.kind !== "approved_act") return refused("not_a_write");
  const checked = checkGeneratedArgs(spec, args);
  if (!checked.ok) return refused(checked.refusal);
  const subject = checked.args;
  const lines = Object.keys(subject)
    .sort()
    .map((k) => `${k}: ${previewValue(subject[k])}`);
  return {
    preview: { title: spec.description, lines },
    subject,
    binding: {
      channel,
      tool: spec.name,
      args: canonicalArgs(subject),
      subject: canonicalArgs(subject),
      turnId: call.turnId ?? null,
      toolCallId: call.toolCallId ?? null,
    },
  };
}

/**
 * Run a write the person approved. `confirmed` exists only after `consumeConfirmation` took the
 * stored token (single use, unexpired, these exact arguments, a press from an accepted source
 * outside chat); `assertConfirmed` re-checks the tool and the arguments inside the write, so a
 * confirmation for anything else throws before the endpoint is called. The gate is read again: a
 * switch turned off since the preview stops the write.
 */
export async function runGeneratedWrite(
  table: readonly GeneratedToolSpec[],
  name: unknown,
  confirmed: ConfirmedWrite | null | undefined,
  subject: Record<string, unknown>,
  gate: GeneratedGate,
  invoke: GeneratedInvoke,
): Promise<GeneratedOutput | GeneratedRefused> {
  const found = findGeneratedTool(table, name, gate);
  if ("refusal" in found) return refused(found.refusal);
  const { spec } = found;
  if (spec.kind !== "approved_act") return refused("not_a_write");
  const checked = checkGeneratedArgs(spec, subject);
  if (!checked.ok) return refused(checked.refusal);
  const token = assertConfirmed(confirmed, spec.name, checked.args);
  const channel = confirmed?.binding.channel ?? "mcp";
  const answer = await invoke({
    key: spec.key,
    method: spec.method,
    path: spec.path,
    args: checked.args,
    idempotencyKey: writeKey(token, channel),
  });
  return generatedFacts(spec, answer);
}
