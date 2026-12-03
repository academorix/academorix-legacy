// node --test packages/academorix/cli/__tests__/gen/openapi.test.mjs  (pnpm academorix test gen)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CATALOGUE_PATH } from "../../src/core/scripts/api/action-catalogue.script.mjs";
import {
  bodySchema,
  buildFromDisk,
  buildOpenApi,
  components,
  GUIDE_PATH,
  ENCORE_ERRORS,
  fieldSchemas,
  GENERAL_ERROR_CODES,
  MCP_VERSIONS,
  nameSummary,
  OPENAPI_PATH,
  OPENAPI_VERSION,
  operatorRow,
  PRODUCTION,
  PUBLIC_NEVER_SERVICES,
  PUBLIC_REFUSALS,
  publicRefusal,
  render,
  SCOPE_DESCRIPTIONS,
  serversOf,
  toOpenApiPath,
} from "../../src/core/scripts/deploy/openapi.mjs";

await import("../../src/core/scripts/structure/ts-resolve.script.mjs");
const { AI_CONNECTOR_AREA_SCOPES } =
  await import("../../../../../packages/academorix/domain/src/core/site/ai-connector-scopes.ts");
const { ERROR_CODES } =
  await import("../../../../../packages/academorix/domain/src/core/errors/error-codes.error.ts");
const { NEVER_TOOL_SERVICES, rowService } =
  await import("../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const str = { type: "string" };

const row = (over = {}) => ({
  key: "things.thing",
  service: "things",
  name: "thing",
  endpoint: { method: "GET", path: "/things/:id", kind: "typed", expose: true, auth: true },
  write: false,
  actors: ["user"],
  permission: ["things.view"],
  risk: "L0",
  riskSource: "declared",
  idempotency: "none",
  sensitive: false,
  source: "services/academy/things/src/modules/things/actions/api.action.ts",
  ...over,
});
const wire = (over = {}) => ({
  service: "things",
  endpoint: "thing",
  kind: "typed",
  methods: ["GET"],
  path: "/things/:id",
  auth: true,
  expose: true,
  fields: [
    { name: "id", wireName: "id", in: "path", required: true, schema: str },
    { name: "q", wireName: "q", in: "query", required: false, schema: str },
  ],
  response: { type: "object", properties: { id: str }, required: ["id"] },
  source: "services/academy/things/src/modules/things/actions/api.action.ts:10",
  ...over,
});
const decl = (
  meta = { risk: "L0", public: true },
  doc = "One thing the caller can see, by its id.",
) => ({
  doc,
  meta,
});
const build = (rows, wires, declared, extra = {}) =>
  buildOpenApi({
    catalogue: { actions: rows },
    inventory: { endpoints: wires },
    declared: new Map(declared),
    ...extra,
  });

test("paths: Encore's :param and *rest become OpenAPI {param}", () => {
  assert.equal(toOpenApiPath("/a/:id/b/:childId"), "/a/{id}/b/{childId}");
  assert.equal(toOpenApiPath("/files/*path"), "/files/{path}");
  assert.equal(toOpenApiPath("/plain"), "/plain");
});

test("only rows whose declaration carries the public mark are written", () => {
  const { doc, errors, operations } = build(
    [
      row(),
      row({ key: "things.other", name: "other", endpoint: { ...row().endpoint, path: "/other" } }),
    ],
    [wire(), wire({ endpoint: "other", path: "/other" })],
    [
      ["things.thing", decl()],
      ["things.other", decl({ risk: "L0" })],
    ],
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(
    operations.map((o) => o.key),
    ["things.thing"],
  );
  assert.deepEqual(Object.keys(doc.paths), ["/things/{id}"]);
  const op = doc.paths["/things/{id}"].get;
  assert.equal(op.operationId, "things.thing");
  assert.deepEqual(op.tags, ["things"]);
  assert.equal(op.summary, "One thing the caller can see, by its id.");
  assert.deepEqual(op.security, [{ academyApiKey: [] }]);
  assert.deepEqual(
    op.parameters.map((p) => [p.name, p.in, p.required]),
    [
      ["id", "path", true],
      ["q", "query", false],
    ],
  );
  assert.equal(op.requestBody, undefined);
  assert.deepEqual(op.responses[200].content["application/json"].schema.required, ["id"]);
  for (const s of ["400", "401", "403", "404", "429", "default"]) assert.ok(op.responses[s], s);
  assert.equal(op.responses[409], undefined, "a read lists no conflict");
  assert.equal(doc.openapi, OPENAPI_VERSION);
});

test("a write: body fields by wire name, the Idempotency-Key header, 409 and the idempotency mark", () => {
  const w = wire({
    methods: ["POST"],
    path: "/things",
    fields: [
      {
        name: "idempotencyKey",
        wireName: "Idempotency-Key",
        in: "header",
        required: true,
        schema: str,
      },
      { name: "label", wireName: "label", in: "body", required: true, schema: str },
      {
        name: "note",
        wireName: "note",
        in: "body",
        required: false,
        schema: { ...str, nullable: true },
      },
    ],
  });
  const r = row({
    write: true,
    risk: "L1",
    idempotency: "required",
    endpoint: { ...row().endpoint, method: "POST", path: "/things" },
  });
  const { doc } = build([r], [w], [["things.thing", decl()]]);
  const op = doc.paths["/things"].post;
  const header = op.parameters.find((p) => p.in === "header");
  assert.equal(header.name, "Idempotency-Key");
  assert.equal(header.required, true);
  assert.match(header.description, /8-128 characters/);
  const body = op.requestBody.content["application/json"].schema;
  assert.deepEqual(Object.keys(body.properties), ["label", "note"]);
  assert.deepEqual(body.required, ["label"]);
  assert.equal(body.additionalProperties, false);
  assert.deepEqual(body.properties.note.type, ["string", "null"]);
  assert.ok(op.responses[409]);
  assert.equal(op["x-academorix-idempotency"], "required");
});

test("JSON Schema from zod wins over the wire schema for every field it describes", () => {
  const zod = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: { label: { type: "string", minLength: 1, maxLength: 80 } },
    required: ["label"],
  };
  const w = wire({
    methods: ["POST"],
    fields: [
      { name: "label", wireName: "label", in: "body", required: true, schema: str },
      { name: "colour", wireName: "colour", in: "body", required: false, schema: str },
    ],
  });
  const fields = fieldSchemas(w, zod);
  assert.deepEqual(
    fields.map((f) => [f.name, f.source]),
    [
      ["label", "zod"],
      ["colour", "wire"],
    ],
  );
  assert.deepEqual(bodySchema(fields).properties.label, {
    type: "string",
    minLength: 1,
    maxLength: 80,
  });
  const { operations } = build([row({ write: true })], [w], [["things.thing", decl()]], {
    inputs: new Map([["things.thing", { schema: zod }]]),
  });
  assert.equal(operations[0].input, "zod");
  const failed = build([row()], [wire()], [["things.thing", decl()]], {
    inputs: new Map([["things.thing", { error: "no file ./input" }]]),
  });
  assert.equal(failed.errors[0].rule, "input");
});

test("refusals: internal, operator, sensitive, special category, never-lines, streams, risk, tenant arguments", () => {
  const refuse = (r = {}, w = {}, d = decl(), fields = []) =>
    publicRefusal({ row: row(r), wire: wire(w), decl: d, fields });
  assert.equal(refuse(), null);
  assert.equal(publicRefusal({ row: null, wire: wire() }), "unknown");
  assert.equal(refuse({ endpoint: { ...row().endpoint, expose: false } }), "internal");
  assert.equal(refuse({}, { expose: false }), "internal");
  assert.equal(refuse({ actors: ["operator"] }), "operator");
  assert.equal(refuse({ endpoint: { ...row().endpoint, path: "/internal/things" } }), "operator");
  assert.equal(refuse({ endpoint: { ...row().endpoint, path: "/ops/things" } }), "operator");
  assert.equal(refuse({ permission: ["operator.support"] }), "operator");
  assert.equal(refuse({ sensitive: true }), "sensitive");
  assert.equal(refuse({}, {}, decl({ risk: "L0", public: true, sensitive: true })), "sensitive");
  assert.equal(
    refuse({ source: "services/care/medical/src/modules/medical/actions/api.action.ts" }),
    "special_category_service",
  );
  assert.equal(
    refuse({ source: "services/care/safety/src/modules/safety/actions/api.action.ts" }),
    "special_category_service",
  );
  for (const service of PUBLIC_NEVER_SERVICES)
    assert.equal(
      refuse({ source: `services/${service}/src/modules/x/actions/api.action.ts` }),
      "special_category_service",
      service,
    );
  assert.equal(refuse({ key: "things.medicalCard", name: "medicalCard" }), "sensitive");
  assert.equal(
    refuse({ endpoint: { ...row().endpoint, path: "/safeguarding/things" } }),
    "sensitive",
  );
  assert.equal(refuse({ key: "things.exportThings", name: "exportThings" }), "never_line");
  assert.equal(refuse({ key: "things.payrollRun", name: "payrollRun" }), "never_line");
  assert.equal(refuse({}, { kind: "raw" }), "not_typed");
  assert.equal(refuse({ riskSource: "unknown", risk: "L4" }), "risk");
  assert.equal(refuse({ risk: "L4", riskSource: "declared" }), "risk");
  assert.equal(
    refuse({}, {}, decl(), [{ name: "tenantId", wireName: "tenantId", schema: str }]),
    "tenant_argument",
  );
  assert.equal(
    refuse({}, {}, decl(), [{ name: "academyId", wireName: "academyId", schema: str }]),
    "tenant_argument",
  );
  assert.ok(PUBLIC_REFUSALS.includes("special_category_service"));
});

test("a refused marked row stops the generation: it is an error, never left out silently", () => {
  const { doc, errors } = build([row({ sensitive: true })], [wire()], [["things.thing", decl()]]);
  assert.deepEqual(
    errors.map((e) => [e.key, e.rule]),
    [["things.thing", "sensitive"]],
  );
  assert.match(errors[0].message, /remove the mark/);
  assert.deepEqual(doc.paths, {});
});

test("components: the error shape, Encore's codes, the general stable codes and both security schemes", () => {
  const c = components();
  assert.deepEqual(c.schemas.Error.properties.code.enum, Object.keys(ENCORE_ERRORS));
  assert.equal(ENCORE_ERRORS.not_found, 404);
  assert.equal(ENCORE_ERRORS.aborted, 409);
  for (const code of GENERAL_ERROR_CODES) assert.ok(ERROR_CODES.includes(code), code);
  for (const code of GENERAL_ERROR_CODES)
    assert.match(code, new RegExp(c.schemas.StableErrorCode.pattern));
  assert.equal(c.securitySchemes.academyApiKey.scheme, "bearer");
  const flow = c.securitySchemes.academorixOAuth.flows.authorizationCode;
  assert.equal(flow.authorizationUrl, `${PRODUCTION.authUrl}/oauth/authorize`);
  assert.equal(flow.tokenUrl, `${PRODUCTION.authUrl}/oauth/token`);
  assert.deepEqual(Object.keys(flow.scopes), [...AI_CONNECTOR_AREA_SCOPES]);
  assert.deepEqual(Object.keys(SCOPE_DESCRIPTIONS).sort(), [...AI_CONNECTOR_AREA_SCOPES].sort());
});

test("the hosts and MCP versions match the code they come from", () => {
  const env = readFileSync(join(root, "services/platform/service-kit/env-config.ts"), "utf8");
  const prod = env.slice(env.indexOf('case "production":'));
  assert.match(prod.slice(0, 600), /authUrl: "https:\/\/auth\.academorix\.com"/);
  assert.match(prod.slice(0, 600), /sessionCookieDomain: "academorix\.com"/);
  const config = readFileSync(
    join(root, "services/id/identity/src/modules/identity/actions/oauth/config.ts"),
    "utf8",
  );
  assert.match(config, /\/oauth\/authorize`/);
  assert.match(config, /token_endpoint: `\$\{issuer\}\/oauth\/token`/);
  // ACA-3137 FLAG 6: the only audience is the API's /mcp until mcp.<apex> is routed.
  assert.match(config, /return \[`\$\{trim\(env\.apiBaseUrl\)\}\/mcp`\];/);
  assert.doesNotMatch(config, /https:\/\/mcp\.\$\{/);
  assert.match(env, /production: "https:\/\/api\.academorix\.com"/);
  assert.equal(PRODUCTION.mcpUrl, "https://api.academorix.com/mcp");
  assert.equal(
    PRODUCTION.mcpResourceMetadata,
    "https://api.academorix.com/.well-known/oauth-protected-resource/mcp",
  );
  assert.match(config, /production: false/, "the OAuth server is still dark in production");
  const protocol = readFileSync(
    join(root, "services/academorix/assistant/src/modules/ai_consent/functions/mcp/protocol.ts"),
    "utf8",
  );
  const versions = [
    ...protocol.matchAll(/export const MCP_(?:LATEST_)?PROTOCOL_VERSION = "([^"]+)"/g),
  ]
    .map((m) => m[1])
    .sort();
  assert.deepEqual([...MCP_VERSIONS].sort(), versions);
  assert.deepEqual(
    serversOf([
      { name: { en: "Somewhere" }, apiOrigin: { production: "https://api.example.test" } },
      { name: { en: "Not yet" }, apiOrigin: { production: null } },
    ]),
    [
      {
        url: "https://api.example.test",
        description: "Somewhere: academies whose data is stored in this region",
      },
    ],
  );
  assert.equal(nameSummary({ name: "studioCurriculum" }), "Studio curriculum");
});

// ---- the committed document ----------------------------------------------------------------

const committed = readJson(OPENAPI_PATH);

test("the committed document is current and holds nothing from src/internal", async () => {
  const { doc, errors } = await buildFromDisk(root);
  assert.deepEqual(errors, [], "a row marked public is refused");
  const out = render(doc);
  assert.equal(
    readFileSync(join(root, OPENAPI_PATH), "utf8"),
    out,
    `${OPENAPI_PATH} is stale: pnpm academorix gen openapi`,
  );
  // ACA-2743: the document and its guide are public files; no internal path may be named in the output.
  assert.ok(!OPENAPI_PATH.includes("/src/internal/"), OPENAPI_PATH);
  assert.ok(!GUIDE_PATH.includes("/src/internal/"), GUIDE_PATH);
  assert.ok(!out.includes("src/internal"), "the document names a src/internal path");
  assert.ok(doc.info.description.includes("## Connecting an AI assistant: MCP and OAuth"));
});

test("no internal, operator or sensitive endpoint appears in the public document", () => {
  const rows = new Map(readJson(CATALOGUE_PATH).actions.map((a) => [a.key, a]));
  const ops = Object.entries(committed.paths).flatMap(([path, m]) =>
    Object.entries(m).map(([method, op]) => ({ path, method, op })),
  );
  assert.ok(ops.length > 0, "the public API lists at least one operation");
  for (const { path, method, op } of ops) {
    const r = rows.get(op.operationId);
    assert.ok(r, `${op.operationId} is a catalogue row`);
    assert.equal(r.endpoint.expose, true, `${op.operationId} is exposed`);
    assert.equal(r.sensitive, false, `${op.operationId} is not sensitive`);
    assert.ok(!operatorRow(r), `${op.operationId} is not an operator's`);
    assert.ok(
      !NEVER_TOOL_SERVICES.includes(rowService(r)) &&
        !PUBLIC_NEVER_SERVICES.includes(rowService(r)),
      `${op.operationId} is not special category`,
    );
    assert.notEqual(r.riskSource, "unknown");
    assert.notEqual(r.risk, "L4");
    assert.equal(toOpenApiPath(r.endpoint.path), path);
    assert.equal(r.endpoint.method.toLowerCase(), method);
    assert.ok(!/^\/(internal|ops|operator)(\/|$)/.test(path), path);
    assert.deepEqual(
      op.security,
      [{ academyApiKey: [] }],
      `${op.operationId} takes an academy key`,
    );
    for (const p of op.parameters ?? [])
      assert.ok(!/^(tenant|academy|org)/i.test(p.name), `${op.operationId} takes no ${p.name}`);
  }
  assert.doesNotMatch(
    JSON.stringify(committed),
    /amx_[A-Za-z0-9_-]{20,}/,
    "no API key in the document",
  );
});
