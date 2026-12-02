#!/usr/bin/env node
// The public OpenAPI document (ACA-2743)
//   -> apps/academorix/docs/src/internal/api/openapi.public.json
//
//   pnpm academorix gen openapi           write it, and the Help Centre's copy
//                                         (apps/academorix/docs/src/constants/openapi.public.generated.json)
//   pnpm academorix gen openapi --check   fail when either file is stale, or a row marked public is refused
//   pnpm academorix gen openapi --report  print the operations and the refusals (fails like a write would)
//
// The public surface only, never the whole catalogue: an operation is written for each endpoint
// whose declaration carries the public mark (`meta.public: true`,
// services/platform/service-kit/kit/action-meta.ts). An endpoint without a declaration can't be
// marked, so it is never public. The rest comes from what the repository already generates:
//
//   the catalogue      apps/academorix/docs/src/internal/api/actions.json: the row's permission,
//                      risk, write, idempotency, actors, sensitive
//   the inventory      apps/e2e/src/__tests__/api/inventory.json: the wire's method, path, auth,
//                      request fields, the answer's schema
//   the declaration    the doc line, the mark and, when it names one, the request's zod schema
//                      (`meta.input`): its JSON Schema (zod 4 `toJSONSchema`, the input side) is
//                      used for every field it describes, the inventory's wire schema for the rest
//   the guide          apps/academorix/docs/src/internal/api/public-api-guide.md: the MCP and
//                      OAuth guide, written by hand, carried as the document's `info.description`
//                      (CommonMark) so a reader of the file gets both
//
// A marked row is refused, and the generation stops, when it is internal (not exposed), an
// operator's (an `operator` actor, an /internal, /ops or /operator path, an operator permission),
// sensitive (`sensitive` in the catalogue or the declaration, or a safeguarding or medical word in
// its key, name or path), in a special-category service (NEVER_TOOL_SERVICES of the safety lines,
// plus PUBLIC_NEVER_SERVICES for the services the layout move put under new folders), crosses a
// never-line of the safety lines (payroll, identity documents, exports, secrets, consents,
// messages ...), is not a typed JSON endpoint, has no readable risk or is L4, or takes an argument
// that names an academy or a scope (AGENTS.md rule 10: the academy comes from the key).
//
// Security, as the code has it on 1 Dec 2026:
//   academyApiKey   `Authorization: Bearer amx_...`, an academy API key (services/id/identity,
//                   modules/identity/actions/api-keys.action.ts): it acts as its creator inside
//                   the academy, narrowed to its scope and permission groups; a read key has every
//                   write refused. Every operation here.
//   academorixOAuth OAuth 2.1 authorization code with PKCE at the sign-in host (services/id/
//                   identity, modules/identity/actions/oauth). A token is issued for the MCP
//                   server only (RFC 8707 audience) and refused by every REST operation, so no
//                   operation lists it: it is described for the MCP server (`x-academorix-mcp`).
//                   Production keeps the OAuth server and the MCP server dark until the switch-on
//                   (OAUTH_DISCOVERY_ON, MCP_SERVER_ON; flags ai.oauth, ai.mcp.server).
//
// Errors: Encore's coarse code and HTTP status, with the stable code in
// `details.fields[{ field: "code" }]` (services/platform/service-kit, @academorix/domain
// core/errors/error-codes.error.ts).
//
// `pnpm academorix api compat` (scripts/api/api-compat.script.mjs) guards the published surface:
// an operation that leaves the public document, or changes its method, path or security, is an
// error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGUE_PATH } from "../api/action-catalogue.script.mjs";
import {
  declaredIndex,
  readDeclarations,
} from "../../api/functions/declaration-facts.function.mjs";
import { loadTypeScript } from "../../api/functions/handler-facts.function.mjs";
import {
  cleanDoc,
  handlerDocReader,
  INVENTORY_PATH,
  loadInputSchemas,
  PACKAGE_FILE,
  tenantInputPaths,
  wireSchema,
} from "./mcp-manifest.mjs";

// The domain files and the safety lines import their siblings without an extension, as the
// services do: register the resolver first (ts-resolve.script.mjs), then load them.
await import("../structure/ts-resolve.script.mjs");
const { liveDataRegions } =
  await import("../../../../../../../packages/academorix/domain/src/core/platform/data-regions.ts");
const { AI_CONNECTOR_AREA_SCOPES } =
  await import("../../../../../../../packages/academorix/domain/src/core/site/ai-connector-scopes.ts");
const { ERROR_CODE_SHAPE } =
  await import("../../../../../../../packages/academorix/domain/src/core/errors/error-code-shape.error.ts");
const { NEVER_TOOL_SERVICES, neverLineOf, rowService } =
  await import("../../../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts");

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

export const OPENAPI_PATH = "apps/academorix/docs/src/internal/api/openapi.public.json";
/** The Help Centre's copy, served at /openapi.json (apps/academorix/docs/src/app/openapi.json/route.ts). */
export const DOCS_COPY_PATH = "apps/academorix/docs/src/constants/openapi.public.generated.json";
export const GUIDE_PATH = "apps/academorix/docs/src/internal/api/public-api-guide.md";
export const OPENAPI_VERSION = "3.1.0";
export const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const NOTE =
  "Generated by packages/academorix/cli/src/core/scripts/deploy/openapi.mjs from apps/academorix/docs/src/internal/api/actions.json, apps/e2e/src/__tests__/api/inventory.json, the declarations' public mark and apps/academorix/docs/src/internal/api/public-api-guide.md - do not edit. `pnpm academorix gen openapi` rewrites it.";

/**
 * The production hosts the document names (services/platform/service-kit/env-config.ts, the
 * production origins: `authUrl`, `sessionCookieDomain`; services/id/identity's
 * modules/identity/actions/oauth/config.ts builds the endpoints and the MCP address from them). The test reads both files and fails when
 * they move apart.
 */
export const PRODUCTION = Object.freeze({
  authUrl: "https://auth.academorix.com",
  mcpUrl: "https://mcp.academorix.com/mcp",
  mcpResourceMetadata: "https://mcp.academorix.com/.well-known/oauth-protected-resource/mcp",
  helpUrl: "https://help.academorix.com",
});
/** The MCP versions the server speaks (services/academorix/assistant, functions/mcp/protocol.ts). */
export const MCP_VERSIONS = Object.freeze(["2025-11-25", "2025-06-18"]);

/** What each OAuth area scope lets an outside assistant do (ai-connector-scopes.ts AI_CONNECTOR_SCOPE_DEFS). */
export const SCOPE_DESCRIPTIONS = Object.freeze({
  "family.read": "A family's own children, balances and invoices (guardians).",
  "family.book": "Book or cancel a session for one's own child, after the person approves it.",
  "schedule.read": "The sessions and timetable the person can see.",
  "attendance.write":
    "Take attendance, after the person approves it (coaches and owners with attendance.take).",
  "people.read": "The athletes and families the staff member can see (athletes.view).",
  "finance.read": "Invoices, payments and balances (finance staff and owners).",
  "finance.remind": "Draft payment reminders, sent only after the person approves them.",
  "reports.read": "The academy's reports (owners with reports.view).",
  "drafts.write":
    "Drafts of sessions, athletes, messages, reports and setup, never sent or saved without the person.",
  "help.read": "Answers from the Help Centre and the app's guides.",
});

/**
 * The stable codes any operation may answer, whatever its service (error-codes.ts, the shared
 * section, core/errors/error-codes.error.ts). Each operation's own codes follow ERROR_CODE_SHAPE; a client shows the message for a
 * code it doesn't know. The test checks each is in ERROR_CODES.
 */
export const GENERAL_ERROR_CODES = Object.freeze([
  "sign_in_required",
  "no_active_tenant",
  "module_off",
  "missing_permission",
  "invalid_input",
  "invalid_id",
  "invalid_cursor",
  "invalid_date",
  "idempotency_key_required",
  "idempotency_key_invalid",
  "step_up_required",
  "session_locked",
  "api_key_not_allowed",
  "api_key_read_only",
  "read_only_auth",
]);

/** Encore's error codes and the HTTP status each answers with (encore.dev APIError). */
export const ENCORE_ERRORS = Object.freeze({
  invalid_argument: 400,
  failed_precondition: 400,
  out_of_range: 400,
  unauthenticated: 401,
  permission_denied: 403,
  not_found: 404,
  already_exists: 409,
  aborted: 409,
  resource_exhausted: 429,
  canceled: 499,
  unknown: 500,
  internal: 500,
  data_loss: 500,
  unimplemented: 501,
  unavailable: 503,
  deadline_exceeded: 504,
});

/** The error responses every operation lists, and the codes behind each status. */
const ERROR_RESPONSES = Object.freeze({
  400: [
    "BadRequest",
    "The request is not valid (invalid_argument, failed_precondition); `details` names the field.",
  ],
  401: ["Unauthenticated", "No key, or the key is unknown, revoked or expired (unauthenticated)."],
  403: [
    "PermissionDenied",
    "The key's person, scope or permission groups don't allow it, or a read key tried a write (permission_denied).",
  ],
  404: [
    "NotFound",
    "Nothing with that id in this academy (not_found); another academy's records are never found.",
  ],
  409: [
    "Conflict",
    "It changed since you read it, or it already exists (aborted, already_exists): reload.",
  ],
  429: ["TooManyRequests", "A limit was reached (resource_exhausted): wait and try again."],
});

/** Why a marked row may not be public, as the refusal word. */
export const PUBLIC_REFUSALS = Object.freeze([
  "unknown",
  "internal",
  "operator",
  "sensitive",
  "special_category_service",
  "never_line",
  "not_typed",
  "risk",
  "tenant_argument",
]);

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const OPERATOR_PATH = /^\/(internal|ops|operator)(\/|$)/;
const OPERATOR_PERMISSION = /^(operator|ops)[.:]/;
const METHOD_ORDER = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
const PUBLIC_RISKS = new Set(["L0", "L1", "L2", "L3"]);
/** Safeguarding and medical areas by a row's own words, in any service (the safety lines' rule). */
const SPECIAL_CATEGORY_AREA = /safeguard|medical/i;

/**
 * Special-category services the public API never lists, on top of NEVER_TOOL_SERVICES: the layout
 * move put messages, marketing and identity under new folders (services/academorix/messaging,
 * services/academorix/marketing, services/id/identity) that the safety lines' list does not name
 * yet, so the public mark is refused there by this list too.
 */
export const PUBLIC_NEVER_SERVICES = Object.freeze([
  "academorix/messaging",
  "academorix/marketing",
  "id/identity",
]);

/** Whether a catalogue row is an operator's (the Ops console's, never an academy's). */
export function operatorRow(row) {
  return (
    (row.actors ?? []).includes("operator") ||
    OPERATOR_PATH.test(row.endpoint?.path ?? "") ||
    (row.permission ?? []).some((p) => OPERATOR_PERMISSION.test(p))
  );
}

/** `/a/:id/b/*rest` -> `/a/{id}/b/{rest}`. */
export function toOpenApiPath(path) {
  return path.replace(/[:*]([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
}

/**
 * The request schemas of an inventory row: one per wire field, from the zod schema's property of
 * the same name when there is one (`zod`, already JSON Schema), else from the wire. Pure.
 */
export function fieldSchemas(wire, zod = null) {
  const zodProps = isObject(zod) && isObject(zod.properties) ? zod.properties : {};
  return (wire.fields ?? []).map((f) => {
    const fromZod = isObject(zodProps[f.name]);
    const schema = fromZod ? structuredClone(zodProps[f.name]) : wireSchema(f.schema);
    delete schema.$schema;
    return { ...f, schema, source: fromZod ? "zod" : "wire" };
  });
}

/** The request body's JSON Schema (the body fields by their wire name), or null when there are none. */
export function bodySchema(fields) {
  const body = fields.filter((f) => f.in === "body");
  if (!body.length) return null;
  const required = body.filter((f) => f.required === true).map((f) => f.wireName);
  return {
    type: "object",
    properties: Object.fromEntries(body.map((f) => [f.wireName, f.schema])),
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}

/**
 * Why a row marked public can't be, or null. `row` is the catalogue row, `wire` the inventory row,
 * `decl` the declaration (its `meta`), `fields` the request fields with their schemas. Pure.
 */
export function publicRefusal({ row, wire, decl = null, fields = [] }) {
  if (!row || !wire) return "unknown";
  if (!row.endpoint?.expose || !wire.expose) return "internal";
  if (operatorRow(row)) return "operator";
  if (row.sensitive === true || decl?.meta?.sensitive === true) return "sensitive";
  if (SPECIAL_CATEGORY_AREA.test([row.key, row.name, row.endpoint.path ?? ""].join(" ")))
    return "sensitive";
  const service = rowService(row);
  if (NEVER_TOOL_SERVICES.includes(service) || PUBLIC_NEVER_SERVICES.includes(service))
    return "special_category_service";
  if (neverLineOf([row.key, row.name, row.endpoint.path ?? ""].join(" "))) return "never_line";
  if (wire.kind !== "typed") return "not_typed";
  if (row.riskSource === "unknown" || !PUBLIC_RISKS.has(row.risk)) return "risk";
  const args = {
    type: "object",
    properties: Object.fromEntries(fields.map((f) => [f.wireName ?? f.name, f.schema])),
  };
  if (tenantInputPaths(args).length) return "tenant_argument";
  return null;
}

/** A summary from the endpoint's name, for one nothing describes: `studioCurriculum` -> "Studio curriculum". */
export function nameSummary(row) {
  const words = row.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const errorRef = (status) => ({ $ref: `#/components/responses/${ERROR_RESPONSES[status][0]}` });

/** One OpenAPI operation for a public row. Pure. */
export function operationOf({ row, wire, fields, description }) {
  const parameters = fields
    .filter((f) => f.in === "path" || f.in === "query" || f.in === "header")
    .map((f) => {
      const p = {
        name: f.wireName,
        in: f.in,
        required: f.in === "path" ? true : f.required === true,
        schema: f.schema,
      };
      if (f.in === "header" && f.wireName.toLowerCase() === "idempotency-key")
        p.description =
          "A key you choose for this write, 8-128 characters [A-Za-z0-9_.:-]; sending the same key again answers the first result instead of writing twice.";
      return p;
    });
  const body = bodySchema(fields);
  const responses = {
    200: wire.response
      ? {
          description: "OK",
          content: { "application/json": { schema: wireSchema(wire.response) } },
        }
      : { description: "OK" },
  };
  for (const status of [400, 401, 403, 404, ...(row.write ? [409] : []), 429])
    responses[status] = errorRef(status);
  responses.default = { $ref: "#/components/responses/Error" };
  return {
    operationId: row.key,
    tags: [row.service],
    summary: description,
    ...(parameters.length ? { parameters } : {}),
    ...(body
      ? { requestBody: { required: true, content: { "application/json": { schema: body } } } }
      : {}),
    responses,
    security: wire.auth ? [{ academyApiKey: [] }] : [],
    "x-academorix-permission": [...(row.permission ?? [])],
    "x-academorix-risk": row.risk,
    ...(row.write ? { "x-academorix-idempotency": row.idempotency ?? "none" } : {}),
  };
}

/** The error schema, the error responses and the security schemes. Pure. */
export function components() {
  const error = {
    type: "object",
    required: ["code", "message"],
    properties: {
      code: {
        type: "string",
        enum: Object.keys(ENCORE_ERRORS),
        description: "Encore's coarse code; the HTTP status follows it.",
      },
      message: { type: "string", description: "A human sentence in English; never parse it." },
      details: {
        type: ["object", "null"],
        properties: {
          fields: {
            type: "array",
            description:
              'The fields at fault. The entry with field "code" carries the stable code (StableErrorCode) to translate.',
            items: {
              type: "object",
              required: ["field", "message"],
              properties: { field: { type: "string" }, message: { type: "string" } },
            },
          },
        },
      },
    },
  };
  const responses = {
    Error: {
      description: "Any other error.",
      content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
    },
  };
  for (const [, [name, description]] of Object.entries(ERROR_RESPONSES))
    responses[name] = {
      description,
      content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
    };
  return {
    schemas: {
      Error: error,
      StableErrorCode: {
        type: "string",
        pattern: ERROR_CODE_SHAPE.source,
        description:
          "A stable code: snake_case, never renamed once a client reads it. The general ones are listed; each operation adds its own, and a client shows the message for a code it doesn't know.",
        examples: [...GENERAL_ERROR_CODES],
      },
    },
    responses,
    securitySchemes: {
      academyApiKey: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "amx_ academy API key",
        description:
          "An academy API key, sent as `Authorization: Bearer amx_...`. An owner or admin creates it in the console (Settings, Roles and permissions, API keys). It acts as the person who created it inside that academy, narrowed to its scope and permission groups and never more than their own access; a read key has every write refused.",
      },
      academorixOAuth: {
        type: "oauth2",
        description:
          "OAuth 2.1 for outside assistants (Claude, ChatGPT, Cursor, Codex) over the MCP server (x-academorix-mcp): authorization code with PKCE (S256), dynamic client registration or a client ID metadata document, rotating refresh tokens. A token is issued for the MCP server only (RFC 8707 resource) and the REST operations here refuse it. Not switched on in production yet (flags ai.oauth and ai.mcp.server).",
        flows: {
          authorizationCode: {
            authorizationUrl: `${PRODUCTION.authUrl}/oauth/authorize`,
            tokenUrl: `${PRODUCTION.authUrl}/oauth/token`,
            refreshUrl: `${PRODUCTION.authUrl}/oauth/token`,
            scopes: Object.fromEntries(
              AI_CONNECTOR_AREA_SCOPES.map((s) => [s, SCOPE_DESCRIPTIONS[s] ?? s]),
            ),
          },
        },
      },
    },
  };
}

/** The servers: each live data region's production API (data-regions.ts). Pure over its input. */
export function serversOf(regions) {
  return regions
    .filter((r) => typeof r.apiOrigin?.production === "string")
    .map((r) => ({
      url: r.apiOrigin.production,
      description: `${r.name.en}: academies whose data is stored in this region`,
    }));
}

/**
 * Build the document. `catalogue` and `inventory` are the generated files, `declared` the
 * declaration index (declaredIndex), `inputs` the zod schemas (loadInputSchemas), `docs(wire)` a
 * handler JSDoc reader, `guide` the guide's Markdown, `pkg` { version }, `regions` the live data
 * regions. Returns { doc, errors }; a refused marked row is an error, never left out silently.
 */
export function buildOpenApi({
  catalogue,
  inventory,
  declared,
  inputs = new Map(),
  docs = () => null,
  guide = "",
  pkg = { version: "0.0.0" },
  regions = [],
}) {
  const errors = [];
  const rows = new Map(catalogue.actions.map((a) => [a.key, a]));
  const wires = new Map(inventory.endpoints.map((e) => [`${e.service}.${e.endpoint}`, e]));
  const paths = {};
  const operations = [];
  const marked = [...declared.entries()]
    .filter(([, d]) => d?.meta?.public === true)
    .sort(([a], [b]) => byCodePoint(a, b));
  for (const [key, decl] of marked) {
    const row = rows.get(key);
    const wire = wires.get(key);
    const input = inputs.get(key);
    if (input?.error) {
      errors.push({ key, rule: "input", message: `meta.input: ${input.error}` });
      continue;
    }
    const fields = wire ? fieldSchemas(wire, input?.schema ?? null) : [];
    const refusal = publicRefusal({ row, wire, decl, fields });
    if (refusal) {
      errors.push({
        key,
        rule: refusal,
        message: `${key} is marked public (meta.public) but is ${refusal.replaceAll("_", " ")}; remove the mark.`,
      });
      continue;
    }
    const description =
      cleanDoc(decl.doc ? `/** ${decl.doc} */` : null) ?? cleanDoc(docs(wire)) ?? nameSummary(row);
    const path = toOpenApiPath(wire.path);
    const method = wire.methods[0].toLowerCase();
    paths[path] ??= {};
    paths[path][method] = operationOf({ row, wire, fields, description });
    operations.push({
      key,
      method: method.toUpperCase(),
      path,
      input: fields.some((f) => f.source === "zod") ? "zod" : "wire",
    });
  }
  const sortedPaths = Object.fromEntries(
    Object.keys(paths)
      .sort(byCodePoint)
      .map((p) => [
        p,
        Object.fromEntries(
          Object.keys(paths[p])
            .sort((a, b) => METHOD_ORDER.indexOf(a) - METHOD_ORDER.indexOf(b))
            .map((m) => [m, paths[p][m]]),
        ),
      ]),
  );
  const tags = [...new Set(operations.map((o) => o.key.split(".")[0]))]
    .sort(byCodePoint)
    .map((name) => ({ name }));
  const doc = {
    openapi: OPENAPI_VERSION,
    jsonSchemaDialect: JSON_SCHEMA_DIALECT,
    info: {
      title: "Academorix public API",
      version: pkg.version,
      summary:
        "The public part of the Academorix API: academy data for your own tools, with an academy API key.",
      description: guide.trim(),
      license: { name: "Proprietary" },
    },
    servers: serversOf(regions),
    externalDocs: { description: "Help Centre", url: PRODUCTION.helpUrl },
    tags,
    paths: sortedPaths,
    components: components(),
    "x-academorix-mcp": {
      url: PRODUCTION.mcpUrl,
      transport: "streamable-http",
      protocolVersions: [...MCP_VERSIONS],
      resourceMetadata: PRODUCTION.mcpResourceMetadata,
      authorizationServer: PRODUCTION.authUrl,
      security: "academorixOAuth",
      production: "not switched on yet (ai.oauth, ai.mcp.server)",
    },
    "x-academorix-note": NOTE,
    "x-academorix-summary": {
      operations: operations.length,
      byInput: {
        zod: operations.filter((o) => o.input === "zod").length,
        wire: operations.filter((o) => o.input === "wire").length,
      },
      refused: errors.length,
    },
  };
  return { doc, errors, operations };
}

export function render(doc) {
  return JSON.stringify(doc, null, 1) + "\n";
}

// ---- disk ----------------------------------------------------------------------------------

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

/** Read every input from disk and build the document. Returns { doc, errors, operations }. */
export async function buildFromDisk(repoRoot = root) {
  const catalogue = readJson(join(repoRoot, CATALOGUE_PATH));
  if (!catalogue) throw new Error(`${CATALOGUE_PATH} is missing: run \`pnpm api:catalogue\``);
  const inventory = readJson(join(repoRoot, INVENTORY_PATH));
  if (!inventory) throw new Error(`${INVENTORY_PATH} is missing: run \`pnpm api:inventory\``);
  const ts = loadTypeScript(repoRoot);
  const { index } = declaredIndex(readDeclarations(repoRoot, ts));
  const publicKeys = [...index.entries()]
    .filter(([, d]) => d?.meta?.public === true)
    .map(([k]) => k);
  const guidePath = join(repoRoot, GUIDE_PATH);
  const pkg = createRequire(join(repoRoot, "package.json"))(join(repoRoot, PACKAGE_FILE));
  return buildOpenApi({
    catalogue,
    inventory,
    declared: index,
    inputs: await loadInputSchemas(repoRoot, index, publicKeys),
    docs: handlerDocReader(repoRoot, ts),
    guide: existsSync(guidePath) ? readFileSync(guidePath, "utf8") : "",
    pkg: { version: pkg.version },
    regions: liveDataRegions(),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const { doc, errors, operations } = await buildFromDisk(root);
  for (const e of errors) console.error(`refused: ${e.key} [${e.rule}] ${e.message}`);
  if (argv.includes("--report")) {
    for (const o of operations) console.log(`${o.method} ${o.path}  ${o.key}  (${o.input})`);
    process.exit(errors.length ? 1 : 0);
  }
  const check = argv.includes("--check");
  if (errors.length) {
    console.error(
      `refusing to ${check ? "pass" : "write"} ${OPENAPI_PATH}: ${errors.length} refusal(s).`,
    );
    process.exit(1);
  }
  const out = render(doc);
  const targets = [OPENAPI_PATH, DOCS_COPY_PATH];
  if (check) {
    const stale = targets.filter((t) => {
      const p = join(root, t);
      return !existsSync(p) || readFileSync(p, "utf8") !== out;
    });
    for (const t of stale) console.error(`${t} is stale: run \`pnpm academorix gen openapi\`.`);
    if (stale.length) process.exit(1);
    console.log(`public openapi up to date (${operations.length} operations)`);
  } else {
    for (const t of targets) {
      mkdirSync(dirname(join(root, t)), { recursive: true });
      writeFileSync(join(root, t), out);
    }
    console.log(`wrote ${OPENAPI_PATH} and ${DOCS_COPY_PATH}: ${operations.length} operations`);
  }
}
