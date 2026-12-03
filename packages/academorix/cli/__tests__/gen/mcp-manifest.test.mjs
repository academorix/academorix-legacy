// node --test packages/academorix/cli/__tests__/gen/mcp-manifest.test.mjs  (pnpm academorix test gen)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { toolRowRefusal } from "../../../../../services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts";
import { CATALOGUE_PATH } from "../../src/core/scripts/api/action-catalogue.script.mjs";
import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import { createMessagingReader } from "../../src/core/structure/functions/messaging-facts.mjs";
import {
  buildFromDisk,
  buildManifest,
  cleanDoc,
  denyListRefusal,
  deriveEffects,
  derivedDescription,
  docAtLine,
  EFFECT_TAGS,
  FIELD_CLASSES_PATH,
  HAND_TOOLS,
  HAND_TOOLS_FILE,
  inputFieldNames,
  listingPermission,
  loadInputSchemas,
  MANIFEST_PATH,
  MAX_DESCRIPTION,
  outputFieldNames,
  readHandTools,
  refusedFields,
  refusedRows,
  render,
  tenantInputPaths,
  TOOL_DENYLIST,
  toolHints,
  unknownEffects,
  wireInputSchema,
  wireSchema,
  zodInputSchema,
} from "../../src/core/scripts/deploy/mcp-manifest.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ts = loadTypeScript(root);

// ---- fixtures --------------------------------------------------------------------------------

/** A catalogue row a member may call; override what a test needs. */
function row(over = {}) {
  const { endpoint = {}, ...rest } = over;
  const service = rest.service ?? "facilities";
  const name = rest.name ?? "listThings";
  return {
    key: `${service}.${name}`,
    service,
    name,
    write: false,
    actors: ["user"],
    permission: ["facilities.view"],
    permissionSource: "literal",
    risk: "L1",
    riskSource: "permission",
    idempotency: "none",
    sensitive: false,
    tool: { name: `${service}_${name.replace(/([A-Z])/g, "_$1").toLowerCase()}`, default: false },
    source: `services/academy/${service}/api.ts`,
    ...rest,
    endpoint: {
      method: "GET",
      path: `/${service}/things`,
      kind: "typed",
      expose: true,
      auth: true,
      ...endpoint,
    },
  };
}

const MCP_ROW = row({
  service: "assistant",
  name: "mcp",
  write: null,
  permission: [],
  riskSource: "unknown",
  risk: "L4",
  endpoint: { method: "POST", path: "/assistant/mcp", kind: "raw" },
  source: "services/academorix/assistant/src/modules/connectors/actions/mcp.action.ts",
});

const wireOf = (r, fields = [], response = null, source = null) => ({
  service: r.service,
  endpoint: r.name,
  fields,
  response,
  source: source ?? `${r.source}:10`,
});

function build(rows, extra = {}) {
  return buildManifest({
    catalogue: { actions: rows },
    inventory: { endpoints: extra.wires ?? rows.map((r) => wireOf(r)) },
    ...extra,
  });
}

const HAND_SOURCE = `
const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
export const MCP_TOOL_PERMISSION = { look_up: "billing.read", do_it: "billing.book" };
export const MCP_TOOLS = [
  {
    name: "look_up",
    description: "Look a thing up.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "The thing" } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "do_it",
    description: "Do the thing after the person approves.",
    inputSchema: { type: "object", properties: { id: str, ok: bool }, required: ["id"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
] as const;
`;
const HAND_SPECS = {
  look_up: {
    kind: "query",
    risk: "L1",
    effects: ["financial"],
    idempotency: "none",
    calls: ["facilities.listThings"],
  },
  do_it: {
    kind: "action",
    risk: "L2",
    effects: [],
    idempotency: "required",
    calls: ["facilities.listThings"],
  },
};

// ---- hints -----------------------------------------------------------------------------------

test("toolHints: a query at L0-L1 is read-only, an action never is", () => {
  const q = (risk) => toolHints({ kind: "query", risk, effects: [], idempotency: "none" });
  assert.equal(q("L0").readOnlyHint, true);
  assert.equal(q("L1").readOnlyHint, true);
  assert.equal(q("L2").readOnlyHint, false);
  const a = toolHints({ kind: "action", risk: "L1", effects: [], idempotency: "required" });
  assert.equal(a.readOnlyHint, false);
});

test("toolHints: destructive at L4 or irreversible, open world for external communication", () => {
  assert.equal(
    toolHints({ kind: "action", risk: "L4", effects: [], idempotency: "none" }).destructiveHint,
    true,
  );
  assert.equal(
    toolHints({ kind: "action", risk: "L2", effects: ["irreversible"], idempotency: "none" })
      .destructiveHint,
    true,
  );
  assert.equal(
    toolHints({ kind: "action", risk: "L2", effects: [], idempotency: "none" }).destructiveHint,
    false,
  );
  const open = toolHints({
    kind: "action",
    risk: "L2",
    effects: ["external_communication"],
    idempotency: "none",
  });
  assert.equal(open.openWorldHint, true);
});

test("toolHints: idempotent for a query or a required key, never an optional one", () => {
  const h = (kind, idempotency) => toolHints({ kind, risk: "L2", effects: [], idempotency });
  assert.equal(h("query", "none").idempotentHint, true);
  assert.equal(h("action", "required").idempotentHint, true);
  assert.equal(h("action", "derived").idempotentHint, true);
  assert.equal(h("action", "optional").idempotentHint, false);
  assert.equal(h("action", "none").idempotentHint, false);
});

// ---- effects ---------------------------------------------------------------------------------

test("deriveEffects: financial from a money service, a money word or a …Minor amount", () => {
  assert.deepEqual(
    deriveEffects({
      row: row({
        source: "services/pay/finance/src/modules/finance/actions/api.action.ts",
        name: "listStaff",
      }),
    }),
    ["financial"],
  );
  assert.deepEqual(deriveEffects({ row: row({ name: "myInvoices" }) }), ["financial"]);
  assert.deepEqual(
    deriveEffects({ row: row({ name: "slots" }), outputs: new Set(["priceMinor"]) }),
    ["financial"],
  );
  assert.deepEqual(
    deriveEffects({ row: row({ name: "slots" }), inputs: new Set(["depositMinor"]) }),
    ["financial"],
  );
  assert.deepEqual(deriveEffects({ row: row({ name: "slots" }) }), []);
});

test("deriveEffects: pii from a classed field or a personal name, not a bare `name`", () => {
  const r = row({ name: "slots" });
  assert.deepEqual(deriveEffects({ row: r, outputs: new Set(["name", "capacity"]) }), []);
  assert.deepEqual(deriveEffects({ row: r, outputs: new Set(["athleteName"]) }), ["pii"]);
  assert.deepEqual(
    deriveEffects({ row: r, outputs: new Set(["holderNote"]), personal: new Set(["holderNote"]) }),
    ["pii"],
  );
});

test("deriveEffects: write-only tags stay off reads; declared tags join; Stackra's order", () => {
  const read = row({ name: "cancelledBookings" });
  assert.deepEqual(deriveEffects({ row: read }), []);
  const write = row({
    name: "cancelAndInviteMany",
    write: true,
    endpoint: { method: "POST", path: "/x/cancel" },
  });
  assert.deepEqual(deriveEffects({ row: write }), [
    "external_communication",
    "irreversible",
    "bulk",
  ]);
  assert.deepEqual(deriveEffects({ row: row({ name: "slots" }), declared: ["pii", "financial"] }), [
    "financial",
    "pii",
  ]);
  assert.deepEqual(deriveEffects({ row: row({ name: "teamRoles" }) }), ["security"]);
});

test("unknownEffects names every tag outside EFFECT_TAGS", () => {
  assert.deepEqual(unknownEffects(undefined), []);
  assert.deepEqual(unknownEffects(["pii", "money", 3]), ["money", "3"]);
  assert.deepEqual(unknownEffects("pii"), ["pii"]);
  assert.equal(EFFECT_TAGS.length, 6);
});

test("outputFieldNames and inputFieldNames walk nested shapes; headers are not arguments", () => {
  const names = outputFieldNames({
    type: "object",
    properties: { a: { type: "array", items: { type: "object", properties: { b: {} } } } },
  });
  assert.deepEqual([...names].sort(), ["a", "b"]);
  const inputs = inputFieldNames([
    { name: "id", in: "path", schema: { type: "string" } },
    { name: "idempotencyKey", in: "header", schema: { type: "string" } },
    { name: "price", in: "body", schema: { type: "object", properties: { unitMinor: {} } } },
  ]);
  assert.deepEqual([...inputs].sort(), ["id", "price", "unitMinor"]);
});

// ---- input schemas ---------------------------------------------------------------------------

test("wireSchema: nullable, enums, truncated refs, constraints and unknown types", () => {
  assert.deepEqual(wireSchema({ type: "string", nullable: true }), { type: ["string", "null"] });
  assert.deepEqual(wireSchema({ type: "string", enum: ["a"], nullable: true }), {
    type: ["string", "null"],
    enum: ["a", null],
  });
  assert.deepEqual(wireSchema({ type: "any", nullable: true }), {});
  assert.deepEqual(wireSchema({ anyOf: [{ type: "string" }], nullable: true }), {
    anyOf: [{ anyOf: [{ type: "string" }] }, { type: "null" }],
  });
  assert.deepEqual(wireSchema({ type: "object", ref: "TourText", truncated: true }), {
    title: "TourText",
    type: "object",
  });
  assert.deepEqual(wireSchema({ type: "string", constraints: { MaxLen: "1000", MinLen: "2" } }), {
    type: "string",
    maxLength: 1000,
    minLength: 2,
  });
  assert.deepEqual(wireSchema({ type: "string", constraints: { IsEmail: "" } }), {
    type: "string",
    format: "email",
  });
  assert.deepEqual(
    wireSchema({
      type: "object",
      name: "Wire",
      properties: { a: { type: "number" } },
      required: ["a"],
      additionalProperties: { type: "string" },
    }),
    {
      type: "object",
      properties: { a: { type: "number" } },
      required: ["a"],
      additionalProperties: { type: "string" },
    },
  );
  assert.deepEqual(wireSchema(null), {});
});

test("wireInputSchema: path, query and body by name; headers left out; no undeclared argument", () => {
  assert.deepEqual(
    wireInputSchema([
      { name: "id", wireName: "id", in: "path", required: true, schema: { type: "string" } },
      { name: "q", wireName: "q", in: "query", required: false, schema: { type: "string" } },
      { name: "note", wireName: "note", in: "body", required: true, schema: { type: "string" } },
      {
        name: "idempotencyKey",
        wireName: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string" },
      },
    ]),
    {
      type: "object",
      properties: { id: { type: "string" }, q: { type: "string" }, note: { type: "string" } },
      required: ["id", "note"],
      additionalProperties: false,
    },
  );
  assert.deepEqual(wireInputSchema(), {
    type: "object",
    properties: {},
    additionalProperties: false,
  });
});

test("zodInputSchema: drops $schema, adds path parameters, closes the object", () => {
  const out = zodInputSchema(
    {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: { note: { type: "string" } },
      required: ["note"],
    },
    [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
  );
  assert.deepEqual(out, {
    type: "object",
    properties: { note: { type: "string" }, id: { type: "string" } },
    required: ["note", "id"],
    additionalProperties: false,
  });
  assert.deepEqual(zodInputSchema({ type: "string" }), { type: "string" });
});

test("a real zod 4 schema converts on its input side", () => {
  const { z } = createRequire(join(root, "services/package.json"))("zod");
  const schema = z.object({ name: z.string().max(40), count: z.number().int().default(1) });
  const out = zodInputSchema(schema.toJSONSchema({ io: "input", unrepresentable: "any" }));
  assert.equal(out.$schema, undefined);
  assert.equal(out.type, "object");
  assert.deepEqual(out.required, ["name"]);
  assert.equal(out.properties.name.maxLength, 40);
  assert.equal(out.additionalProperties, false);
});

// ---- descriptions ----------------------------------------------------------------------------

test("cleanDoc: first paragraph, no tags, no wire line, no team references, short is null", () => {
  assert.equal(
    cleanDoc(
      "/**\n * Book one seat for the athlete.\n * Second line.\n *\n * More.\n * @param x\n */",
    ),
    "Book one seat for the athlete. Second line.",
  );
  assert.equal(
    cleanDoc("/** `POST /events/:id/bookings` — one athlete takes a seat on the session. */"),
    "One athlete takes a seat on the session.",
  );
  assert.equal(
    cleanDoc("/** Correct one mark on a register (spec 058 E.13), with a reason (2.61). */"),
    "Correct one mark on a register, with a reason.",
  );
  assert.equal(cleanDoc("/** `GET /commerce/x` — entitlements.view. */"), null);
  assert.equal(cleanDoc(null), null);
  const long = cleanDoc(`/** ${"A sentence that goes on. ".repeat(30)} */`);
  assert.ok(long.length <= MAX_DESCRIPTION);
  assert.ok(long.endsWith("."));
});

test("derivedDescription says a write waits for approval", () => {
  const r = row({ name: "addComment", endpoint: { method: "POST", path: "/x" } });
  assert.match(derivedDescription(r, "action"), /only after the person approves/);
  assert.match(derivedDescription(row(), "query"), /^Reads facilities list things/);
});

test("docAtLine finds the JSDoc above the statement holding the line", () => {
  const text = [
    "/** The file. */",
    "import x from 'y';",
    "",
    "/** Lists the things. */",
    "export const listThings = api(",
    "  { method: 'GET' },",
    "  async () => x,",
    ");",
    "export const other = 1;",
  ].join("\n");
  assert.equal(docAtLine(ts, text, 6), "/** Lists the things. */");
  assert.equal(docAtLine(ts, text, 9), null);
});

test("listingPermission: the only key, the key at the row's risk, or member", () => {
  assert.equal(listingPermission([], "L0"), "member");
  assert.equal(listingPermission(["a.view"], "L1"), "a.view");
  assert.equal(
    listingPermission(["a.manage", "a.view"], "L1", { "a.manage": "L2", "a.view": "L1" }),
    "a.view",
  );
  assert.equal(listingPermission(["b", "c"], "L1", {}), "b");
});

// ---- hand tools ------------------------------------------------------------------------------

test("readHandTools reads the literals, spreads and `as const`, without running the file", () => {
  const { tools, permissions } = readHandTools(ts, HAND_SOURCE);
  assert.deepEqual(
    tools.map((t) => t.name),
    ["look_up", "do_it"],
  );
  assert.deepEqual(tools[0].inputSchema.properties.id, {
    type: "string",
    description: "The thing",
  });
  assert.equal(permissions.do_it, "billing.book");
});

test("readHandTools refuses what is not a literal", () => {
  assert.throws(
    () =>
      readHandTools(
        ts,
        "export const MCP_TOOL_PERMISSION = {}; export const MCP_TOOLS = [makeTool()];",
      ),
    /not a literal/,
  );
  assert.throws(() => readHandTools(ts, "export const MCP_TOOLS = [];"), /MCP_TOOL_PERMISSION/);
});

test("the real hand tools file and HAND_TOOLS name the same tools", () => {
  const { tools, permissions } = readHandTools(
    ts,
    readFileSync(join(root, HAND_TOOLS_FILE), "utf8"),
  );
  assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(HAND_TOOLS).sort());
  for (const t of tools) assert.equal(typeof permissions[t.name], "string");
});

// ---- the manifest ----------------------------------------------------------------------------

test("buildManifest: an eligible read becomes a row with every field the manifest promises", () => {
  const r = row();
  const { doc, errors } = build([r], {
    wires: [
      wireOf(r, [{ name: "q", in: "query", required: false, schema: { type: "string" } }], {
        type: "object",
        properties: { capacity: { type: "number" } },
      }),
    ],
  });
  assert.deepEqual(errors, []);
  assert.equal(doc.actions.length, 1);
  const a = doc.actions[0];
  for (const field of ["key", "permission", "risk", "description", "input", "effects", "tool"])
    assert.ok(field in a, field);
  assert.equal(a.kind, "query");
  assert.equal(a.source, "generated");
  assert.equal(a.permission, "facilities.view");
  assert.equal(a.inputSource, "wire");
  assert.deepEqual(a.input.properties, { q: { type: "string" } });
  assert.equal(a.descriptionSource, "derived");
  assert.deepEqual(a.tool, {
    name: "facilities_list_things",
    default: false,
    hints: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    fields: ["capacity"],
    outputSource: "derived",
  });
  assert.equal(doc.member, "academorix");
  assert.equal(doc.jsonSchemaDialect, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(doc.summary.on, 0);
});

test("buildManifest: refused rows are left out and counted under their refusal", () => {
  const rows = [
    row({ name: "ok" }),
    row({ name: "payAll", risk: "L3", write: true, endpoint: { method: "POST" } }),
    row({ name: "unread", risk: "L4", riskSource: "unknown" }),
    row({
      name: "card",
      source: "services/care/medical/src/modules/medical/actions/api.action.ts",
    }),
    row({ name: "exportThings" }),
    row({ name: "secretThing", sensitive: true }),
    row({ name: "internal", endpoint: { expose: false } }),
    row({ name: "summary", risk: "L2" }),
  ];
  const { doc, errors } = build(rows);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    doc.actions.map((a) => a.key),
    ["facilities.ok"],
  );
  assert.deepEqual(doc.summary.refused, {
    export: 1,
    not_member_endpoint: 1,
    risk_never: 1,
    risk_unread: 1,
    sensitive: 1,
    service_never: 1,
  });
  assert.equal(doc.summary.notToolKind, 1);
});

test("buildManifest: a declared tool on a denylisted row stops the generation", () => {
  const medical = row({
    name: "card",
    source: "services/care/medical/src/modules/medical/actions/api.action.ts",
  });
  const declared = new Map([[medical.key, { meta: { tool: { name: "x", default: false } } }]]);
  const { errors } = build([medical], { declared });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].rule, "denylist");
  assert.match(errors[0].message, /service_never/);
  const l3 = row({
    name: "x",
    risk: "L3",
    tool: { name: "f_x", default: false, description: "d" },
  });
  assert.equal(build([l3]).errors[0].rule, "denylist");
  const readL2 = row({ name: "y", risk: "L2" });
  const declaredRead = new Map([[readL2.key, { meta: { tool: { name: "y" } } }]]);
  assert.equal(build([readL2], { declared: declaredRead }).errors[0].rule, "not-tool-kind");
});

test("buildManifest: a special field in a tool's output allow-list is refused", () => {
  const r = row({
    source: "services/academorix/attendance/src/modules/attendance/actions/api.action.ts",
    tool: { name: "f", default: false, fields: ["uidHash"] },
  });
  const fieldClasses = {
    services: { "academorix/attendance": { entities: { Row: { fields: { uidHash: "secret" } } } } },
  };
  const { errors, doc } = build([r], { fieldClasses });
  assert.equal(doc.actions.length, 0);
  assert.match(errors[0].message, /special_field/);
});

test("buildManifest: meta.effects outside Stackra's tags is refused, inside joins", () => {
  const r = row();
  const bad = build([r], { declared: new Map([[r.key, { meta: { effects: ["money"] } }]]) });
  assert.equal(bad.errors[0].rule, "effect_unknown");
  const good = build([r], { declared: new Map([[r.key, { meta: { effects: ["pii"] } }]]) });
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.doc.actions[0].effects, ["pii"]);
});

test("buildManifest: meta.input becomes the zod JSON Schema, or stops the generation", () => {
  const r = row({
    name: "saveThing",
    write: true,
    idempotency: "required",
    endpoint: { method: "PUT", path: "/f/things/:id" },
  });
  const declared = new Map([
    [r.key, { meta: { input: { file: "./schemas", export: "saveThing" } } }],
  ]);
  const wires = [
    wireOf(r, [{ name: "id", in: "path", required: true, schema: { type: "string" } }]),
  ];
  const inputs = new Map([
    [r.key, { schema: { $schema: "x", type: "object", properties: { note: { type: "string" } } } }],
  ]);
  const { doc, errors } = build([r], { declared, wires, inputs });
  assert.deepEqual(errors, []);
  const a = doc.actions[0];
  assert.equal(a.inputSource, "zod");
  assert.deepEqual(a.input.required, ["id"]);
  assert.equal(a.kind, "action");
  assert.equal(a.toolKind, "approved_act");
  assert.equal(a.tool.hints.readOnlyHint, false);
  assert.equal(a.tool.hints.idempotentHint, true);
  const failed = build([r], { declared, wires, inputs: new Map([[r.key, { error: "boom" }]]) });
  assert.equal(failed.errors[0].rule, "input");
  assert.match(failed.errors[0].message, /boom/);
  assert.equal(failed.doc.actions.length, 0);
});

test("buildManifest: description from meta, then the declaration, then the handler", () => {
  const r = row();
  const doc = "/** Lists every thing the member's branch can book. */";
  const handler = build([r], { docs: () => doc }).doc.actions[0];
  assert.equal(handler.descriptionSource, "handler");
  assert.equal(handler.description, "Lists every thing the member's branch can book.");
  const declared = new Map([[r.key, { doc: "The declaration says what it lists for you." }]]);
  assert.equal(
    build([r], { declared, docs: () => doc }).doc.actions[0].descriptionSource,
    "declaration",
  );
  const meta = new Map([
    [r.key, { doc: "x", meta: { tool: { name: "t", description: "What the model reads." } } }],
  ]);
  const m = build([r], { declared: meta }).doc.actions[0];
  assert.deepEqual([m.description, m.descriptionSource], ["What the model reads.", "meta"]);
});

test("buildManifest: tool names are unique", () => {
  const a = row({ name: "a", tool: { name: "same", default: false } });
  const b = row({ name: "b", tool: { name: "same", default: false } });
  assert.equal(build([a, b]).errors[0].rule, "duplicate");
});

test("buildManifest: hand tools become hand rows with derived hints", () => {
  const { doc, errors } = build([MCP_ROW, row()], {
    hand: readHandTools(ts, HAND_SOURCE),
    handSpecs: HAND_SPECS,
  });
  assert.deepEqual(errors, []);
  const hand = doc.actions.filter((a) => a.source === "hand");
  assert.deepEqual(
    hand.map((a) => a.key),
    ["assistant.mcp.do_it", "assistant.mcp.look_up"],
  );
  const look = hand.find((a) => a.tool.name === "look_up");
  assert.equal(look.permission, "billing.read");
  assert.equal(look.inputSource, "hand");
  assert.equal(look.tool.default, false);
  assert.deepEqual(look.tool.hints, {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  assert.deepEqual(look.endpoint, { method: "POST", path: "/assistant/mcp" });
  assert.equal(doc.summary.hand, 2);
});

test("buildManifest: a hand tool the safety lines refuse stops the generation", () => {
  const source = HAND_SOURCE.replaceAll("look_up", "export_invoices");
  const specs = { ...HAND_SPECS, export_invoices: HAND_SPECS.look_up };
  delete specs.look_up;
  const { errors } = build([MCP_ROW, row()], { hand: readHandTools(ts, source), handSpecs: specs });
  assert.equal(errors[0].rule, "denylist");
  assert.match(errors[0].message, /export/);
});

test("buildManifest: a hand tool may not wrap a refused row", () => {
  const medical = row({
    name: "card",
    source: "services/care/medical/src/modules/medical/actions/api.action.ts",
  });
  const specs = { ...HAND_SPECS, look_up: { ...HAND_SPECS.look_up, calls: [medical.key] } };
  const { errors } = build([MCP_ROW, row(), medical], {
    hand: readHandTools(ts, HAND_SOURCE),
    handSpecs: specs,
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /service_never/);
  const unknown = { ...HAND_SPECS, look_up: { ...HAND_SPECS.look_up, calls: ["nope.nothing"] } };
  assert.equal(
    build([MCP_ROW, row()], { hand: readHandTools(ts, HAND_SOURCE), handSpecs: unknown }).errors[0]
      .rule,
    "hand",
  );
});

test("buildManifest: a hand tool without a spec, a stale spec, or a hint that disagrees", () => {
  const hand = readHandTools(ts, HAND_SOURCE);
  const missing = build([MCP_ROW, row()], { hand, handSpecs: { look_up: HAND_SPECS.look_up } });
  assert.match(missing.errors[0].message, /do_it is in MCP_TOOLS but not in HAND_TOOLS/);
  const stale = build([MCP_ROW, row()], {
    hand,
    handSpecs: { ...HAND_SPECS, gone: HAND_SPECS.look_up },
  });
  assert.match(stale.errors[0].message, /HAND_TOOLS has gone/);
  const destructive = {
    ...HAND_SPECS,
    do_it: { ...HAND_SPECS.do_it, effects: ["irreversible"] },
  };
  const hint = build([MCP_ROW, row()], { hand, handSpecs: destructive });
  assert.equal(hint.errors[0].rule, "hint");
  assert.match(hint.errors[0].message, /destructiveHint: false/);
  const noMcp = build([row()], { hand, handSpecs: HAND_SPECS });
  assert.equal(noMcp.errors[0].rule, "hand");
  const broken = build([row()], { hand: { error: "MCP_TOOLS is not an array" } });
  assert.match(broken.errors[0].message, /could not be read/);
});

test("refusedRows catches a hand edit that adds a refused or unknown row", () => {
  const ok = row();
  const l3 = row({ name: "pay", risk: "L3", write: true });
  const catalogue = { actions: [ok, l3] };
  const input = { type: "object", properties: {}, additionalProperties: false };
  const doc = {
    actions: [
      { key: ok.key, source: "generated", input, tool: { default: false, fields: [] } },
      { key: l3.key, source: "generated", input, tool: { default: false, fields: [] } },
      { key: "ghost.row", source: "generated", input, tool: { default: false, fields: [] } },
      { key: "assistant.mcp.x", source: "hand", tool: { default: false } },
    ],
  };
  assert.deepEqual(refusedRows(doc, catalogue), [
    { key: l3.key, refusal: "risk_never" },
    { key: "ghost.row", refusal: "not_in_catalogue" },
  ]);
  const on = {
    actions: [{ key: ok.key, source: "generated", input, tool: { default: true, fields: [] } }],
  };
  assert.deepEqual(refusedRows(on, catalogue), [{ key: ok.key, refusal: "on_by_default" }]);
});

test("refusedRows catches a tenant argument, a missing allow-list and a field that crosses a line", () => {
  const ok = row();
  const catalogue = { actions: [ok] };
  const input = { type: "object", properties: { id: { type: "string" } } };
  const one = (a) =>
    refusedRows({ actions: [{ key: ok.key, source: "generated", ...a }] }, catalogue);
  assert.deepEqual(one({ input, tool: { default: false, fields: ["id"] } }), []);
  assert.deepEqual(
    one({
      input: {
        type: "object",
        properties: { filter: { type: "object", properties: { scopeId: {} } } },
      },
      tool: { default: false, fields: [] },
    }),
    [{ key: ok.key, refusal: "tenant_argument" }],
  );
  assert.deepEqual(one({ input, tool: { default: false } }), [
    { key: ok.key, refusal: "fields_missing" },
  ]);
  for (const added of [
    "guardians[].email",
    "athleteName",
    "lines[].note",
    "photoUrl",
    "token",
    "taggedAthletes[].name",
    "arrivals[].pickupList[].name",
    "items[].title",
  ])
    assert.deepEqual(
      one({ input, tool: { default: false, fields: ["id", added] } }),
      [{ key: ok.key, refusal: "field_refused" }],
      added,
    );
  // With the inventory, a field the answer schema does not give is refused too.
  const inventory = {
    endpoints: [wireOf(ok, [], { type: "object", properties: { id: { type: "string" } } })],
  };
  const doc = (fields) => ({
    actions: [{ key: ok.key, source: "generated", input, tool: { default: false, fields } }],
  });
  assert.deepEqual(refusedRows(doc(["id"]), catalogue, {}, inventory), []);
  assert.deepEqual(refusedRows(doc(["id", "capacity"]), catalogue, {}, inventory), [
    { key: ok.key, refusal: "field_refused" },
  ]);
});

test("refusedRows catches a hand-added channel write (free text to people outside the app)", () => {
  const send = row({ name: "sendPlan", write: true, risk: "L2", idempotency: "required" });
  const catalogue = { actions: [send] };
  const action = (effects, properties) => ({
    key: send.key,
    source: "generated",
    effects,
    input: { type: "object", properties },
    tool: { default: false, fields: ["id"] },
  });
  const ext = ["external_communication"];
  assert.deepEqual(
    refusedRows(
      { actions: [action(ext, { id: { type: "string" }, note: { type: "string" } })] },
      catalogue,
    ),
    [{ key: send.key, refusal: "channel_text" }],
  );
  assert.deepEqual(
    refusedRows({ actions: [action(ext, { id: { type: "string" } })] }, catalogue),
    [],
  );
});

test("refusedRows catches a hand-added row whose arguments write a consent, pickup or medical note", () => {
  const link = row({ name: "upsertLink", write: true, risk: "L2", idempotency: "required" });
  const catalogue = { actions: [link] };
  const action = (properties) => ({
    key: link.key,
    source: "generated",
    effects: [],
    input: { type: "object", properties },
    tool: { default: false, fields: ["id"] },
  });
  for (const properties of [
    { consents: { type: "object", properties: { photo: { type: "boolean" } } } },
    { guardian: { type: "object", properties: { canPickUp: { type: "boolean" } } } },
    { custodyNote: { type: "string" } },
    { child: { type: "object", properties: { medicalNotes: { type: "string" } } } },
    { marketingConsent: { type: "boolean" } },
    // ACA-2721 D9: keys the model would pick (an academy's custom fields, an untyped plan).
    { values: { type: "object", additionalProperties: { type: "string" } } },
    { customAttributes: { type: "object", additionalProperties: true } },
    { plot: {} },
  ])
    assert.deepEqual(
      refusedRows({ actions: [action(properties)] }, catalogue),
      [{ key: link.key, refusal: "argument_line" }],
      JSON.stringify(properties),
    );
  assert.deepEqual(refusedRows({ actions: [action({ id: { type: "string" } })] }, catalogue), []);
});

// ---- output allow-lists and tenant arguments (ACA-2721) -------------------------------------

test("tenantInputPaths finds a tenant, academy or scope argument at any depth", () => {
  assert.deepEqual(
    tenantInputPaths({ type: "object", properties: { id: { type: "string" } } }),
    [],
  );
  assert.deepEqual(
    tenantInputPaths({
      type: "object",
      properties: {
        scopePath: { type: "string" },
        filter: { type: "object", properties: { academyId: { type: "string" } } },
        rows: { type: "array", items: { type: "object", properties: { tenant_id: {} } } },
      },
    }),
    ["scopePath", "filter.academyId", "rows[].tenant_id"],
  );
});

test("refusedFields judges a bare name or title by where it sits (the ACA-2721 verify)", () => {
  assert.deepEqual(
    refusedFields(
      [
        "taggedAthletes[].name",
        "teams[].name",
        "arrivals[].pickupList[].isGuardian",
        "matches[].name",
      ],
      undefined,
      "walkInLookupEndpoint",
    ),
    [
      { field: "taggedAthletes[].name", refusal: "person_name" },
      { field: "arrivals[].pickupList[].isGuardian", refusal: "safety_line" },
      { field: "matches[].name", refusal: "person_name" },
    ],
  );
  // At the top, the endpoint's name says: a visitor's name is a person's, a venue's a label.
  assert.deepEqual(refusedFields(["name"], undefined, "checkInVisitor"), [
    { field: "name", refusal: "person_name" },
  ]);
  assert.deepEqual(refusedFields(["name"], undefined, "publishVenue"), []);
});

test("refusedFields names each path whose key crosses a line", () => {
  assert.deepEqual(refusedFields(["sessions[].id", "sessions[].title", "count"]), []);
  assert.deepEqual(
    refusedFields(["people[].firstName", "author.email", "notes", "x.passwordHash", ""]),
    [
      { field: "people[].firstName", refusal: "person_name" },
      { field: "author.email", refusal: "contact" },
      { field: "notes", refusal: "free_text" },
      { field: "x.passwordHash", refusal: "secret" },
      { field: "", refusal: "not_a_path" },
    ],
  );
  const special = { special: new Set(["allergies"]), personal: new Set(["homeTown"]) };
  assert.deepEqual(refusedFields(["kids[].allergies", "homeTown"], special), [
    { field: "kids[].allergies", refusal: "special" },
    { field: "homeTown", refusal: "personal" },
  ]);
});

test("buildManifest: a row whose arguments name a tenant or scope is refused, never a tool", () => {
  const scoped = row({ name: "scoped" });
  const declared = row({
    name: "declared",
    tool: { name: "x_declared", default: false, fields: [] },
  });
  const arg = (name) => [{ name, in: "query", required: false, schema: { type: "string" } }];
  const { doc, errors } = build([row(), scoped, declared], {
    wires: [wireOf(row()), wireOf(scoped, arg("scopeId")), wireOf(declared, arg("academy"))],
  });
  assert.deepEqual(
    doc.actions.map((a) => a.key),
    ["facilities.listThings"],
  );
  assert.equal(doc.summary.refused.tenant_argument, 2);
  assert.deepEqual(
    errors.map((e) => [e.key, e.rule]),
    [["facilities.declared", "denylist"]],
  );
});

test("buildManifest: each row's output allow-list leaves out names, contacts, free text and secrets", () => {
  const r = row();
  const response = {
    type: "object",
    properties: {
      sessions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            startsAt: { type: "string" },
            priceMinor: { type: "integer" },
            coachNote: { type: "string" },
            athleteName: { type: "string" },
            athletes: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  athleteId: { type: "string" },
                  name: { type: "string" },
                  dateOfBirth: { type: "string" },
                },
              },
            },
          },
        },
      },
      payer: {
        type: "object",
        properties: { email: { type: "string" }, userId: { type: "string" } },
      },
      photoUrl: { type: "string" },
      inviteToken: { type: "string" },
      allergies: { type: "string" },
      blob: { type: "object", truncated: true, ref: "Blob" },
    },
  };
  const { doc, errors } = build([r], { wires: [wireOf(r, [], response)] });
  assert.deepEqual(errors, []);
  assert.deepEqual(doc.actions[0].tool.fields, [
    "payer.userId",
    "sessions[].athletes[].athleteId",
    "sessions[].id",
    "sessions[].priceMinor",
    "sessions[].startsAt",
    "sessions[].title",
  ]);
  assert.equal(doc.actions[0].tool.outputSource, "derived");
  assert.deepEqual(doc.summary.outputDropped, {
    contact: 2,
    free_text: 1,
    health: 1,
    media: 1,
    person_name: 2,
    secret: 1,
    unknown: 1,
  });
});

test("buildManifest: a channel write is refused, never a tool (message sends and bodies)", () => {
  const write = { write: true, risk: "L2", idempotency: "required" };
  const invite = row({ name: "inviteParent", ...write, endpoint: { method: "POST" } });
  const notify = row({ name: "notifyParents", ...write, endpoint: { method: "POST" } });
  const sendPlan = row({ name: "sharePlan", ...write, endpoint: { method: "POST" } });
  const declared = row({
    name: "publishNews",
    ...write,
    endpoint: { method: "POST" },
    tool: { name: "x_publish_news", default: false, fields: [] },
  });
  const text = (name) => [{ name, in: "body", required: false, schema: { type: "string" } }];
  const { doc, errors } = build([invite, notify, sendPlan, declared], {
    wires: [
      wireOf(invite, [{ name: "id", in: "body", required: true, schema: { type: "string" } }]),
      wireOf(notify, text("subject")),
      wireOf(sendPlan, [], null, "services/venue/facilities/plans.ts:7"),
      wireOf(declared, text("body")),
    ],
    sendsMessages: (wire) => wire?.source === "services/venue/facilities/plans.ts:7",
  });
  // The invite (external, no free text) stays; the notification with a subject, the plan sent
  // through Messages and the declared publish with a body are refused.
  assert.deepEqual(
    doc.actions.map((a) => a.key),
    ["facilities.inviteParent"],
  );
  assert.equal(doc.summary.refused.channel_text, 2);
  assert.equal(doc.summary.refused.message_send, 1);
  assert.deepEqual(
    errors.map((e) => [e.key, e.rule]),
    [["facilities.publishNews", "denylist"]],
  );
});

// ---- ACA-3041: handler-level message_send, the deny list ---------------------------------------

/** An approved write (L2, Idempotency-Key) of `service.name`. */
const writeRow = (service, name) =>
  row({
    service,
    name,
    write: true,
    risk: "L2",
    idempotency: "required",
    permission: [`${service}.manage`],
    endpoint: { method: "POST", path: `/${service}/${name}` },
    source: `services/x/${service}/api.action.ts`,
  });

test("buildManifest: the deny list refuses its rows whatever the handler does; handler-level sends decide the rest", () => {
  // One action file per service: it imports a helper that sends, but only `remind` calls it.
  const files = {
    "/repo/services/x/finance/api.action.ts": `import { api } from "encore.dev/api";
import { notifyStaff } from "./notify";
import { saveRow } from "./rows";
import { gone } from "./missing";
export const saveCategory = api({ method: "POST" }, async () => saveRow());
export const submitExpense = api({ method: "POST" }, async () => saveRow());
export const saveStaffAchievement = api({ method: "POST" }, async () => saveRow());
export const remind = api({ method: "POST" }, async () => notifyStaff());
export const undecided = api({ method: "POST" }, async () => gone());
`,
    "/repo/services/x/finance/notify.ts": `import { messaging } from "~encore/clients";
export async function notifyStaff() { return messaging.startGroup({}); }
`,
    "/repo/services/x/finance/rows.ts": `export async function saveRow() { return { ok: true }; }
`,
    "/repo/services/x/people/api.action.ts": `import { api } from "encore.dev/api";
import { notifyStaff } from "../finance/notify";
import { gone } from "./missing";
export const archiveAthletes = api({ method: "POST" }, async () => ({ archived: 1 }));
export const resend = api({ method: "POST" }, async () => gone());
`,
  };
  const reader = createMessagingReader(ts, { root: "/repo", read: (p) => files[p] });
  const finance = (name, line) => [writeRow("finance", name), line];
  const rows = [
    finance("saveCategory", 5),
    finance("submitExpense", 6),
    finance("saveStaffAchievement", 7),
    finance("remind", 8),
    finance("undecided", 9),
    [writeRow("people", "archiveAthletes"), 4],
    [writeRow("people", "resend"), 5],
  ];
  const { doc, errors } = build(
    rows.map(([r]) => r),
    {
      wires: rows.map(([r, line]) => wireOf(r, [], null, `${r.source}:${line}`)),
      sendsMessages: (wire) => reader(wire?.source ?? ""),
    },
  );
  assert.deepEqual(errors, []);
  // Generated: the two writes whose own handlers don't reach Messages (their file's imports don't
  // count). Each is a write: it runs only after the person approves it.
  assert.deepEqual(
    doc.actions.map((a) => [a.key, a.kind, a.tool.default]),
    [
      ["finance.saveCategory", "action", false],
      ["people.archiveAthletes", "action", false],
    ],
  );
  // Refused: the two payroll / staff-file writes by the deny list (their handlers send nothing),
  // the handler that sends, and the two the reader can't decide (fail closed).
  assert.equal(doc.summary.refused.deny_list, 2);
  assert.equal(doc.summary.refused.message_send, 3);
  assert.equal(reader.decide("services/x/finance/api.action.ts:6").verdict, "none");
  assert.equal(reader.decide("services/x/finance/api.action.ts:8").verdict, "send");
  assert.equal(reader.decide("services/x/finance/api.action.ts:9").verdict, "undecided");
  assert.equal(reader.decide("services/x/people/api.action.ts:5").verdict, "undecided");
});

test("buildManifest: a declared tool on a deny-listed row stops the generation", () => {
  const r = {
    ...writeRow("finance", "submitExpense"),
    tool: { name: "finance_submit_expense", default: false, description: "Submit an expense." },
  };
  const { doc, errors } = build([r], { sendsMessages: () => false });
  assert.deepEqual(doc.actions, []);
  assert.deepEqual(
    errors.map((e) => [e.key, e.rule]),
    [["finance.submitExpense", "denylist"]],
  );
});

test("TOOL_DENYLIST holds the CTO's 2 Dec rulings, each with a known refusal and a reason", () => {
  assert.deepEqual(Object.keys(TOOL_DENYLIST).sort(), [
    "community.requestClipUpload",
    "files.fileStatus",
    "finance.saveStaffAchievement",
    "finance.submitExpense",
    "scheduling.chaseRsvps",
  ]);
  for (const [key, entry] of Object.entries(TOOL_DENYLIST)) {
    assert.ok(["deny_list", "message_send"].includes(entry.refusal), key);
    assert.ok(typeof entry.why === "string" && entry.why.length > 10, key);
    assert.equal(denyListRefusal(key), entry.refusal);
  }
  // A family send in the same step counts as a message send.
  assert.equal(denyListRefusal("scheduling.chaseRsvps"), "message_send");
  assert.equal(denyListRefusal("finance.saveCategory"), null);
  assert.equal(denyListRefusal("toString"), null);
});

test("refusedRows catches a hand-added deny-listed row", () => {
  const r = writeRow("finance", "submitExpense");
  const fake = {
    actions: [
      {
        key: r.key,
        source: "generated",
        input: { type: "object", properties: {} },
        tool: { name: "finance_submit_expense", default: false, fields: [] },
      },
    ],
  };
  assert.deepEqual(refusedRows(fake, { actions: [r] }), [
    { key: "finance.submitExpense", refusal: "deny_list" },
  ]);
});

test("the repository's manifest: the deny list is out, the CTO's come-back writes are in", () => {
  const committed = JSON.parse(readFileSync(join(root, MANIFEST_PATH), "utf8"));
  const keys = new Set(committed.actions.map((a) => a.key));
  for (const key of Object.keys(TOOL_DENYLIST)) assert.equal(keys.has(key), false, key);
  // ACA-3041 and the CTO's 2 Dec comments: back as writes behind approval (none sends to a family
  // in its own handler; the model never approves its own write).
  for (const key of [
    "finance.saveCategory",
    "people.archiveAthletes",
    "people.createTrialSlot",
    "people.decideTrialCandidate",
    "people.convertTrialCandidate",
    "people.recordTrialAttendance",
    "people.inviteTrialCandidate",
    "scheduling.assignSessionCoach",
    "scheduling.saveResource",
    "scheduling.respondRsvp",
  ]) {
    const a = committed.actions.find((x) => x.key === key);
    assert.ok(a, `${key} is a tool`);
    assert.equal(a.kind, "action", key);
    assert.equal(a.tool.default, false, key);
  }
});

test("buildManifest: a declared allow-list may narrow the derived one, never widen it", () => {
  const response = {
    type: "object",
    properties: { id: { type: "string" }, count: { type: "number" }, email: { type: "string" } },
  };
  const narrow = row({
    name: "narrow",
    tool: { name: "f_narrow", default: false, fields: ["id"] },
  });
  const wide = row({
    name: "wide",
    tool: { name: "f_wide", default: false, fields: ["id", "email"] },
  });
  const { doc, errors } = build([narrow, wide], {
    wires: [wireOf(narrow, [], response), wireOf(wide, [], response)],
  });
  assert.deepEqual(
    doc.actions.map((a) => [a.key, a.tool.fields, a.tool.outputSource]),
    [["facilities.narrow", ["id"], "declared"]],
  );
  assert.deepEqual(
    errors.map((e) => [e.key, e.rule]),
    [["facilities.wide", "field_refused"]],
  );
});

// ---- meta.input loading ----------------------------------------------------------------------

test("loadInputSchemas loads the export relative to the service folder and reports failures", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mcp-manifest-"));
  try {
    mkdirSync(join(dir, "services/x"), { recursive: true });
    writeFileSync(
      join(dir, "services/x/schemas.ts"),
      [
        "const schema: { toJSONSchema(p: unknown): object } = {",
        "  toJSONSchema: () => ({ type: 'object', properties: { a: { type: 'string' } } }),",
        "};",
        "export const saveX = schema;",
        "export const notZod = { parse: 1 };",
      ].join("\n"),
    );
    const decl = (input) => ({ dir: "services/x", meta: { input } });
    const declared = new Map([
      ["x.save", decl({ file: "./schemas", export: "saveX" })],
      ["x.wrong", decl({ file: "./schemas", export: "notZod" })],
      ["x.missing", decl({ file: "./nope", export: "saveX" })],
      ["x.bare", decl({ file: "@academorix/forms", export: "saveX" })],
      ["x.shape", decl("saveX")],
      ["x.none", { dir: "services/x", meta: {} }],
    ]);
    const out = await loadInputSchemas(dir, declared, declared.keys());
    assert.deepEqual(out.get("x.save"), {
      schema: { type: "object", properties: { a: { type: "string" } } },
    });
    assert.match(out.get("x.wrong").error, /not a zod 4 schema/);
    assert.match(out.get("x.missing").error, /no file/);
    assert.match(out.get("x.bare").error, /not relative/);
    assert.match(out.get("x.shape").error, /not \{ file, export \}/);
    assert.equal(out.has("x.none"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- the repository ------------------------------------------------------------------------

test("the repository's manifest builds with no refusal, and every row is a tool the lines allow", async () => {
  const { doc, errors } = await buildFromDisk(root);
  assert.deepEqual(errors, []);
  const catalogue = JSON.parse(readFileSync(join(root, CATALOGUE_PATH), "utf8"));
  const byKey = new Map(catalogue.actions.map((a) => [a.key, a]));
  assert.ok(doc.summary.generated > 0);
  assert.equal(doc.summary.hand, Object.keys(HAND_TOOLS).length);
  for (const a of doc.actions) {
    assert.equal(a.tool.default, false, a.key);
    assert.ok(["L0", "L1", "L2"].includes(a.risk), a.key);
    assert.ok(typeof a.permission === "string" && a.permission, a.key);
    assert.ok(typeof a.description === "string" && a.description, a.key);
    assert.equal(a.input.type, "object", a.key);
    assert.ok(
      a.effects.every((e) => EFFECT_TAGS.includes(e)),
      a.key,
    );
    assert.deepEqual(Object.keys(a.tool.hints).sort(), [
      "destructiveHint",
      "idempotentHint",
      "openWorldHint",
      "readOnlyHint",
    ]);
    if (a.source === "generated") {
      assert.equal(toolRowRefusal(byKey.get(a.key)), null, a.key);
      assert.ok(Array.isArray(a.tool.fields), a.key);
      assert.deepEqual(tenantInputPaths(a.input), [], a.key);
    }
  }
  const fieldClasses = JSON.parse(readFileSync(join(root, FIELD_CLASSES_PATH), "utf8"));
  const inventory = JSON.parse(
    readFileSync(join(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const committed = JSON.parse(readFileSync(join(root, MANIFEST_PATH), "utf8"));
  assert.deepEqual(refusedRows(committed, catalogue, fieldClasses, inventory), []);
  assert.equal(typeof render(doc), "string");
  assert.ok(pathToFileURL(join(root, MANIFEST_PATH)).href.endsWith("mcp-manifest.json"));
});
