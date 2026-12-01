/*
 * Everything `gen-spec.ts` writes, as pure functions of the route table and the contract's types:
 *
 * - the route tables of `apps/academorix/help/src/internal/specs/oversight-api.md` (one region per domain table, between
 *   `<!-- gen:routes:start <key> -->` and `<!-- gen:routes:end -->`; every other line of the file
 *   is hand-written and is never touched),
 * - `apps/academorix/help/src/internal/specs/oversight-api.openapi.json` (OpenAPI 3.1),
 * - `src/core/http/schemas.generated.json` (JSON Schema 2020-12, the input and output of each call).
 *
 * The drift test calls the same functions and compares with the committed files.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OVERSIGHT_DOMAINS, OVERSIGHT_WRITES } from "../../src/contracts/api.ts";
import {
  OFFICIAL_COOKIE,
  OVERSIGHT_ROUTES,
  PORTAL_COOKIE,
  type OversightMethod,
  type RouteSpec,
} from "../../src/core/http/routes.ts";
import { generateSchemas, type GeneratedSchemas, type JsonSchema } from "./schema.ts";

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const REPO_ROOT = resolve(PACKAGE_ROOT, "..", "..", "..");
export const SPEC_PATH = resolve(
  REPO_ROOT,
  "apps/academorix/help/src/internal/specs/oversight-api.md",
);
export const OPENAPI_PATH = resolve(
  REPO_ROOT,
  "apps/academorix/help/src/internal/specs/oversight-api.openapi.json",
);
export const SCHEMAS_PATH = resolve(PACKAGE_ROOT, "src/core/http/schemas.generated.json");

export const REGENERATE_HINT =
  "run `pnpm --filter @academorix/oversight-api gen:spec` and commit the result";

const entries = () => Object.entries(OVERSIGHT_ROUTES) as [OversightMethod, RouteSpec][];

/* ------------------------------------------------------------------ the spec's tables */

const DOMAIN_LABELS: Record<string, string> = {
  session:
    "SESSION (sign-in, passkeys, invitations, step-up, the official's devices, live status and changes)",
  overview: "OVERVIEW",
  map: "MAP (coverage, drawn areas and the map rules are in this domain)",
  entities: "ENTITIES",
  academies:
    "ACADEMIES (registration applications, compare and the score guide are in this domain)",
  inspections: "INSPECTIONS (the field app and the corrective actions are in this domain)",
  cases: "CASES (appeals and the ladder are in this domain)",
  safeguarding: "SAFEGUARDING (the referral hand-off is in this domain)",
  participation: "PARTICIPATION (the pathway view)",
  calls: "CALLS (the call state machine, section 10.1)",
  reports: "REPORTS (schedules, runs and deliveries are in this domain)",
  requests: "REQUESTS",
  register: "REGISTER",
  portal: "PORTAL (the import API guide, the portal's session and its appeals)",
  assistant: "ASSISTANT (runs: start, poll, stop)",
  setup: "SETUP",
  standards: "STANDARDS",
  evidence: "EVIDENCE",
  access: "ACCESS (the approvals engine, section 9, is in this domain)",
  audit: "AUDIT",
  settings:
    "SETTINGS (API keys, the directory, provisioning, boundary imports and connection tests are in this domain)",
  alerts: "ALERTS (the rules and their editing are in this domain)",
  onboarding:
    "ONBOARDING (beta gate, request, invitation, sign-in help, pilot set-up, plan and quote)",
  academy_record: "ACADEMY RECORD (licence, documents, facilities, what an academy shares)",
  academySide: "ACADEMY SIDE",
  files: "FILES (section 8.1)",
  exports: "EXPORTS (section 8.2)",
};

/** The key of the region a route is printed in: its domain, or `<domain>-<group>`. */
export const regionKey = (r: RouteSpec) => (r.group ? `${r.domain}-${r.group}` : r.domain);

export function regionKeys(): string[] {
  const keys: string[] = [];
  for (const [, r] of entries()) if (!keys.includes(regionKey(r))) keys.push(regionKey(r));
  return keys;
}

function signature(method: OversightMethod, schemas: GeneratedSchemas): string {
  const m = schemas.methods.find((x) => x.name === method)!;
  if (!m.input) return `${method}()`;
  if (!m.inputProps) return `${method}(input)`;
  const fields = Object.entries(m.inputProps)
    .filter(([name]) => name !== "idempotencyKey")
    .map(([name, p]) => (p.required ? name : `${name}?`));
  return fields.length ? `${method}({ ${fields.join(", ")} })` : `${method}()`;
}

function wireCell(r: RouteSpec): string {
  const parts: string[] = [String(r.success), `session ${r.session}`];
  if (r.query.length) parts.push(`query ${r.query.map((q) => `\`${q}\``).join(", ")}`);
  if (r.body === "whole") parts.push("body: the whole input");
  else if (r.body.length) parts.push(`body ${r.body.map((b) => `\`${b}\``).join(", ")}`);
  if (r.headers.length) parts.push(r.headers.map((h) => `\`${h}\``).join(", "));
  if (r.async) parts.push("async (poll)");
  if (r.governed) parts.push("may answer 202 (approval)");
  if (r.deprecated) parts.push("deprecated");
  if (r.demoOnly) parts.push("demo only");
  if (r.service !== "oversight") parts.push(`service ${r.service}`);
  if (r.providerSide) parts.push("provider side (not mapped by the HTTP adapter)");
  return parts.join("; ");
}

function writeCell(method: OversightMethod, r: RouteSpec): string {
  const parts = [r.idempotent ? "yes" : "no"];
  if (!r.idempotent && r.verb !== "GET") parts.push("no `Idempotency-Key`");
  if (r.stepUp) parts.push(`step-up \`${r.stepUp}\``);
  return parts.join(", ");
}

const esc = (s: string) => s.replace(/(?<!\\)\|/g, "\\|");

export function renderRegion(key: string, schemas: GeneratedSchemas): string {
  const rows = entries().filter(([, r]) => regionKey(r) === key);
  if (!rows.length) throw new Error(`no route belongs to region ${key}`);
  const lines = [
    "| Method | Route | Level | Who | Write | Wire | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const [method, r] of rows)
    lines.push(
      `| \`${esc(signature(method, schemas))}\` | \`${r.verb} ${r.path}\` | ${esc(r.levels)} | ${esc(r.who)} | ${esc(writeCell(method, r))} | ${esc(wireCell(r))} | ${esc(r.note)} |`,
    );
  return lines.join("\n");
}

export function renderContents(): string {
  const lines = ["| Domain | Calls | Writes |", "| --- | --- | --- |"];
  const writes = new Set<string>(OVERSIGHT_WRITES);
  let calls = 0;
  let wr = 0;
  for (const domain of OVERSIGHT_DOMAINS) {
    const rows = entries().filter(([, r]) => r.domain === domain);
    const w = rows.filter(([m]) => writes.has(m)).length;
    calls += rows.length;
    wr += w;
    lines.push(`| ${DOMAIN_LABELS[domain] ?? domain} | ${rows.length} | ${w} |`);
  }
  lines.push(`| **All** | **${calls}** | **${wr}** |`);
  return lines.join("\n");
}

/** Every generated region of the spec: `contents` and one table per region key. */
export function specRegions(schemas: GeneratedSchemas): Record<string, string> {
  const out: Record<string, string> = { contents: renderContents() };
  for (const key of regionKeys()) out[key] = renderRegion(key, schemas);
  return out;
}

const REGION_RE = /(<!-- gen:routes:start ([\w-]+) -->\n)([\s\S]*?)(\n<!-- gen:routes:end -->)/g;

/** The regions found in a copy of the spec, by key (`null` text when a key is there twice). */
export function readRegions(markdown: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of markdown.matchAll(REGION_RE)) {
    const key = m[2]!;
    if (key in out) throw new Error(`the spec has two regions named ${key}`);
    out[key] = m[3]!;
  }
  return out;
}

/** The spec with every region replaced; throws when a region of the generator has no marker or the reverse. */
export function applyRegions(markdown: string, regions: Record<string, string>): string {
  const found = readRegions(markdown);
  for (const key of Object.keys(regions))
    if (!(key in found))
      throw new Error(
        `apps/academorix/help/src/internal/specs/oversight-api.md has no \`gen:routes:start ${key}\` marker`,
      );
  for (const key of Object.keys(found))
    if (!(key in regions))
      throw new Error(`the spec has a region ${key} the generator does not make`);
  return markdown.replace(
    REGION_RE,
    (_all, start: string, key: string, _body: string, end: string) => start + regions[key] + end,
  );
}

/* ------------------------------------------------------------------ JSON Schemas */

export function schemasFile(schemas: GeneratedSchemas): string {
  const methods: Record<string, unknown> = {};
  for (const [name] of entries()) {
    const m = schemas.methods.find((x) => x.name === name);
    if (!m) throw new Error(`the contract has no call ${name}`);
    methods[name] = {
      deprecated: m.deprecated,
      inputOptional: m.inputOptional,
      inputFields: m.inputProps
        ? Object.fromEntries(Object.entries(m.inputProps).map(([k, v]) => [k, v.required]))
        : null,
      input: m.input,
      output: m.outputVoid ? null : m.output,
    };
  }
  return (
    JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        title: "Academorix Oversight: input and output of every call",
        description: `Generated from src/contracts by scripts/gen-spec.ts: do not edit; ${REGENERATE_HINT}. The wire input of a call is its input minus the fields that travel in the path, the query or a header (see OVERSIGHT_ROUTES).`,
        methods,
        $defs: schemas.$defs,
      },
      null,
      1,
    ) + "\n"
  );
}

/* ------------------------------------------------------------------ OpenAPI 3.1 */

const ERROR_RESPONSES: Record<string, { description: string; retryAfter?: boolean }> = {
  "400": {
    description:
      "`invalid_argument`: the request is wrong; `details.fields` names each field. Or `failed_precondition`, Encore's other 400: the call is right but the state refuses it. The stable code in `details.fields[code]` says which refusal (`oversight_person_in_text`, `oversight_same_approver`, ...).",
  },
  "401": {
    description:
      "`unauthenticated`: no session, or it ended (stable code `oversight_session_expired`, `oversight_session_idle`, `oversight_session_revoked`, else `sign_in_required`).",
  },
  "403": {
    description:
      "`permission_denied`: the role does not include the call (`missing_permission`), a step-up is due (`step_up_required`), or the `X-Oversight-Request` header is missing (`oversight_csrf`).",
  },
  "404": {
    description:
      "`not_found`: no such record, or outside the caller's reach (the same answer for both).",
  },
  "409": {
    description:
      "`aborted`, Encore's 409: a stale revision (`oversight_stale_revision`), whether it came in the body or in `If-Match`; nothing was written. An Encore endpoint cannot answer 412.",
  },
  "429": {
    description:
      "`resource_exhausted`: a rate limit (`rate_limited`); `Retry-After` and `details.retryAfter` say when.",
    retryAfter: true,
  },
  "5XX": {
    description: "`unavailable`: the server could not answer; may carry `Retry-After`.",
    retryAfter: true,
  },
};

const ref = (name: string) => ({ $ref: `#/components/${name}` });
const toOpenApiPath = (p: string) => p.replace(/:(\w+)/g, "{$1}");

const PAGE_HINTS: Record<string, JsonSchema> = {
  limit: {
    type: "integer",
    minimum: 1,
    maximum: 100,
    default: 25,
    description: "Rows per page (1 to 100).",
  },
  cursor: {
    type: "string",
    description: "Opaque: send back exactly the `nextCursor` of the last page; never build one.",
  },
};

function operation(method: OversightMethod, r: RouteSpec, schemas: GeneratedSchemas): JsonSchema {
  const m = schemas.methods.find((x) => x.name === method)!;
  const props = m.inputProps;
  const parameters: JsonSchema[] = [];
  for (const name of r.pathParams)
    parameters.push({
      name,
      in: "path",
      required: true,
      schema: props?.[name]?.schema ?? { type: "string" },
    });
  for (const name of r.query) {
    const p = props?.[name];
    parameters.push({
      name,
      in: "query",
      required: p?.required ?? false,
      schema: PAGE_HINTS[name] ?? p?.schema ?? {},
      ...(p?.schema && "type" in p.schema && p.schema.type === "array"
        ? { style: "form", explode: true }
        : {}),
    });
  }
  if (r.headers.includes("X-Oversight-Request"))
    parameters.push(ref("parameters/OversightRequest"));
  if (r.headers.includes("Idempotency-Key")) parameters.push(ref("parameters/IdempotencyKey"));
  if (r.headers.includes("If-Match")) parameters.push(ref("parameters/IfMatch"));
  parameters.push(ref("parameters/RequestId"), ref("parameters/AcceptLanguage"));

  let requestBody: JsonSchema | undefined;
  if (r.body === "whole" && m.input) {
    requestBody = {
      required: !m.inputOptional,
      content: { "application/json": { schema: m.input } },
    };
  } else if (Array.isArray(r.body) && r.body.length) {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const name of r.body) {
      properties[name] = props?.[name]?.schema ?? {};
      if (props?.[name]?.required) required.push(name);
    }
    requestBody = {
      required: required.length > 0,
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties,
            ...(required.length ? { required } : {}),
            additionalProperties: false,
          },
        },
      },
    };
  }

  const responses: Record<string, JsonSchema> = {};
  const success = String(r.success);
  responses[success] =
    r.success === 204 || !m.output || m.outputVoid
      ? { description: "Done; no body." }
      : {
          description: r.async
            ? "Accepted: the answer is a job to poll."
            : "The call's result, no envelope.",
          content: { "application/json": { schema: m.output } },
          headers: r.idempotent
            ? { "Idempotency-Replayed": ref("headers/IdempotencyReplayed") }
            : undefined,
        };
  if (r.governed && "PendingApprovalAnswer" in schemas.$defs)
    responses["202"] = {
      description:
        "Held for approval (spec 9.2): nothing was applied; the approvers decide through `decideApproval`.",
      content: { "application/json": { schema: { $ref: "#/$defs/PendingApprovalAnswer" } } },
    };
  responses["400"] = ref("responses/Error400");
  if (r.session !== "none") responses["401"] = ref("responses/Error401");
  if (r.session !== "none" || r.verb !== "GET") responses["403"] = ref("responses/Error403");
  if (r.pathParams.length || r.session !== "none") responses["404"] = ref("responses/Error404");
  if (r.verb !== "GET") responses["409"] = ref("responses/Error409");
  if (r.verb !== "GET" || r.session === "none") responses["429"] = ref("responses/Error429");
  responses["5XX"] = ref("responses/Error5XX");

  const security =
    r.session === "none"
      ? []
      : r.session === "official"
        ? [{ officialSession: [] }]
        : r.session === "portal"
          ? [{ portalSession: [] }]
          : [{ officialSession: [] }, { portalSession: [] }];

  const paged = !!m.output && JSON.stringify(m.output).includes("Page_");
  const flat = m.doc.replace(/\s+/g, " ").trim();
  const firstSentence = flat.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? flat;
  const summary = firstSentence.length > 140 ? `${firstSentence.slice(0, 137)}...` : firstSentence;
  return {
    operationId: method,
    tags: r.service === "oversight" ? [r.domain] : [r.domain, `service:${r.service}`],
    summary: summary || method,
    description: [
      r.note,
      flat && flat !== r.note ? `Contract: ${flat}` : "",
      `Who: ${r.who}. Levels: ${r.levels}.`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    ...(r.deprecated ? { deprecated: true } : {}),
    parameters,
    ...(requestBody ? { requestBody } : {}),
    responses,
    security,
    "x-oversight": {
      level: r.level,
      levels: r.levels,
      who: r.who,
      session: r.session,
      idempotent: r.idempotent,
      stepUp: r.stepUp,
      ...(r.async ? { async: true } : {}),
      ...(r.governed ? { governed: true } : {}),
      ...(r.demoOnly ? { demoOnly: true } : {}),
      service: r.service,
      ...(r.providerSide ? { providerSide: true } : {}),
      ...(paged ? { paginated: true } : {}),
    },
  };
}

export function openApiFile(schemas: GeneratedSchemas): string {
  const pkg = JSON.parse(readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")) as {
    version: string;
  };
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, r] of entries()) {
    const p = toOpenApiPath(r.path);
    (paths[p] ??= {})[r.verb.toLowerCase()] = operation(method, r, schemas);
  }
  // The platform's own error body (Encore's error JSON, services/platform/service-kit/errors.ts): `{ code, message, details }`.
  const errorSchema: JsonSchema = {
    type: "object",
    required: ["code", "message", "details"],
    properties: {
      code: {
        type: "string",
        description:
          "Encore's error code; the status follows it (400, 401, 403, 404, 409, 429, 500, 503).",
        enum: [
          "unauthenticated",
          "permission_denied",
          "not_found",
          "invalid_argument",
          "failed_precondition",
          "aborted",
          "resource_exhausted",
          "unavailable",
          "internal",
        ],
      },
      message: { type: "string", description: "Words a person may read." },
      details: {
        type: ["object", "null"],
        description:
          '`null` when there is nothing to add. `fields` holds the field errors, then the stable code as `{ field: "code", message }`.',
        properties: {
          fields: {
            type: "array",
            items: {
              type: "object",
              required: ["field", "message"],
              properties: {
                field: { type: "string" },
                message: { type: "string" },
                code: {
                  type: "string",
                  description:
                    "The stable code of this one field's reason (the message stays the fallback).",
                },
                row: { type: "integer" },
                column: { type: "string" },
              },
            },
          },
          requestId: { type: "string", description: "Repeats the `X-Request-Id` header." },
          retryAfter: {
            type: "integer",
            description: "Seconds to wait, on 429 and 503 (also `Retry-After`).",
          },
        },
      },
    },
  };
  const responses: Record<string, unknown> = {};
  for (const [status, e] of Object.entries(ERROR_RESPONSES))
    responses[`Error${status}`] = {
      description: e.description,
      headers: {
        "X-Request-Id": { schema: { type: "string" } },
        ...(e.retryAfter
          ? {
              "Retry-After": {
                schema: { type: "string" },
                description: "Seconds or an HTTP date.",
              },
            }
          : {}),
      },
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } },
    };
  const document = {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info: {
      title: "Academorix Oversight API",
      version: pkg.version,
      description: `The contract of \`services/oversight\`, generated from the route table and the contract's types (apps/academorix/help/src/internal/specs/oversight-api.md is the prose; this file is derived: do not edit, ${REGENERATE_HINT}). A success is the call's result with no envelope; a failure is the platform's error body of section 7.2.`,
    },
    servers: [
      {
        url: "/",
        description:
          "The API is served on the authority's own hosts (officials, register, portal); the host selects the authority.",
      },
    ],
    tags: [
      ...OVERSIGHT_DOMAINS.map((d) => ({ name: d, description: DOMAIN_LABELS[d] ?? d })),
      {
        name: "service:identity",
        description:
          "Owned by services/platform/identity/accounts (the sign-in session): authority members, invitations, single sign-on, step-up, the sessions of the realm. Not implemented by services/oversight.",
      },
      {
        name: "service:tenancy",
        description:
          "Owned by services/platform/identity/tenancy (the sign-in session): the realm registry, the public sign-in context and an authority's sign-in policy. Not implemented by services/oversight.",
      },
    ],
    paths,
    components: {
      securitySchemes: {
        officialSession: {
          type: "apiKey",
          in: "cookie",
          name: OFFICIAL_COOKIE,
          description:
            "The officials' session: host-only, Secure, HttpOnly, SameSite=Lax (spec 7.8.1).",
        },
        portalSession: {
          type: "apiKey",
          in: "cookie",
          name: PORTAL_COOKIE,
          description: "The academy's session on the portal host (spec 7.8.6).",
        },
      },
      parameters: {
        IdempotencyKey: {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", minLength: 1, maxLength: 255 },
          description:
            "One per user intent; a replay within 24 hours answers the first result with `Idempotency-Replayed: true` (spec 7.4).",
        },
        IfMatch: {
          name: "If-Match",
          in: "header",
          required: false,
          schema: { type: "string" },
          description:
            "The `revision` the screen was showing; a stale one is `409` `aborted` `oversight_stale_revision` (spec 7.5). The body may carry `revision` instead.",
        },
        OversightRequest: {
          name: "X-Oversight-Request",
          in: "header",
          required: true,
          schema: { type: "string", enum: ["1"] },
          description: "CSRF defence on every call that is not a GET (spec 7.8.1).",
        },
        RequestId: {
          name: "X-Request-Id",
          in: "header",
          required: false,
          schema: { type: "string" },
          description: "A client-made id (UUID), echoed on the answer and in `error.requestId`.",
        },
        AcceptLanguage: {
          name: "Accept-Language",
          in: "header",
          required: false,
          schema: { type: "string" },
          description: "The screen's language; texts the server makes come back in it.",
        },
      },
      headers: {
        IdempotencyReplayed: {
          schema: { type: "string", enum: ["true"] },
          description: "Present on a replay.",
        },
      },
      responses,
      schemas: { ErrorBody: errorSchema, ...schemas.$defs },
    },
  };
  return JSON.stringify(document, null, 1).replaceAll('"#/$defs/', '"#/components/schemas/') + "\n";
}

/* ------------------------------------------------------------------ the whole run */

export interface Generated {
  schemas: GeneratedSchemas;
  schemasJson: string;
  openApiJson: string;
  regions: Record<string, string>;
}

export function generateAll(): Generated {
  const schemas = generateSchemas();
  return {
    schemas,
    schemasJson: schemasFile(schemas),
    openApiJson: openApiFile(schemas),
    regions: specRegions(schemas),
  };
}
