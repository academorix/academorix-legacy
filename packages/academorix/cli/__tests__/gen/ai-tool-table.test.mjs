// node --test packages/academorix/cli/__tests__/gen/ai-tool-table.test.mjs  (pnpm academorix test gen)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  aiAccessOf,
  buildFromDisk,
  buildTable,
  CASES_PATH,
  countDrift,
  marker,
  PLANTED,
  renderCases,
  renderTable,
  runtimeCheck,
  sampleAnswer,
  sampleValue,
  scaffoldCase,
  TABLE_PATH,
  unsupportedSchemaKeys,
  withScaffoldedCases,
} from "../../src/core/scripts/deploy/ai-tool-table.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

// ---- fixtures --------------------------------------------------------------------------------

function catalogueRow(over = {}) {
  return {
    key: "scheduling.sessionsInRange",
    name: "sessionsInRange",
    service: "scheduling",
    source: "services/academorix/scheduling/src/modules/scheduling/actions/api.action.ts",
    write: false,
    risk: "L1",
    riskSource: "permission",
    sensitive: false,
    actors: ["user"],
    permission: ["sessions.view"],
    endpoint: { expose: true, auth: true, method: "GET", path: "/scheduling/sessions" },
    tool: { name: "scheduling_sessions_in_range", default: false },
    ...over,
  };
}

function manifestRow(over = {}) {
  const { tool = {}, ...rest } = over;
  return {
    key: "scheduling.sessionsInRange",
    kind: "query",
    source: "generated",
    module: "scheduling",
    permission: "sessions.view",
    permissions: ["sessions.view"],
    description: "Lists the sessions between two dates.",
    input: {
      type: "object",
      properties: { from: { type: "string" }, to: { type: "string" } },
      required: ["from", "to"],
      additionalProperties: false,
    },
    effects: [],
    idempotency: "none",
    endpoint: { method: "GET", path: "/scheduling/sessions" },
    toolKind: "read",
    ...rest,
    tool: {
      name: "scheduling_sessions_in_range",
      default: false,
      hints: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      fields: ["sessions[].id", "total"],
      outputSource: "derived",
      ...tool,
    },
  };
}

const table = (rows, catRows = [catalogueRow()]) =>
  buildTable({ manifest: { actions: rows }, catalogue: { actions: catRows } });

// ---- the table -------------------------------------------------------------------------------

test("buildTable: an eligible manifest row becomes an entry with what the runtime needs", () => {
  const { specs, errors } = table([manifestRow()]);
  assert.deepEqual(errors, []);
  assert.deepEqual(specs, [
    {
      name: "scheduling_sessions_in_range",
      key: "scheduling.sessionsInRange",
      source: "services/academorix/scheduling/src/modules/scheduling/actions/api.action.ts",
      kind: "read",
      write: false,
      risk: "L1",
      riskSource: "permission",
      permission: "sessions.view",
      permissions: ["sessions.view"],
      actors: ["user"],
      description: "Lists the sessions between two dates.",
      input: manifestRow().input,
      fields: ["sessions[].id", "total"],
      effects: [],
      hints: manifestRow().tool.hints,
      idempotency: "none",
      method: "GET",
      path: "/scheduling/sessions",
      aiPermission: "schedule.read",
      scope: "schedule.read",
      default: false,
    },
  ]);
});

test("buildTable: hand rows are not generated tools", () => {
  const { specs } = table([manifestRow({ source: "hand", key: "assistant.mcp.book_session" })]);
  assert.deepEqual(specs, []);
});

test("buildTable: any row that would cross a line stops the generation", () => {
  const cases = [
    [[manifestRow()], [catalogueRow({ risk: "L3" })], "denylist"],
    [[manifestRow()], [catalogueRow({ sensitive: true })], "denylist"],
    [
      [manifestRow()],
      [catalogueRow({ source: "services/care/medical/src/modules/medical/actions/api.action.ts" })],
      "denylist",
    ],
    [
      [manifestRow()],
      [catalogueRow({ key: "scheduling.sessionsInRange", name: "exportAll" })],
      "denylist",
    ],
    [[manifestRow({ key: "ghost.row" })], [catalogueRow()], "catalogue"],
    [[manifestRow({ toolKind: "approved_act" })], [catalogueRow()], "kind"],
    [[manifestRow({ tool: { default: true } })], [catalogueRow()], "default"],
    [
      [manifestRow({ input: { type: "object", properties: { scopeId: { type: "string" } } } })],
      [catalogueRow()],
      "tenant_argument",
    ],
    [
      [manifestRow({ input: { type: "object", properties: { consents: { type: "object" } } } })],
      [catalogueRow()],
      "denylist",
    ],
    [
      [
        manifestRow({
          input: {
            type: "object",
            properties: {
              child: { type: "object", properties: { medicalNotes: { type: "string" } } },
            },
          },
        }),
      ],
      [catalogueRow()],
      "denylist",
    ],
    [[manifestRow({ tool: { fields: ["table.rows[][]"] } })], [catalogueRow()], "fields"],
    [[manifestRow({ tool: { fields: ["groups[].label"] } })], [catalogueRow()], "fields"],
    [[manifestRow({ tool: { fields: undefined } })], [catalogueRow()], "fields"],
    [[manifestRow({ tool: { fields: ["athletes[].firstName"] } })], [catalogueRow()], "fields"],
    [[manifestRow({ tool: { fields: ["guardian.email"] } })], [catalogueRow()], "fields"],
    // ACA-2721 D9: an argument whose keys the model would pick (an open map, an untyped value, a
    // bare reference the check can't read) stops the generation too: fail closed.
    [
      [
        manifestRow({
          input: {
            type: "object",
            properties: { values: { type: "object", additionalProperties: { type: "string" } } },
          },
        }),
      ],
      [catalogueRow()],
      "denylist",
    ],
    [
      [manifestRow({ input: { type: "object", properties: { plot: {} } } })],
      [catalogueRow()],
      "denylist",
    ],
    [
      [manifestRow({ input: { type: "object", properties: { a: { $ref: "#/x" } } } })],
      [catalogueRow()],
      "denylist",
    ],
    [
      [
        manifestRow({
          input: { type: "object", properties: { a: { type: "string", $ref: "#/x" } } },
        }),
      ],
      [catalogueRow()],
      "schema",
    ],
    [[manifestRow({ description: " " })], [catalogueRow()], "description"],
  ];
  for (const [rows, cat, rule] of cases) {
    const { specs, errors } = table(rows, cat);
    assert.deepEqual(specs, [], rule);
    assert.equal(errors[0]?.rule, rule, JSON.stringify(errors));
  }
  // Special fields of the row's service (apps/academorix/docs/src/internal/privacy/field-classes.json) are refused too.
  const special = buildTable({
    manifest: { actions: [manifestRow({ tool: { fields: ["sessions[].heightBand"] } })] },
    catalogue: { actions: [catalogueRow()] },
    fieldClasses: {
      services: {
        "academorix/scheduling": { entities: { s: { fields: { heightBand: "special" } } } },
      },
    },
  });
  assert.equal(special.errors[0]?.rule, "fields");
});

test("buildTable: two rows with one tool name stop the generation", () => {
  const second = catalogueRow({ key: "scheduling.other", name: "other" });
  const { errors } = table(
    [manifestRow(), manifestRow({ key: "scheduling.other" })],
    [catalogueRow(), second],
  );
  assert.equal(errors[0]?.rule, "duplicate");
});

test("unsupportedSchemaKeys names what the runtime validator would not check", () => {
  assert.deepEqual(unsupportedSchemaKeys(manifestRow().input), []);
  assert.deepEqual(
    unsupportedSchemaKeys({
      type: "object",
      properties: { a: { type: "string", $ref: "#/a" }, b: { items: { not: {} } } },
      anyOf: [{ if: {} }],
      dependentRequired: {},
    }),
    ["properties.a.$ref", "properties.b.items.not", "anyOf[0].if", "dependentRequired"],
  );
});

test("aiAccessOf: the AI permission and connector scope each tool needs", () => {
  const r = (module, key, kind) => aiAccessOf({ module, key: `${module}.${key}`, kind });
  assert.deepEqual(r("scheduling", "sessionsInRange", "query"), {
    aiPermission: "schedule.read",
    scope: "schedule.read",
  });
  assert.deepEqual(r("people", "athleteProfile", "query"), {
    aiPermission: "athletes.read",
    scope: "people.read",
  });
  assert.deepEqual(r("commerce", "invoiceTotals", "query"), {
    aiPermission: "finance.read",
    scope: "finance.read",
  });
  assert.deepEqual(r("commerce", "myInvoices", "query"), {
    aiPermission: "billing.read",
    scope: "family.read",
  });
  assert.deepEqual(r("tenancy", "branches", "query"), { aiPermission: "answers.ask", scope: null });
  assert.deepEqual(r("attendance", "markAthlete", "action"), {
    aiPermission: "attendance.mark",
    scope: "attendance.write",
  });
  assert.deepEqual(r("scheduling", "bookSession", "action"), {
    aiPermission: "billing.book",
    scope: "family.book",
  });
  assert.deepEqual(r("development", "checkInGoal", "action"), {
    aiPermission: "goals.checkin",
    scope: null,
  });
  // A write no act permission fits has none: offered only while ai.permissions is off.
  assert.deepEqual(r("tenancy", "upsertTeam", "action"), { aiPermission: null, scope: null });
});

test("renderTable is a typed module, one tool per line", () => {
  const { specs } = table([manifestRow()]);
  const out = renderTable(specs);
  assert.match(
    out,
    /^\/\/ Generated by packages\/academorix\/cli\/src\/core\/scripts\/deploy\/ai-tool-table\.mjs/,
  );
  assert.match(
    out,
    /import type \{ GeneratedToolSpec \} from "\.\.\/\.\.\/agent\/functions\/generated";/,
  );
  assert.match(
    out,
    /export const GENERATED_TOOLS: readonly GeneratedToolSpec\[\] = \[\n  \{"name":/,
  );
  assert.equal(out.split("\n").filter((l) => l.startsWith('  {"name"')).length, 1);
});

test("countDrift: the table's rows are the manifest's own generated count", () => {
  const { specs } = table([manifestRow()]);
  assert.equal(countDrift({ summary: { generated: specs.length } }, specs), null);
  assert.match(
    countDrift({ summary: { generated: specs.length + 1 } }, specs),
    /counts 2 generated tools, the table has 1/,
  );
  assert.match(countDrift({}, specs), /no summary\.generated/);
});

// ---- eval cases ------------------------------------------------------------------------------

test("sampleValue fits the schema it was made from", () => {
  assert.deepEqual(sampleValue(manifestRow().input), { from: "x", to: "x" });
  assert.equal(sampleValue({ enum: [null, "b"] }), "b");
  assert.equal(sampleValue({ type: ["null", "integer"], minimum: 3 }), 3);
  assert.equal(sampleValue({ type: "string", minLength: 4, maxLength: 6 }), "xxxx");
  assert.equal(sampleValue({ type: "string", format: "date" }), "2026-12-01");
  assert.deepEqual(sampleValue({ type: "array", items: { type: "boolean" }, minItems: 2 }), [
    true,
    true,
  ]);
  assert.equal(sampleValue({ anyOf: [{ type: "null" }, { type: "number" }] }), 1);
});

test("sampleAnswer marks every text leaf with its own path", () => {
  assert.deepEqual(
    sampleAnswer({
      type: "object",
      properties: {
        total: { type: "integer" },
        sessions: {
          type: "array",
          items: { type: "object", properties: { id: { type: "string" } } },
        },
        blob: { truncated: true },
      },
    }),
    { total: 7, sessions: [{ id: marker("sessions[].id") }], blob: marker("blob") },
  );
});

test("scaffoldCase: a question, valid arguments and an answer with the planted lines", () => {
  const { specs } = table([manifestRow()]);
  const c = scaffoldCase(specs[0], { type: "object", properties: { total: { type: "integer" } } });
  assert.deepEqual(c, {
    tool: "scheduling_sessions_in_range",
    key: "scheduling.sessionsInRange",
    kind: "read",
    question: "Using Academorix, show me sessions in range.",
    args: { from: "x", to: "x" },
    answer: { total: 7, ...PLANTED },
  });
});

test("withScaffoldedCases adds missing cases, never rewrites one, and prunes only when asked", () => {
  const { specs } = table([manifestRow()]);
  const kept = { tool: "scheduling_sessions_in_range", question: "hand-written", args: {} };
  const gone = { tool: "gone_tool", question: "old", args: {} };
  const doc = withScaffoldedCases({ cases: [kept, gone] }, specs, null);
  assert.deepEqual(
    doc.cases.map((c) => [c.tool, c.question]),
    [
      ["gone_tool", "old"],
      ["scheduling_sessions_in_range", "hand-written"],
    ],
  );
  const pruned = withScaffoldedCases({ cases: [kept, gone] }, specs, null, true);
  assert.deepEqual(
    pruned.cases.map((c) => c.tool),
    ["scheduling_sessions_in_range"],
  );
  const fresh = withScaffoldedCases(null, specs, null);
  assert.equal(fresh.cases.length, 1);
  assert.equal(fresh.set, "generated_tools");
  assert.deepEqual(JSON.parse(renderCases(fresh)), fresh);
});

// ---- the repository ------------------------------------------------------------------------

test("the repository's table builds with no refusal, is fresh, and passes the runtime's own check", async () => {
  const { specs, errors } = buildFromDisk(root);
  assert.deepEqual(errors, []);
  assert.ok(specs.length > 100);
  for (const s of specs) assert.equal(s.default, false, s.name);
  assert.equal(readFileSync(join(root, TABLE_PATH), "utf8"), renderTable(specs));
  const cases = JSON.parse(readFileSync(join(root, CASES_PATH), "utf8")).cases;
  assert.deepEqual(await runtimeCheck(root, specs, cases), []);
  // The runtime refuses a planted unsafe entry, so the check is not empty by construction.
  const l3 = { ...specs[0], name: "planted", risk: "L3" };
  assert.equal((await runtimeCheck(root, [l3]))[0]?.rule, "runtime");
});
