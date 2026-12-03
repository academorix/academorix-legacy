#!/usr/bin/env node
// The MCP manifest (ACA-2719; ADR 0050, ADR 0054) -> apps/academorix/docs/src/internal/api/mcp-manifest.json
//
//   pnpm academorix gen mcp-manifest            write it (refuses when a declared or hand tool is on the denylist)
//   pnpm academorix gen mcp-manifest --check      fail if the committed file is stale, or any of its rows is refused
//   pnpm academorix gen mcp-manifest --report   print the summary and the refusals (fails like a write would)
//
// One row per action-catalogue row (apps/academorix/docs/src/internal/api/actions.json) that may become an AI tool, plus one
// `hand` row per hand-written MCP tool (MCP_TOOLS in
// services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts). The file copies the shape of Stackra's
// `StackraManifest` (`member`, `package`, `version`, `actions[]` with
// `key`, `kind`, `module`, `class`, `permission`, `risk`, `actors`, `description`, `input`,
// `effects`, `tool { name, default, hints }`), so a later move to Stackra's `toolTable` /
// `filterTools` is mechanical. Nothing here imports Stackra (ADR 0050: rebuild the idea, depend on
// nothing); the hint rule and the effect tags are copied from Stackra's gen (ADR 0099 there).
//
// Which rows: a catalogue row is written only when the safety lines let it be a tool
// (`toolRowRefusal` in services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts, the denylist ACA-2721's
// test runs over the whole catalogue) and it is a read at L0-L1 or a write that waits for the
// person's approval (`toolKind`). A refused row is left out and counted under its refusal code. A
// row whose declaration asks for a tool (`meta.tool`) but is refused, and a hand tool that is
// refused, stop the generation: the denylist is applied when the file is written, not only later.
//
// Every row is eligible, never on: `tool.default` is always false, each tool stays off per academy
// until an admin turns it on by role (ADR 0054 decision 2; flag `ai.tools.generated`, off), and a
// write still runs only after the person approves it. Nothing reads this file at runtime yet.
//
// A row's fields:
//   key           the catalogue key `<service>.<endpoint>`, or `assistant.mcp.<tool>` for a hand row
//   kind          `query` (a read) or `action` (a write); `source` is `generated` or `hand`
//   permission    the listing key: the row's only permission, the one of several whose level gives
//                 the row its risk, or `member`; `permissions` has every key the handler checks
//                 (a hand row names its AI permission, MCP_TOOL_PERMISSION). The endpoint still
//                 checks its own permissions on every call.
//   risk          L0-L2 (`riskSource`: permission or declared; never unknown, which is refused)
//   description   the declaration's `meta.tool.description`, else its doc, else the handler's
//                 JSDoc, else one derived from the name (`descriptionSource` says which)
//   input         JSON Schema (draft 2020-12): from the `meta.input` zod export when the
//                 declaration names one (`inputSource: "zod"`), else from the wire fields of the
//                 API inventory (`"wire"`); a hand row's is its own `inputSchema` (`"hand"`)
//   effects       Stackra's effect tags, declared (`meta.effects`) or derived from the row
//   tool.hints    derived, never written by hand: readOnlyHint (a query at L0-L1), destructiveHint
//                 (L4 or `irreversible`), idempotentHint (a query, or an Idempotency-Key the
//                 endpoint requires), openWorldHint (`external_communication`)
//   tool.fields   the output allow-list (ACA-2721): the dotted leaf paths of the answer the model
//                 may read (`sessions[].id`), derived from the endpoint's answer schema by
//                 `outputAllowList` (services/academorix/assistant/src/modules/ai_consent/functions/security/tool-output.ts): no
//                 special, secret or personal field, no person's name, contact, free text, secret,
//                 link, picture or health word, nothing on a never line (`pickupList`), and a bare
//                 `name` / `title` only on a thing staff label (`teams[].name`, never a visitor's
//                 `name` or `taggedAthletes[].name`; a report's `groups[].label` is left out),
//                 no cell no key names (`table.rows[][]`), nothing the schema can't show. A
//                 declaration's own `tool.fields` may only narrow it (`outputSource` says which).
//
// A write whose own handler reaches the Messages service (lib/messaging-facts.mjs, read from the
// handler's call graph, not the file's imports; a handler it can't read to the end counts as a
// send) is refused as `message_send`, and a write that reaches people outside the app (`external_communication`) and
// takes free text the model would write (a note, body, subject, message, title …) as
// `channel_text` (`channelWriteRefusal`, security/safety-lines.ts): message sends and bodies are
// never tools or channel content.
//
// A row with an input argument whose name crosses a line, at any depth (`consents`,
// `marketingConsent`, `canPickUp`, `medicalNotes`, `custodyNote`, `documents`, a `csv` …:
// `argumentLines`, security/safety-lines.ts), is refused as `argument_line`: an approved act still
// writes what the model chose, so consents, pickup people and medical facts are never its to write.
//
// A row whose arguments name a tenant, an academy or a scope (`scopeId`, `scopePath`, `academy` …,
// the deputy rule `tenantArgumentPaths`) is refused as `tenant_argument`: the academy and scope
// always come from the person's sign-in (AGENTS.md rule 10), so such a row can never be a tool.
//
// A row on the generator's own deny list (TOOL_DENYLIST, ACA-3041) is refused under the code its
// entry names: the payroll and staff-file writes, a write that reaches families in the same step,
// an upload of child footage with no consent check, a status read that can reveal a care file.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tenantArgumentPaths } from "../../../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules.ts";
import {
  argumentLines,
  channelWriteRefusal,
  rowService,
  toolInputRefusal,
  toolKind,
  toolRowRefusal,
} from "../../../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts";
import { CATALOGUE_PATH, parseRiskTable } from "../api/action-catalogue.script.mjs";
import {
  declaredIndex,
  readDeclarations,
} from "../../api/functions/declaration-facts.function.mjs";
import { loadTypeScript } from "../../api/functions/handler-facts.function.mjs";
import { createMessagingReader } from "../../structure/functions/messaging-facts.mjs";

// tool-output.ts imports its sibling (safety-lines) without an extension, as the services do:
// register the resolver first (ts-resolve.mjs), then load it.
await import("../structure/ts-resolve.script.mjs");
const { fieldPathRefusal, outputAllowList } =
  await import("../../../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/tool-output.ts");

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

export const MANIFEST_PATH = "apps/academorix/docs/src/internal/api/mcp-manifest.json";
export const INVENTORY_PATH = "apps/e2e/src/__tests__/api/inventory.json";
export const FIELD_CLASSES_PATH = "apps/academorix/docs/src/internal/privacy/field-classes.json";
export const HAND_TOOLS_FILE =
  "services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts";
/** The package the manifest describes (Stackra's `package` / `version`). */
export const PACKAGE_FILE = "services/package.json";
export const MEMBER = "academorix";
export const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
/** Stackra's closed set of effect tags (its EFFECT_TAGS, ADR 0099 decision 2 and ADR 0360 decision 10). */
export const EFFECT_TAGS = Object.freeze([
  "financial",
  "security",
  "pii",
  "external_communication",
  "irreversible",
  "bulk",
]);
/** The longest description a row carries (the model reads every one in tools/list). */
export const MAX_DESCRIPTION = 300;
/** A doc shorter than this says too little (a bare permission name); the row's derived one is used. */
export const MIN_DESCRIPTION = 24;
const NOTE =
  "Generated by packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs from apps/academorix/docs/src/internal/api/actions.json - do not edit. `pnpm academorix gen mcp-manifest` rewrites it. Every row is eligible, never on (tool.default false; flag ai.tools.generated off).";
/** Where a wire field becomes a tool argument; headers (Idempotency-Key) are the server's to send. */
const INPUT_PLACES = new Set(["path", "query", "body"]);

/**
 * Catalogue rows that are never tools, whatever the other lines say (ACA-3041, CTO rulings of 2 Dec;
 * ADR 0054 / ACA-2713 safety lines). Each names the refusal it is counted under and why. A row
 * here is left out of the manifest, a declaration that asks for it as a tool stops the generation,
 * and `refusedRows` / the tool table refuse it if it is added by hand.
 *
 * The handler-level `message_send` read (lib/messaging-facts.mjs) sees only the Messages service;
 * a write that reaches families another way in the same step is listed here as `message_send` too.
 */
export const TOOL_DENYLIST = Object.freeze({
  // The payroll and staff-file area is never a tool (expenses with receipts, staff achievements).
  "finance.submitExpense": {
    refusal: "deny_list",
    why: "payroll and staff-file area (an expense claim with its receipt): never a tool",
  },
  "finance.saveStaffAchievement": {
    refusal: "deny_list",
    why: "payroll and staff-file area (a staff member's file): never a tool",
  },
  // Sends the reminder to every pending family in the same step (session-changed `rsvp_reminder`
  // to notifications); it comes back only if the send becomes a separate step the person approves.
  "scheduling.chaseRsvps": {
    refusal: "message_send",
    why: "sends RSVP reminders to families in the same step, not as a separately approved send",
  },
  // Opens a direct upload for a clip with no consent check in its handler: child footage.
  "community.requestClipUpload": {
    refusal: "deny_list",
    why: "opens an upload of footage that can show children, with no consent check in its handler",
  },
  // Answers for any file the caller may read: care, medical and documents slots included.
  "files.fileStatus": {
    refusal: "deny_list",
    why: "can reveal a care, medical or documents file slot (documents are never tools)",
  },
});

/** The deny-list refusal of a catalogue key, or null. */
export function denyListRefusal(key) {
  return Object.hasOwn(TOOL_DENYLIST, key) ? TOOL_DENYLIST[key].refusal : null;
}

/**
 * The hand-written MCP tools (MCP_TOOLS in services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts, where
 * ACA-2725 moved them from mcp.ts): what their source can't say. Their name, description, input
 * schema and annotations are read from that file; every tool there must have an entry here and
 * every entry a tool there, or the generation stops.
 *   kind         query (reads) or action (writes behind the in-app approval, threat SA)
 *   risk         the level the tool works at for the signed-in person: their own family's
 *                billing reads are L1, a booking or a cancel of their own child's session L2
 *                (scheduling.bookSession / cancelSessionBooking are L2 in the catalogue too)
 *   effects      Stackra effect tags
 *   idempotency  how a repeat is kept from running twice: the writes go through the endpoint's
 *                required Idempotency-Key, after a single-use confirmation token
 *   calls        the catalogue rows it calls as the person (each must exist and none may be on
 *                the denylist for what it is: a service, a sensitive row or a never-pattern)
 */
export const HAND_TOOLS = Object.freeze({
  child_balances: {
    kind: "query",
    risk: "L1",
    effects: ["financial", "pii"],
    idempotency: "none",
    calls: ["commerce.myEntitlements"],
  },
  explain_charges: {
    kind: "query",
    risk: "L1",
    effects: ["financial", "pii"],
    idempotency: "none",
    calls: ["commerce.myEntitlements", "commerce.myInvoices", "people.family"],
  },
  booking_quote: {
    kind: "query",
    risk: "L1",
    effects: ["financial"],
    idempotency: "none",
    calls: ["scheduling.sessionBookingQuote"],
  },
  book_session: {
    kind: "action",
    risk: "L2",
    effects: ["financial"],
    idempotency: "required",
    calls: ["scheduling.bookSession", "scheduling.sessionBookingQuote"],
  },
  cancel_booking: {
    kind: "action",
    risk: "L2",
    effects: ["financial", "irreversible"],
    idempotency: "required",
    calls: ["scheduling.cancelSessionBooking", "scheduling.sessionBookingAthlete"],
  },
});
/**
 * The refusals a row a hand tool calls may have: an internal endpoint (the tool calls it as the
 * person, server to server) or a risk the catalogue could not read (the hand row states its own).
 * A called row at a known L3 or L4, in a never-tool service, sensitive or matching a never-pattern
 * stops the generation: a hand tool can't wrap what the safety lines refuse.
 */
const CALL_REFUSALS_ALLOWED = new Set(["not_member_endpoint", "risk_unread"]);

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- hints and effects ---------------------------------------------------------------------

/**
 * The MCP annotations of one tool, derived (Stackra's `toolHints`). An action at L1 still writes:
 * its readOnlyHint is false, so no client skips the approval.
 */
export function toolHints({ kind, risk, effects, idempotency }) {
  return {
    readOnlyHint: kind === "query" && (risk === "L0" || risk === "L1"),
    destructiveHint: risk === "L4" || effects.includes("irreversible"),
    // A client may retry an idempotent tool by itself: only a key the endpoint requires makes that safe.
    idempotentHint: kind === "query" || idempotency === "required" || idempotency === "derived",
    openWorldHint: effects.includes("external_communication"),
  };
}

/** Names that are personal wherever they appear in an answer (a bare `name` is a team's as often as a person's). */
export const PII_NAMES = new Set([
  "firstName",
  "lastName",
  "fullName",
  "displayName",
  "preferredName",
  "athleteName",
  "guardianName",
  "payerName",
  "coachName",
  "memberName",
  "personName",
  "email",
  "phone",
  "phoneNumber",
  "mobile",
  "dob",
  "dateOfBirth",
  "birthDate",
  "address",
]);

const FINANCIAL =
  /invoice|payment|refund|charge|pric(e|ing)|quote|fees?\b|wallet|credit|discount|promo|subscription|billing|payout|checkout|balance/i;
const SECURITY = /\brole|roles\b|[a-z]Role|grant|permission|access|token|mfa|sso|passkey|2fa/;
const EXTERNAL = /invite|notif(y|ication)|email|remind|send|publish/i;
const IRREVERSIBLE = /cancel|void|revoke|withdraw|reject|archive|remove|finali[sz]e|refund/i;
const BULK = /bulk|batch|import|many|mass/i;

/** Every property name an inventory response schema holds (nested objects and arrays too). */
export function outputFieldNames(schema, out = new Set(), depth = 0) {
  if (!isObject(schema) || depth > 8) return out;
  if (isObject(schema.properties))
    for (const [name, value] of Object.entries(schema.properties)) {
      out.add(name);
      outputFieldNames(value, out, depth + 1);
    }
  if (schema.items) outputFieldNames(schema.items, out, depth + 1);
  for (const k of ["anyOf", "oneOf", "allOf"])
    if (Array.isArray(schema[k])) for (const s of schema[k]) outputFieldNames(s, out, depth + 1);
  return out;
}

/** The argument names of a row (its wire fields, nested body objects too). */
export function inputFieldNames(fields = []) {
  const out = new Set();
  for (const f of fields)
    if (INPUT_PLACES.has(f.in) && typeof f.name === "string") {
      out.add(f.name);
      outputFieldNames(f.schema, out, 1);
    }
  return out;
}

/**
 * A row's effect tags. Pure. `declared` is the declaration's `meta.effects` (already checked
 * against EFFECT_TAGS); `personal` the field names its service classes personal, special or
 * secret (apps/academorix/docs/src/internal/privacy/field-classes.json); `outputs` the property names of its answer and
 * `inputs` those of its arguments.
 *   financial               a money service, a money word in its key or path, or an amount in
 *                           integer minor units (`…Minor`) among its arguments or answer
 *   security                roles, grants, permissions, access, tokens, sign-in factors
 *   pii                     its answer names a personal field
 *   external_communication  a write that invites, notifies, emails, reminds, sends or publishes
 *   irreversible            a write that cancels, voids, revokes, withdraws, rejects, archives,
 *                           removes, finalises or refunds
 *   bulk                    a write over many records at once
 */
/**
 * The money services: development's `money/*` (commerce, finance), at their Window B homes too (`pay/commerce`,
 * `pay/finance`; ACA-2958 wb3: on Window B's paths no row read as a money service, so five actions lost "financial").
 * `pay/wallet` was `platform/wallet` on development, not a money service, and stays out.
 */
const MONEY_SERVICES = new Set(["money/commerce", "money/finance", "pay/commerce", "pay/finance"]);

export function deriveEffects({
  row,
  declared = [],
  personal = new Set(),
  outputs = new Set(),
  inputs = new Set(),
}) {
  const words = `${row.key} ${row.endpoint?.path ?? ""}`;
  const tags = new Set(declared);
  const minor = [...inputs, ...outputs].some((f) => /[a-z]Minor$/.test(f));
  if (MONEY_SERVICES.has(rowService(row)) || FINANCIAL.test(words) || minor) tags.add("financial");
  if (SECURITY.test(words)) tags.add("security");
  if ([...outputs].some((f) => personal.has(f) || PII_NAMES.has(f))) tags.add("pii");
  if (row.write === true) {
    if (EXTERNAL.test(words)) tags.add("external_communication");
    if (IRREVERSIBLE.test(words)) tags.add("irreversible");
    if (BULK.test(words)) tags.add("bulk");
  }
  return EFFECT_TAGS.filter((t) => tags.has(t));
}

/** The tags of `meta.effects` that are not Stackra effect tags (refused as effect_unknown). */
export function unknownEffects(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return [String(list)];
  return list.filter((t) => typeof t !== "string" || !EFFECT_TAGS.includes(t)).map(String);
}

// ---- input schemas ---------------------------------------------------------------------------

/** JSON Schema keys kept from an inventory schema (anything else is the inventory's own note). */
const KEPT = new Set(["type", "enum", "description", "title", "format", "minimum", "maximum"]);
const WIRE_TYPES = new Set(["string", "number", "integer", "boolean", "object", "array", "null"]);

/**
 * One inventory field schema (OpenAPI-like: `nullable`, `constraints`, a truncated `ref`) as JSON
 * Schema draft 2020-12. Pure.
 */
export function wireSchema(s) {
  if (!isObject(s)) return {};
  const out = {};
  if (s.ref !== undefined && s.truncated === true) out.title = String(s.ref);
  for (const [k, v] of Object.entries(s)) {
    if (k === "type") {
      if (typeof v === "string" && WIRE_TYPES.has(v)) out.type = v;
    } else if (KEPT.has(k)) out[k] = structuredClone(v);
    else if (k === "properties" && isObject(v) && s.truncated !== true)
      out.properties = Object.fromEntries(Object.entries(v).map(([p, ps]) => [p, wireSchema(ps)]));
    else if (k === "required" && Array.isArray(v) && s.truncated !== true)
      out.required = v.filter((x) => typeof x === "string");
    else if (k === "items") out.items = wireSchema(v);
    else if (k === "additionalProperties")
      out.additionalProperties = typeof v === "boolean" ? v : wireSchema(v);
    else if ((k === "anyOf" || k === "oneOf" || k === "allOf") && Array.isArray(v))
      out[k] = v.map(wireSchema);
    else if (k === "constraints" && isObject(v)) {
      if (v.MaxLen !== undefined && Number.isFinite(Number(v.MaxLen)))
        out.maxLength = Number(v.MaxLen);
      if (v.MinLen !== undefined && Number.isFinite(Number(v.MinLen)))
        out.minLength = Number(v.MinLen);
      if (v.IsEmail !== undefined) out.format = "email";
    }
  }
  if (s.nullable !== true || out.type === "null") return out;
  if (typeof out.type === "string") {
    out.type = [out.type, "null"];
    if (Array.isArray(out.enum) && !out.enum.includes(null)) out.enum = [...out.enum, null];
    return out;
  }
  return Object.keys(out).length ? { anyOf: [out, { type: "null" }] } : out;
}

/** A tool's arguments from the inventory's wire fields: path, query and body, by their TS name. */
export function wireInputSchema(fields = []) {
  const properties = {};
  const required = [];
  for (const f of fields) {
    if (!INPUT_PLACES.has(f.in) || typeof f.name !== "string") continue;
    properties[f.name] = wireSchema(f.schema);
    if (f.required === true) required.push(f.name);
  }
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}

/**
 * The JSON Schema a `meta.input` zod schema converts to, made a tool's argument object: no
 * `$schema` of its own (the manifest names the dialect once), the path parameters the zod schema
 * leaves to the URL added as required strings, and no undeclared argument (the deputy rule refuses
 * them anyway). Pure.
 */
export function zodInputSchema(json, fields = []) {
  const out = structuredClone(json);
  delete out.$schema;
  if (out.type !== "object") return out;
  out.properties = isObject(out.properties) ? out.properties : {};
  const required = new Set(Array.isArray(out.required) ? out.required : []);
  for (const f of fields)
    if (f.in === "path" && typeof f.name === "string" && !(f.name in out.properties)) {
      out.properties[f.name] = wireSchema(f.schema);
      required.add(f.name);
    }
  if (required.size) out.required = [...required];
  if (out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
}

// ---- descriptions --------------------------------------------------------------------------

/**
 * The first paragraph of a JSDoc comment as one line of at most MAX_DESCRIPTION characters, without
 * a leading wire line or team references; null when what is left is shorter than MIN_DESCRIPTION.
 */
export function cleanDoc(text) {
  if (typeof text !== "string") return null;
  const body = text.replace(/^\/\*\*?/, "").replace(/\*\/\s*$/, "");
  const lines = body.split("\n").map((l) => l.replace(/^\s*\*\s?/, ""));
  const para = [];
  for (const line of lines) {
    if (/^\s*@/.test(line)) break;
    if (!line.trim()) {
      if (para.length) break;
      continue;
    }
    para.push(line.trim());
  }
  const s = para
    .join(" ")
    .replace(/\s+/g, " ")
    // The wire line some handlers start with ("`POST /x/:id` — …"): the row has its endpoint.
    .replace(/^`(GET|POST|PUT|PATCH|DELETE|HEAD) [^`]*`\s*(?:[—:–-]\s*)?/, "")
    // Team references the model has no use for: "(spec 058 E.13)", "(ACA-12)", "(ADR 0054)", "(2.61)".
    .replace(/\s*\((?:spec|ADR|ACA-|STA-|plan|row|item|§)[^)]*\)/gi, "")
    .replace(/\s*\(\d+\.\d+[a-z]?\)/g, "")
    .trim();
  if (s.length < MIN_DESCRIPTION) return null;
  // A JSDoc whose wire line was stripped starts mid-sentence ("release the seat …").
  const t = s.charAt(0).toUpperCase() + s.slice(1);
  if (t.length <= MAX_DESCRIPTION) return t;
  const cut = t.slice(0, MAX_DESCRIPTION);
  const end = cut.lastIndexOf(". ");
  return end >= 40 ? cut.slice(0, end + 1) : `${cut.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…`;
}

// ---- output allow-lists and tenant arguments (ACA-2721) ------------------------------------

/**
 * The argument paths of an input schema that name a tenant, an academy or a scope, at any depth
 * (the deputy rule `tenantArgumentPaths` over the schema's property names). Pure.
 */
export function tenantInputPaths(schema) {
  const skeleton = (s, depth) => {
    if (!isObject(s) || depth > 8) return 1;
    if (isObject(s.properties))
      return Object.fromEntries(
        Object.entries(s.properties).map(([k, v]) => [k, skeleton(v, depth + 1)]),
      );
    if (s.items !== undefined) return [skeleton(s.items, depth + 1)];
    for (const k of ["anyOf", "oneOf", "allOf"])
      if (Array.isArray(s[k]))
        return Object.assign({}, ...s[k].map((x) => skeleton(x, depth + 1)).filter(isObject));
    return 1;
  };
  return tenantArgumentPaths(skeleton(schema, 0));
}

/**
 * The fields of an allow-list that cross a line where they sit: `fieldPathRefusal` judges each key
 * with the place its parent gives it (`taggedAthletes[].name` is a person's, `teams[].name` a
 * label; at the top, the endpoint's name says: `checkInVisitor`'s `name` is a person's). Without
 * the siblings an answer schema would add. Pure; `classes` as `fieldClassSets`, `endpoint` the
 * endpoint's name (the catalogue row's `name`).
 */
export function refusedFields(fields, classes = EMPTY_CLASSES, endpoint = null) {
  const out = [];
  for (const f of fields) {
    const r = typeof f === "string" ? fieldPathRefusal(f, classes, endpoint) : "not_a_path";
    if (r) out.push({ field: String(f), refusal: r });
  }
  return out;
}

/** A description from the row's name, for a row nothing describes yet. */
export function derivedDescription(row, kind) {
  const words = row.name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
  const where = `${row.endpoint.method} ${row.endpoint.path}`;
  return kind === "query"
    ? `Reads ${row.service} ${words} for the signed-in member (${where}).`
    : `Proposes ${row.service} ${words} for the signed-in member; it runs only after the person approves it (${where}).`;
}

/**
 * The JSDoc above the top-level statement that holds `line` (1-based) in a TypeScript file, or
 * null. `ts` is the TypeScript module.
 */
export function docAtLine(ts, text, line) {
  const sf = ts.createSourceFile("doc.ts", text, ts.ScriptTarget.Latest, true);
  for (const stmt of sf.statements) {
    const from = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
    const to = sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
    if (line < from || line > to) continue;
    const ranges = ts.getLeadingCommentRanges(text, stmt.getFullStart()) ?? [];
    const docs = ranges.map((r) => text.slice(r.pos, r.end)).filter((c) => c.startsWith("/**"));
    return docs.length ? docs[docs.length - 1] : null;
  }
  return null;
}

// ---- hand tools ----------------------------------------------------------------------------

/**
 * Evaluate a literal expression of the hand tools file: objects (with spreads of top-level
 * constants), arrays, strings, numbers, booleans, null, `as const` / `satisfies`. Anything else
 * throws, so a hand tool the generator can't read stops the generation.
 */
function literalOf(ts, node, consts, depth = 0) {
  if (depth > 32) throw new Error("literal nested too deep");
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression?.(node) ||
    ts.isParenthesizedExpression(node)
  )
    return literalOf(ts, node.expression, consts, depth + 1);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node))
    return node.elements.map((e) => literalOf(ts, e, consts, depth + 1));
  if (ts.isIdentifier(node) && consts.has(node.text))
    return literalOf(ts, consts.get(node.text), consts, depth + 1);
  if (ts.isObjectLiteralExpression(node)) {
    const out = {};
    for (const p of node.properties) {
      if (ts.isSpreadAssignment(p)) {
        const spread = literalOf(ts, p.expression, consts, depth + 1);
        if (!isObject(spread)) throw new Error("a spread that is not an object");
        Object.assign(out, spread);
      } else if (ts.isPropertyAssignment(p)) {
        const name = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
        if (name === null) throw new Error("a computed property name");
        out[name] = literalOf(ts, p.initializer, consts, depth + 1);
      } else if (ts.isShorthandPropertyAssignment(p)) {
        out[p.name.text] = literalOf(ts, p.name, consts, depth + 1);
      } else throw new Error("a method or accessor in a literal");
    }
    return out;
  }
  throw new Error(`not a literal: ${ts.SyntaxKind[node.kind]}`);
}

/**
 * Read MCP_TOOLS and MCP_TOOL_PERMISSION out of the hand tools file as literals, never running it.
 * Returns { tools: [{ name, description, inputSchema, annotations }], permissions: { name: id } }
 * or throws with what it could not read.
 */
export function readHandTools(ts, text) {
  const sf = ts.createSourceFile("mcp.ts", text, ts.ScriptTarget.Latest, true);
  const consts = new Map();
  for (const stmt of sf.statements)
    if (ts.isVariableStatement(stmt))
      for (const d of stmt.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
  const read = (name) => {
    if (!consts.has(name)) throw new Error(`${HAND_TOOLS_FILE} has no top-level ${name}`);
    return literalOf(ts, consts.get(name), consts);
  };
  const tools = read("MCP_TOOLS");
  const permissions = read("MCP_TOOL_PERMISSION");
  if (!Array.isArray(tools)) throw new Error("MCP_TOOLS is not an array");
  if (!isObject(permissions)) throw new Error("MCP_TOOL_PERMISSION is not an object");
  for (const t of tools)
    if (!isObject(t) || typeof t.name !== "string" || typeof t.description !== "string")
      throw new Error("an MCP_TOOLS entry without a name or a description");
  return { tools, permissions };
}

// ---- the manifest --------------------------------------------------------------------------

/** service -> { special, personal } field-name sets, from apps/academorix/docs/src/internal/privacy/field-classes.json. */
export function fieldClassSets(doc) {
  const out = new Map();
  for (const [service, entry] of Object.entries(doc?.services ?? {})) {
    const special = new Set();
    const personal = new Set();
    for (const entity of Object.values(entry?.entities ?? {}))
      for (const [field, cls] of Object.entries(entity?.fields ?? {})) {
        if (cls === "special" || cls === "secret") special.add(field);
        if (cls === "special" || cls === "secret" || cls === "personal") personal.add(field);
      }
    out.set(service, { special, personal });
  }
  return out;
}

/** The listing permission of a row: its only key, the key that sets its risk, or `member`. */
export function listingPermission(permissions, risk, riskTable = {}) {
  if (!permissions.length) return "member";
  if (permissions.length === 1) return permissions[0];
  const atRisk = permissions.filter((p) => riskTable[p] === risk);
  return (atRisk.length ? atRisk : permissions)[0];
}

const EMPTY_CLASSES = { special: new Set(), personal: new Set() };

/**
 * Build the manifest. Pure: no disk, no clock. Returns { doc, errors }; a non-empty `errors`
 * means the file must not be written (each is { key, rule, message }):
 *   denylist        a declared or hand tool the safety lines refuse
 *   not-tool-kind   a declared tool that is neither a read at L0-L1 nor a write
 *   effect_unknown  `meta.effects` names a tag that is not one of EFFECT_TAGS
 *   input           a `meta.input` that could not be turned into JSON Schema
 *   hand            a hand tool that can't be described (missing entry, unknown call, …)
 *   hint            a hand tool's written annotation that disagrees with the derived hint
 *   duplicate       two rows with one tool name
 *   field_refused   a declaration's `tool.fields` names a field outside the derived allow-list
 * Inputs:
 *   catalogue     the parsed apps/academorix/docs/src/internal/api/actions.json
 *   inventory     the parsed apps/e2e/src/__tests__/api/inventory.json (wire fields and answers)
 *   declared      Map key -> declared endpoint (declaredIndex().index), may be empty
 *   fieldClasses  the parsed apps/academorix/docs/src/internal/privacy/field-classes.json
 *   riskTable     permission -> level (for the listing permission of a multi-key row)
 *   docs          (inventoryRow) => the handler's JSDoc text, or null
 *   sendsMessages (inventoryRow) => whether its own handler reaches the Messages service
 *                 (lib/messaging-facts.mjs: the handler's call graph, not the file's imports;
 *                 true when it can't be decided), asked for writes only
 *   inputs        Map key -> { schema } (converted meta.input JSON Schema) or { error }
 *   hand          { tools, permissions } from readHandTools, or { error }, or null (no hand rows)
 *   handSpecs     what the hand tools' source can't say (HAND_TOOLS)
 *   pkg           { name, version } of the package (services/package.json)
 */
export function buildManifest({
  catalogue,
  inventory,
  declared = new Map(),
  fieldClasses = {},
  riskTable = {},
  docs = () => null,
  sendsMessages = () => false,
  inputs = new Map(),
  hand = null,
  handSpecs = HAND_TOOLS,
  pkg = { name: "@academorix/backend", version: "0.0.0" },
}) {
  const errors = [];
  const fail = (key, rule, message) => errors.push({ key, rule, message });
  const wireByKey = new Map(
    (inventory?.endpoints ?? []).map((e) => [`${e.service}.${e.endpoint}`, e]),
  );
  const classes = fieldClassSets(fieldClasses);
  const byKey = new Map(catalogue.actions.map((a) => [a.key, a]));
  const refused = {};
  const outputDropped = {};
  let notToolKind = 0;
  const actions = [];

  for (const row of catalogue.actions) {
    const sets = classes.get(rowService(row)) ?? EMPTY_CLASSES;
    const decl = declared.get(row.key);
    const declaresTool =
      decl?.meta?.tool !== undefined ||
      row.tool?.description !== undefined ||
      row.tool?.fields !== undefined;
    const refusal = toolRowRefusal(row, sets.special);
    if (refusal) {
      refused[refusal] = (refused[refusal] ?? 0) + 1;
      if (declaresTool)
        fail(
          row.key,
          "denylist",
          `${row.key} declares an AI tool (meta.tool) but the safety lines refuse it: ${refusal}.`,
        );
      continue;
    }
    const denied = denyListRefusal(row.key);
    if (denied) {
      refused[denied] = (refused[denied] ?? 0) + 1;
      if (declaresTool)
        fail(
          row.key,
          "denylist",
          `${row.key} declares an AI tool but the generator's deny list refuses it: ${TOOL_DENYLIST[row.key].why}.`,
        );
      continue;
    }
    const tk = toolKind(row);
    if (tk === null) {
      notToolKind += 1;
      if (declaresTool)
        fail(
          row.key,
          "not-tool-kind",
          `${row.key} declares an AI tool but is a read at ${row.risk}: only L0-L1 reads and approved writes are tools.`,
        );
      continue;
    }
    const kind = row.write ? "action" : "query";
    const wire = wireByKey.get(row.key);
    const meta = decl?.meta ?? {};

    const badEffects = unknownEffects(meta.effects);
    if (badEffects.length)
      fail(
        row.key,
        "effect_unknown",
        `${row.key}: meta.effects names ${badEffects.join(", ")}, not one of ${EFFECT_TAGS.join(", ")}.`,
      );
    const effects = deriveEffects({
      row,
      declared: Array.isArray(meta.effects)
        ? meta.effects.filter((t) => EFFECT_TAGS.includes(t))
        : [],
      personal: sets.personal,
      outputs: outputFieldNames(wire?.response),
      inputs: inputFieldNames(wire?.fields ?? []),
    });

    let input;
    let inputSource;
    const loaded = inputs.get(row.key);
    if (meta.input !== undefined) {
      if (!loaded || loaded.error || !isObject(loaded.schema)) {
        fail(
          row.key,
          "input",
          `${row.key}: meta.input ${JSON.stringify(meta.input)} could not be read as a zod schema${loaded?.error ? ` (${loaded.error})` : ""}.`,
        );
        continue;
      }
      input = zodInputSchema(loaded.schema, wire?.fields ?? []);
      inputSource = "zod";
    } else {
      input = wireInputSchema(wire?.fields ?? []);
      inputSource = "wire";
    }
    const tenantPaths = tenantInputPaths(input);
    if (tenantPaths.length) {
      refused.tenant_argument = (refused.tenant_argument ?? 0) + 1;
      if (declaresTool)
        fail(
          row.key,
          "denylist",
          `${row.key} declares an AI tool but its arguments name a tenant or scope (${tenantPaths.join(", ")}): the academy and scope come from the sign-in.`,
        );
      continue;
    }

    const lines = argumentLines(input);
    if (lines.length) {
      refused.argument_line = (refused.argument_line ?? 0) + 1;
      if (declaresTool)
        fail(
          row.key,
          "denylist",
          `${row.key} declares an AI tool but its arguments cross a line (${lines.map((x) => `${x.path}: ${x.line}`).join(", ")}): consents, pickup, medical facts and documents are never the model's to write.`,
        );
      continue;
    }

    const channel = channelWriteRefusal({
      write: row.write,
      effects,
      input,
      sendsMessages: row.write === true && sendsMessages(wire ?? null),
    });
    if (channel) {
      refused[channel] = (refused[channel] ?? 0) + 1;
      if (declaresTool)
        fail(
          row.key,
          "denylist",
          `${row.key} declares an AI tool but it is a channel write (${channel}): message sends and bodies are never tools.`,
        );
      continue;
    }

    const allow = outputAllowList(wire?.response, sets, row.name);
    for (const [why, n] of Object.entries(allow.dropped))
      outputDropped[why] = (outputDropped[why] ?? 0) + n;
    let fields = allow.fields;
    let outputSource = "derived";
    if (Array.isArray(row.tool?.fields)) {
      const derived = new Set(allow.fields);
      const outside = row.tool.fields.filter((f) => !derived.has(f));
      if (outside.length) {
        fail(
          row.key,
          "field_refused",
          `${row.key}: tool.fields names ${outside.join(", ")}, outside its output allow-list (a refused, unknown or missing answer field).`,
        );
        continue;
      }
      fields = [...row.tool.fields].sort(byCodePoint);
      outputSource = "declared";
    }

    const fromMeta =
      typeof meta.tool?.description === "string" ? meta.tool.description : row.tool?.description;
    const declDoc = cleanDoc(decl?.doc ?? null);
    const handlerDoc = wire ? cleanDoc(docs(wire)) : null;
    const [description, descriptionSource] =
      typeof fromMeta === "string" && fromMeta.trim()
        ? [fromMeta.trim(), "meta"]
        : declDoc
          ? [declDoc, "declaration"]
          : handlerDoc
            ? [handlerDoc, "handler"]
            : [derivedDescription(row, kind), "derived"];

    actions.push({
      key: row.key,
      kind,
      source: "generated",
      module: row.service,
      class: row.name,
      permission: listingPermission(row.permission, row.risk, riskTable),
      permissions: [...row.permission],
      risk: row.risk,
      riskSource: row.riskSource,
      actors: [...row.actors],
      description,
      descriptionSource,
      input,
      inputSource,
      effects,
      idempotency: row.idempotency,
      endpoint: { method: row.endpoint.method, path: row.endpoint.path },
      tool: {
        name: row.tool.name,
        default: false,
        hints: toolHints({ kind, risk: row.risk, effects, idempotency: row.idempotency }),
        fields,
        outputSource,
      },
      toolKind: tk,
    });
  }

  if (hand?.error) fail(HAND_TOOLS_FILE, "hand", `the hand tools could not be read: ${hand.error}`);
  else if (hand) actions.push(...handRows({ hand, handSpecs, byKey, fail }));

  const names = new Map();
  for (const a of actions) {
    const other = names.get(a.tool.name);
    if (other) fail(a.key, "duplicate", `${a.key} and ${other} are both the tool ${a.tool.name}.`);
    else names.set(a.tool.name, a.key);
  }
  actions.sort((a, b) => byCodePoint(a.key, b.key));
  const count = (fn) => actions.filter(fn).length;
  const tally = (field) =>
    Object.fromEntries(
      [...new Set(actions.map((a) => a[field]))]
        .sort(byCodePoint)
        .map((v) => [v, count((a) => a[field] === v)]),
    );
  return {
    doc: {
      $comment: NOTE,
      member: MEMBER,
      package: pkg.name,
      version: pkg.version,
      jsonSchemaDialect: JSON_SCHEMA_DIALECT,
      summary: {
        catalogue: catalogue.actions.length,
        tools: actions.length,
        generated: count((a) => a.source === "generated"),
        hand: count((a) => a.source === "hand"),
        byKind: tally("kind"),
        byRisk: tally("risk"),
        inputBySource: tally("inputSource"),
        descriptionBySource: tally("descriptionSource"),
        outputBySource: Object.fromEntries(
          [...new Set(actions.filter((a) => a.tool.outputSource).map((a) => a.tool.outputSource))]
            .sort(byCodePoint)
            .map((v) => [v, count((a) => a.tool.outputSource === v)]),
        ),
        outputDropped: Object.fromEntries(
          Object.entries(outputDropped).sort(([a], [b]) => byCodePoint(a, b)),
        ),
        notToolKind,
        refused: Object.fromEntries(Object.entries(refused).sort(([a], [b]) => byCodePoint(a, b))),
        on: count((a) => a.tool.default !== false),
      },
      actions,
    },
    errors,
  };
}

/** The `hand` rows, one per MCP_TOOLS entry, each checked against the safety lines. */
function handRows({ hand, handSpecs, byKey, fail }) {
  const out = [];
  const mcp = byKey.get("assistant.mcp");
  if (!mcp) {
    fail("assistant.mcp", "hand", "the catalogue has no assistant.mcp row (the MCP endpoint).");
    return out;
  }
  const seen = new Set();
  for (const t of hand.tools) {
    const key = `assistant.mcp.${t.name}`;
    seen.add(t.name);
    const spec = Object.hasOwn(handSpecs, t.name) ? handSpecs[t.name] : undefined;
    if (!spec) {
      fail(
        key,
        "hand",
        `${t.name} is in MCP_TOOLS but not in HAND_TOOLS (packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs): say its kind, risk, effects and calls.`,
      );
      continue;
    }
    const permission = hand.permissions[t.name];
    if (typeof permission !== "string") {
      fail(key, "hand", `${t.name} has no AI permission in MCP_TOOL_PERMISSION.`);
      continue;
    }
    const badEffects = unknownEffects(spec.effects);
    if (badEffects.length)
      fail(key, "effect_unknown", `${t.name}: HAND_TOOLS effects name ${badEffects.join(", ")}.`);
    // The tool as a catalogue row, so the same safety lines judge it.
    const asRow = {
      key,
      name: t.name,
      source: HAND_TOOLS_FILE,
      write: spec.kind === "action",
      risk: spec.risk,
      riskSource: "declared",
      sensitive: false,
      actors: ["user"],
      endpoint: {
        expose: mcp.endpoint.expose,
        auth: mcp.endpoint.auth,
        path: mcp.endpoint.path,
        method: mcp.endpoint.method,
      },
      tool: { name: t.name, default: false },
    };
    const refusal = toolRowRefusal(asRow);
    if (refusal) {
      fail(key, "denylist", `the hand tool ${t.name} is refused by the safety lines: ${refusal}.`);
      continue;
    }
    const tk = toolKind(asRow);
    if (tk === null) {
      fail(
        key,
        "not-tool-kind",
        `the hand tool ${t.name} is a read at ${spec.risk}: only L0-L1 reads and approved writes are tools.`,
      );
      continue;
    }
    let callsOk = true;
    for (const c of spec.calls) {
      const called = byKey.get(c);
      if (!called) {
        fail(key, "hand", `${t.name} calls ${c}, which the catalogue does not have.`);
        callsOk = false;
        continue;
      }
      const r = toolRowRefusal(called);
      if (r && !CALL_REFUSALS_ALLOWED.has(r)) {
        fail(
          key,
          "denylist",
          `${t.name} calls ${c}, which the safety lines refuse for what it is: ${r}.`,
        );
        callsOk = false;
      }
    }
    if (!callsOk) continue;
    const effects = EFFECT_TAGS.filter((e) => spec.effects.includes(e));
    const hints = toolHints({
      kind: spec.kind,
      risk: spec.risk,
      effects,
      idempotency: spec.idempotency,
    });
    const written = isObject(t.annotations) ? t.annotations : {};
    const disagree = Object.entries(written).filter(
      ([k, v]) => typeof v === "boolean" && k in hints && hints[k] !== v,
    );
    if (disagree.length) {
      fail(
        key,
        "hint",
        `${t.name}: its written annotations ${disagree.map(([k, v]) => `${k}: ${v}`).join(", ")} disagree with the derived hints (HAND_TOOLS kind ${spec.kind}, risk ${spec.risk}, effects ${effects.join(", ") || "none"}).`,
      );
      continue;
    }
    out.push({
      key,
      kind: spec.kind,
      source: "hand",
      module: "assistant",
      class: t.name,
      permission,
      permissions: [permission],
      risk: spec.risk,
      riskSource: "declared",
      actors: ["user"],
      description: t.description,
      descriptionSource: "hand",
      input: isObject(t.inputSchema)
        ? structuredClone(t.inputSchema)
        : { type: "object", properties: {}, additionalProperties: false },
      inputSource: "hand",
      effects,
      idempotency: spec.idempotency,
      endpoint: { method: mcp.endpoint.method, path: mcp.endpoint.path },
      calls: [...spec.calls].sort(byCodePoint),
      tool: { name: t.name, default: false, hints },
      toolKind: tk,
    });
  }
  for (const name of Object.keys(handSpecs))
    if (!seen.has(name))
      fail(
        `assistant.mcp.${name}`,
        "hand",
        `HAND_TOOLS has ${name} but MCP_TOOLS does not: remove the entry.`,
      );
  return out;
}

/** Why a manifest row's input can't be a tool's (`argument_line`, `channel_text`), or null. */
function inputRefusal(row, a) {
  return toolInputRefusal({ write: row.write, effects: a.effects ?? [], input: a.input });
}

/**
 * The rows of a manifest (the committed file, say) that the catalogue and the safety lines would
 * not let be tools: a hand edit that adds a refused row, or a row left behind; a row whose
 * arguments name a tenant or scope; an argument whose name crosses a line (`argument_line`); a
 * write that reaches people outside the app with free text (`channel_text`); a row without an
 * output allow-list, or one naming a field that crosses a line where it sits, or (with
 * `inventory`) a field outside the allow-list its answer schema gives.
 * Pure. (A write whose handler reaches Messages is caught by the stale check: the rebuilt
 * manifest leaves it out.)
 */
export function refusedRows(doc, catalogue, fieldClasses = {}, inventory = null) {
  const byKey = new Map(catalogue.actions.map((a) => [a.key, a]));
  const classes = fieldClassSets(fieldClasses);
  const wireByKey = inventory
    ? new Map((inventory.endpoints ?? []).map((e) => [`${e.service}.${e.endpoint}`, e]))
    : null;
  const out = [];
  for (const a of doc?.actions ?? []) {
    if (a.source === "hand") continue;
    const row = byKey.get(a.key);
    if (!row) {
      out.push({ key: a.key, refusal: "not_in_catalogue" });
      continue;
    }
    const sets = classes.get(rowService(row)) ?? EMPTY_CLASSES;
    const r = toolRowRefusal(row, sets.special);
    if (r) out.push({ key: a.key, refusal: r });
    else if (denyListRefusal(a.key)) out.push({ key: a.key, refusal: denyListRefusal(a.key) });
    else if (toolKind(row) === null) out.push({ key: a.key, refusal: "not_tool_kind" });
    else if (a.tool?.default !== false) out.push({ key: a.key, refusal: "on_by_default" });
    else if (tenantInputPaths(a.input).length) out.push({ key: a.key, refusal: "tenant_argument" });
    else if (inputRefusal(row, a)) out.push({ key: a.key, refusal: inputRefusal(row, a) });
    else if (!Array.isArray(a.tool?.fields)) out.push({ key: a.key, refusal: "fields_missing" });
    else if (refusedFields(a.tool.fields, sets, row.name).length)
      out.push({ key: a.key, refusal: "field_refused" });
    else if (wireByKey) {
      const allowed = new Set(
        outputAllowList(wireByKey.get(a.key)?.response, sets, row.name).fields,
      );
      if (a.tool.fields.some((f) => !allowed.has(f)))
        out.push({ key: a.key, refusal: "field_refused" });
    }
  }
  return out;
}

export function render(doc) {
  return JSON.stringify(doc, null, 1) + "\n";
}

// ---- disk ----------------------------------------------------------------------------------

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

/** The file a `meta.input.file` names, relative to the service folder, without its extension. */
export function inputFileCandidates(repoRoot, dir, file) {
  const base = join(repoRoot, dir, file);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, join(base, "index.ts")];
}

/**
 * Load each `meta.input` zod export of a row that may be a tool and convert it with the schema's
 * own `toJSONSchema` (zod 4, the input side). Runs the schema's module through Node's TypeScript
 * support and packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs; a module that can't load is an error for that row.
 */
export async function loadInputSchemas(repoRoot, declared, keys) {
  const out = new Map();
  const wanted = [...keys].filter((k) => declared.get(k)?.meta?.input !== undefined);
  if (!wanted.length) return out;
  await import("../structure/ts-resolve.script.mjs");
  for (const key of wanted) {
    const decl = declared.get(key);
    const ref = decl.meta.input;
    if (!isObject(ref) || typeof ref.file !== "string" || typeof ref.export !== "string") {
      out.set(key, { error: "meta.input is not { file, export }" });
      continue;
    }
    if (!ref.file.startsWith(".")) {
      out.set(key, { error: `meta.input.file ${ref.file} is not relative to the service folder` });
      continue;
    }
    const file = inputFileCandidates(repoRoot, decl.dir, ref.file).find(
      (p) => existsSync(p) && statSync(p).isFile(),
    );
    if (!file) {
      out.set(key, { error: `no file ${ref.file} in ${decl.dir}` });
      continue;
    }
    try {
      const mod = await import(pathToFileURL(file).href);
      const schema = mod[ref.export];
      if (!schema || typeof schema.toJSONSchema !== "function") {
        out.set(key, { error: `${ref.export} of ${ref.file} is not a zod 4 schema` });
        continue;
      }
      out.set(key, { schema: schema.toJSONSchema({ io: "input", unrepresentable: "any" }) });
    } catch (err) {
      out.set(key, { error: err instanceof Error ? err.message.split("\n")[0] : String(err) });
    }
  }
  return out;
}

/** A reader of handler JSDoc for inventory rows (`source` is `file:line`), one parse per file. */
export function handlerDocReader(repoRoot, ts) {
  const texts = new Map();
  return (wire) => {
    const m = /^(.*):(\d+)$/.exec(wire?.source ?? "");
    if (!m) return null;
    const [, file, line] = m;
    if (!texts.has(file)) {
      const path = join(repoRoot, file);
      texts.set(file, existsSync(path) ? readFileSync(path, "utf8") : null);
    }
    const text = texts.get(file);
    return text === null ? null : docAtLine(ts, text, Number(line));
  };
}

/**
 * Whether an inventory row's own handler reaches the Messages service (lib/messaging-facts.mjs):
 * true when it does, and when the reader can't decide (fail closed).
 */
export function messagingSendsReader(repoRoot, ts) {
  const sends = createMessagingReader(ts, { root: repoRoot });
  return (wire) => sends(wire?.source ?? "");
}

/** Read every input from disk and build the manifest. Returns { doc, errors }. */
export async function buildFromDisk(repoRoot = root) {
  const catalogue = readJson(join(repoRoot, CATALOGUE_PATH));
  if (!catalogue) throw new Error(`${CATALOGUE_PATH} is missing: run \`pnpm api:catalogue\``);
  const inventory = readJson(join(repoRoot, INVENTORY_PATH));
  if (!inventory) throw new Error(`${INVENTORY_PATH} is missing: run \`pnpm api:inventory\``);
  const ts = loadTypeScript(repoRoot);
  const { index } = declaredIndex(readDeclarations(repoRoot, ts));
  const riskPath = join(
    repoRoot,
    "packages/academorix/iam/src/core/permissions/permission-risk.ts",
  );
  const riskTable = existsSync(riskPath) ? parseRiskTable(readFileSync(riskPath, "utf8")) : {};
  let hand;
  try {
    hand = readHandTools(ts, readFileSync(join(repoRoot, HAND_TOOLS_FILE), "utf8"));
  } catch (err) {
    hand = { error: err instanceof Error ? err.message : String(err) };
  }
  const pkgJson = createRequire(join(repoRoot, "package.json"))(join(repoRoot, PACKAGE_FILE));
  const fieldClasses = readJson(join(repoRoot, FIELD_CLASSES_PATH), {});
  const inputs = await loadInputSchemas(
    repoRoot,
    index,
    catalogue.actions.map((a) => a.key),
  );
  return buildManifest({
    catalogue,
    inventory,
    declared: index,
    fieldClasses,
    riskTable,
    docs: handlerDocReader(repoRoot, ts),
    sendsMessages: messagingSendsReader(repoRoot, ts),
    inputs,
    hand,
    pkg: { name: pkgJson.name, version: pkgJson.version },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const target = join(root, MANIFEST_PATH);
  const { doc, errors } = await buildFromDisk(root);
  for (const e of errors) console.error(`refused: ${e.key} [${e.rule}] ${e.message}`);
  if (argv.includes("--report")) {
    console.log(JSON.stringify(doc.summary, null, 1));
    process.exit(errors.length ? 1 : 0);
  }
  if (errors.length) {
    console.error(
      `refusing to ${argv.includes("--check") ? "pass" : "write"} ${MANIFEST_PATH}: ${errors.length} refusal(s).`,
    );
    process.exit(1);
  }
  const out = render(doc);
  if (argv.includes("--check")) {
    const cur = existsSync(target) ? readFileSync(target, "utf8") : "";
    if (cur) {
      const committed = JSON.parse(cur);
      const catalogue = readJson(join(root, CATALOGUE_PATH));
      const bad = refusedRows(
        committed,
        catalogue,
        readJson(join(root, FIELD_CLASSES_PATH), {}),
        readJson(join(root, INVENTORY_PATH), null),
      );
      for (const b of bad)
        console.error(`refused row in ${MANIFEST_PATH}: ${b.key} (${b.refusal})`);
      if (bad.length) process.exit(1);
    }
    if (cur !== out) {
      console.error(`${MANIFEST_PATH} is stale: run \`pnpm academorix gen mcp-manifest\`.`);
      process.exit(1);
    }
    console.log("mcp manifest up to date");
  } else {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, out);
    console.log(
      `wrote ${MANIFEST_PATH}: ${doc.summary.tools} tools (${doc.summary.generated} generated, ${doc.summary.hand} hand)`,
    );
  }
}
