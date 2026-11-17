import {
  aiPermissionDef,
  generatedToolAllowed,
  isActionRisk,
  isAiPermissionId,
  riskAllowsAiKind,
  type ActionRisk,
  type AiPermissionId,
} from "@academorix/domain";
import { z } from "zod";

import type { AuthData } from "../../../../lib/auth-data";
import { offered, type AgentProfile, type ToolAudience } from "../profile";
import type { ReadTool } from "../types";
import { GENERATED_TOOL_TABLE } from "./generated-table";

/*
 * Tools made from the action catalogue (platform foundations F18). OFF: the flag
 * `ai.tools.generated` is off in every environment and the table (generated-table.ts, written by
 * tools/scripts/gen-tool-table.mjs) is empty, so nothing here changes what the chat agent or the
 * MCP server offers today. The owner decided on 16 Nov 2026 to keep the hand-written tools; this
 * file is the other road, for actions that opt in, and it stays shut until the privacy review.
 *
 * A row becomes a tool definition: a name, a description for the model, an input schema built from
 * the endpoint's fields, a REQUIRED output allow-list, hints, the AI permission and the risk level.
 * It is refused (never built) when:
 *   - its risk level is above L2 or unknown (`generatedToolAllowed`, ADR 0054)
 *   - it is on the denylist (`denyReason`: medical, the care safety service, messaging, anything
 *     about pickup or safeguarding, every row the catalogue marks sensitive)
 *   - its access rule lives in a guard helper (the catalogue's `guards` list is not empty): the
 *     permission list alone would read as an open read
 *   - it is a write (a write needs the approval card and the single-use confirmation: hand-written)
 *   - it is not an endpoint for a signed-in user, or its AI permission is missing or not a read
 *
 * Tenant, scope and user never come from the model: fields named like them are stripped from the
 * model's input (`isSessionField`) and the invoker fills them from the caller's AuthData.
 * Pure apart from the injected invokers, which are empty until a tool is allowed.
 */

// ---- the table's row ----------------------------------------------------------------------------

/** The part of a JSON schema the inventory writes (tests/e2e/api/inventory.json). */
export interface JsonShape {
  type?: string | null;
  nullable?: boolean;
  enum?: readonly (string | number | boolean)[];
  items?: JsonShape;
  properties?: Readonly<Record<string, JsonShape>>;
  required?: readonly string[];
  anyOf?: readonly JsonShape[];
  ref?: string;
  truncated?: boolean;
  [more: string]: unknown;
}

export interface GeneratedToolField {
  name: string;
  wireName: string;
  in: "body" | "query" | "path" | "header";
  required: boolean;
  schema: JsonShape;
}

/** What a person may state to override the default hints (the seam for F31's `toolHints`). */
export interface ToolHints {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface GeneratedToolRow {
  /** The catalogue key, `service.endpoint`. */
  key: string;
  /** The tool's name for the model. */
  tool: string;
  service: string;
  endpoint: string;
  method: string;
  path: string;
  description: string;
  /** The IAM permissions the endpoint itself requires (the endpoint still checks them). */
  permission: readonly string[];
  /** The AI permission that lets the person switch this tool on or off (`ai.permissions`). */
  aiPermission: string;
  audiences: readonly ToolAudience[];
  risk: ActionRisk | null;
  write: boolean;
  sensitive: boolean;
  actors: readonly string[];
  /** The guard helpers the endpoint's access rule lives in (catalogue `guards`); a row with any is refused. */
  guards: readonly string[];
  source: string;
  input: readonly GeneratedToolField[];
  /** The output allow-list: dotted response paths, leaves only. The model sees nothing else. */
  output: readonly string[];
  hints?: Partial<ToolHints>;
}

// ---- the refusal rules (mirrored in tools/scripts/gen-tool-table.mjs `denyReason`) --------------

/** Whole services that hold special-category data or messages: no tool, whatever the endpoint. */
export const DENIED_SOURCE_PREFIXES = [
  "services/care/medical/",
  "services/care/safety/",
  "services/comms/messaging/",
] as const;

/** Words that put an endpoint on the denylist wherever it lives (key or path). */
export const DENIED_WORDS = /pickup|safeguard|medical|messag/i;

export interface DenyInput {
  key: string;
  source: string;
  path: string;
  sensitive: boolean;
  risk: ActionRisk | null;
  actors: readonly string[];
  write: boolean;
  /** The catalogue row's `guards`: helpers a prepare step calls to state who may use the endpoint. */
  guards: readonly string[];
}

/** Why a catalogue row may never be a generated tool, or null. The same words as the script's. */
export function denyReason(row: DenyInput): string | null {
  if (row.risk === null) return "it has no risk level";
  if (!isActionRisk(row.risk)) return `its risk level ${String(row.risk)} is unknown`;
  if (!generatedToolAllowed(row.risk))
    return `its risk level is ${row.risk}; generated tools stop at L2`;
  for (const prefix of DENIED_SOURCE_PREFIXES)
    if (row.source.startsWith(prefix))
      return `it is in ${prefix.slice(0, -1)}, which holds special-category data or messages`;
  if (DENIED_WORDS.test(`${row.key} ${row.path}`))
    return "it is about pickup, safeguarding, medical records or messages";
  if (row.sensitive) return "the catalogue marks it sensitive";
  if (row.guards.length > 0)
    return `its access rule lives in a guard helper (${row.guards.join(", ")}) that a generated tool cannot state`;
  if (row.actors.length !== 1 || row.actors[0] !== "user")
    return "it is not an endpoint for a signed-in user";
  if (row.write) return "it is a write; writes need the approval card of a hand-written tool";
  return null;
}

/** Why a table row is refused, or null. */
export function generatedToolRefusal(row: GeneratedToolRow): string | null {
  const denied = denyReason(row);
  if (denied) return denied;
  if (row.description.trim().length < 20) return "its description is missing or too short";
  if (row.output.length === 0) return "it has no output allow-list";
  if (!isAiPermissionId(row.aiPermission)) return "its AI permission is not a known permission";
  const def = aiPermissionDef(row.aiPermission);
  if (def.kind !== "read") return "its AI permission is not a read permission";
  if (row.risk === null || !riskAllowsAiKind(row.risk, def.kind))
    return "its risk level is above what a read may touch";
  return null;
}

// ---- hints (the seam for F31's toolHints: nothing is copied here) -------------------------------

export type ToolHintsFn = (row: Pick<GeneratedToolRow, "write" | "method">) => ToolHints;

/** The plain default: a read changes nothing, repeats safely and touches no outside system. */
export const defaultHints: ToolHintsFn = (row) => ({
  readOnlyHint: !row.write,
  destructiveHint: false,
  idempotentHint: !row.write,
  openWorldHint: false,
});

// ---- the input schema ---------------------------------------------------------------------------

/** Fields the session decides, never the model (rule 1): tenant, scope, user. */
export const isSessionField = (name: string): boolean =>
  /^(tenant|user|actor|scope|account)(_?(id|path|ids))?$/i.test(name);

/** The longest string or list the model may send for one field. */
export const MODEL_STRING_MAX = 500;
export const MODEL_LIST_MAX = 50;

const literal = (v: string | number | boolean) => z.literal(v);

function zodOf(s: JsonShape): z.ZodType {
  let t: z.ZodType;
  if (s.enum && s.enum.length > 0) {
    const lits = s.enum.map(literal);
    t = lits.length === 1 ? lits[0]! : z.union(lits as unknown as [z.ZodType, z.ZodType]);
  } else if (s.anyOf && s.anyOf.length > 1) {
    t = z.union(s.anyOf.map(zodOf) as unknown as [z.ZodType, z.ZodType]);
  } else if (s.anyOf && s.anyOf.length === 1) {
    t = zodOf(s.anyOf[0]!);
  } else if (s.ref || s.truncated || s.type === "any" || s.type == null) {
    t = z.unknown();
  } else if (s.type === "string") {
    t = z.string().max(MODEL_STRING_MAX);
  } else if (s.type === "number" || s.type === "integer") {
    t = z.number().finite();
  } else if (s.type === "boolean") {
    t = z.boolean();
  } else if (s.type === "array") {
    t = z.array(s.items ? zodOf(s.items) : z.unknown()).max(MODEL_LIST_MAX);
  } else if (s.type === "object") {
    if (s.properties) {
      const need = new Set(s.required ?? []);
      const shape: Record<string, z.ZodType> = {};
      for (const [k, v] of Object.entries(s.properties))
        shape[k] = need.has(k) ? zodOf(v) : zodOf(v).optional();
      t = z.object(shape).strict();
    } else {
      t = z.record(z.string(), z.unknown());
    }
  } else {
    t = z.unknown();
  }
  return s.nullable ? t.nullable() : t;
}

/** The fields the model may write: the table's fields minus headers and session fields. */
export const modelFields = (row: Pick<GeneratedToolRow, "input">): GeneratedToolField[] =>
  row.input.filter((f) => f.in !== "header" && !isSessionField(f.name));

/** The input the model writes, validated before anything runs. Unknown keys are refused. */
export function inputSchemaOf(row: Pick<GeneratedToolRow, "input">): z.ZodType {
  const shape: Record<string, z.ZodType> = {};
  for (const f of modelFields(row)) {
    const t = zodOf(f.schema);
    shape[f.name] = f.required ? t : t.optional();
  }
  return z.object(shape).strict();
}

/** The same input as a JSON schema (the MCP manifest wants it). */
export function inputJsonSchemaOf(row: Pick<GeneratedToolRow, "input">) {
  const fields = modelFields(row);
  return {
    type: "object" as const,
    properties: Object.fromEntries(fields.map((f) => [f.name, f.schema])),
    required: fields.filter((f) => f.required).map((f) => f.name),
    additionalProperties: false as const,
  };
}

// ---- the output allow-list ----------------------------------------------------------------------

type Tree = Map<string, Tree | true>;

function treeOf(paths: readonly string[]): Tree {
  const root: Tree = new Map();
  for (const p of paths) {
    const segs = p.split(".");
    let at = root;
    segs.forEach((seg, i) => {
      if (i === segs.length - 1) {
        at.set(seg, true);
        return;
      }
      const next = at.get(seg);
      if (next instanceof Map) at = next;
      else {
        const fresh: Tree = new Map();
        at.set(seg, fresh);
        at = fresh;
      }
    });
  }
  return root;
}

const DROP = Symbol("drop");

function pick(v: unknown, tree: Tree): unknown {
  if (Array.isArray(v)) return v.map((x) => pick(x, tree)).filter((x) => x !== DROP);
  if (v === null || typeof v !== "object") return DROP;
  const out: Record<string, unknown> = {};
  for (const [k, sub] of tree) {
    if (!(k in (v as object))) continue;
    const value = (v as Record<string, unknown>)[k];
    if (sub === true) {
      out[k] = value;
      continue;
    }
    const inner = pick(value, sub);
    if (inner !== DROP) out[k] = inner;
  }
  return out;
}

/**
 * Keep only the allow-listed paths of a response. Dotted paths step through lists. A name that is
 * not listed is dropped, and so is a whole object whose parent only listed some of its fields.
 * An empty allow-list keeps nothing.
 */
export function pickAllowed(value: unknown, allow: readonly string[]): unknown {
  if (allow.length === 0) return {};
  const out = pick(value, treeOf(allow));
  return out === DROP ? {} : out;
}

/** Allow-list entries whose last segment is one of the given sensitive names. */
export function sensitiveEntries(
  allow: readonly string[],
  sensitiveNames: ReadonlySet<string>,
): string[] {
  return allow.filter((p) => sensitiveNames.has(p.split(".").pop()!));
}

// ---- a row becomes a definition, then a tool ----------------------------------------------------

export interface GeneratedToolDefinition {
  name: string;
  description: string;
  input: z.ZodType;
  output: readonly string[];
  hints: ToolHints;
  /** The IAM permissions the endpoint requires. */
  permission: readonly string[];
  aiPermission: AiPermissionId;
  risk: ActionRisk;
}

/** A refused row: thrown by `toolDefinition`, never shown to a person. */
export class GeneratedToolRefused extends Error {
  constructor(
    readonly key: string,
    readonly reason: string,
  ) {
    super(`${key} cannot be a generated tool: ${reason}.`);
  }
}

/** Turn a row into a definition, or throw `GeneratedToolRefused`. */
export function toolDefinition(
  row: GeneratedToolRow,
  hints: ToolHintsFn = defaultHints,
): GeneratedToolDefinition {
  const why = generatedToolRefusal(row);
  if (why) throw new GeneratedToolRefused(row.key, why);
  return {
    name: row.tool,
    description: row.description.trim(),
    input: inputSchemaOf(row),
    output: [...row.output],
    hints: { ...hints(row), ...row.hints },
    permission: [...row.permission],
    aiPermission: row.aiPermission as AiPermissionId,
    risk: row.risk as ActionRisk,
  };
}

type Caller = AuthData & { tenantID: string; userID: string };

/**
 * Calls the endpoint as the caller. It fills tenant, scope and user from the caller's AuthData and
 * the model's checked input for the rest. Empty until a tool is allowed: a row with no invoker is
 * not offered.
 */
export type GeneratedInvoker = (
  caller: Caller,
  input: Record<string, unknown>,
  row: GeneratedToolRow,
) => Promise<unknown>;

export const GENERATED_INVOKERS: Readonly<Record<string, GeneratedInvoker>> = {};

/** The chat agent's read tool for one row. The model sees only the allow-listed fields. */
export function generatedReadTool(
  row: GeneratedToolRow,
  caller: Caller,
  invoke: GeneratedInvoker,
  hints: ToolHintsFn = defaultHints,
): ReadTool {
  const def = toolDefinition(row, hints);
  return {
    kind: "read",
    name: def.name,
    description: def.description,
    audiences: row.audiences,
    input: def.input,
    async run(input) {
      const checked = def.input.parse(input) as Record<string, unknown>;
      const answer = await invoke(caller, checked, row);
      const model = pickAllowed(answer, def.output);
      return {
        model,
        raw: model,
        records: Array.isArray(model) ? model.length : 1,
      };
    },
  };
}

export interface GeneratedToolsInput {
  /** `ai.tools.generated` for the caller's academy. Off: nothing is offered. */
  on: boolean;
  /** The caller's AI permissions (null while `ai.permissions` is off). */
  allowed?: ReadonlySet<AiPermissionId> | null;
  table?: readonly GeneratedToolRow[];
  invokers?: Readonly<Record<string, GeneratedInvoker>>;
  hints?: ToolHintsFn;
}

/**
 * The generated tools this caller is offered. Off, or an empty table: none. A refused row, a row
 * with no invoker, a row for another audience and a row the person's AI permissions turned off are
 * left out; the list only ever narrows.
 */
export function generatedToolsFor(
  caller: Caller,
  profile: AgentProfile,
  i: GeneratedToolsInput,
): ReadTool[] {
  if (!i.on) return [];
  const table = i.table ?? GENERATED_TOOL_TABLE;
  const invokers = i.invokers ?? GENERATED_INVOKERS;
  const out: ReadTool[] = [];
  for (const row of table) {
    const invoke = invokers[row.key];
    if (!invoke || generatedToolRefusal(row)) continue;
    if (!offered(profile, row.audiences)) continue;
    if (i.allowed && !i.allowed.has(row.aiPermission as AiPermissionId)) continue;
    out.push(generatedReadTool(row, caller, invoke, i.hints));
  }
  return out;
}

/** One entry of an MCP `tools/list` answer. */
export interface GeneratedMcpTool {
  name: string;
  description: string;
  inputSchema: ReturnType<typeof inputJsonSchemaOf>;
  annotations: ToolHints;
}

/**
 * The MCP manifest of the generated tools: `[]` while the flag is off. The billing MCP server does
 * not call this yet (its list stays MCP_TOOLS: owner item S6 decides which outside tools exist);
 * it is here so a later switch is one line and the shape is already tested.
 */
export function generatedMcpTools(
  on: boolean,
  table: readonly GeneratedToolRow[] = GENERATED_TOOL_TABLE,
  hints: ToolHintsFn = defaultHints,
): GeneratedMcpTool[] {
  if (!on) return [];
  return table
    .filter((row) => !generatedToolRefusal(row))
    .map((row) => {
      const def = toolDefinition(row, hints);
      return {
        name: def.name,
        description: def.description,
        inputSchema: inputJsonSchemaOf(row),
        annotations: def.hints,
      };
    });
}

/** The flag that turns the table on. Off in every environment (flags.ts). */
export const GENERATED_TOOLS_FLAG = "ai.tools.generated";
