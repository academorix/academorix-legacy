// node --test tools/scripts/action-catalogue.test.mjs  (pnpm api:catalogue:test)
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  actorsOf,
  buildCatalogue,
  catalogueFindings,
  idempotencyOf,
  parseRiskTable,
  render,
  riskOf,
  shapeHash,
  toolName,
  unreadCount,
  writeDecision,
} from "./action-catalogue.mjs";
import { createFactsReader, loadTypeScript } from "./lib/handler-facts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ts = loadTypeScript(root);

// ---- a fixture service, in memory ----------------------------------------------------------
const API = `import { api } from "encore.dev/api";
import { requirePermission, tenantCaller, can } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { announce } from "../lib/realtime/changes";
import { need, requireStaff, saveCore } from "./core";

export const list = api(
  { expose: true, auth: true, method: "GET", path: "/things" },
  async (): Promise<{ items: string[]; canEdit: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "things.view", null);
      return { items: [], canEdit: can(a, "things.manage", null) };
    }),
);

export const create = api(
  { expose: true, auth: true, method: "POST", path: "/things" },
  async (req: CreateThingRequest): Promise<{ id: string }> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(store, a, req.idempotencyKey, async () => {
        requirePermission(a, "things.manage", null);
        await recordAudit(a, a.tenantID, { action: "thing.created", targetType: "thing" });
        await announce(publish());
        return { id: "thg_1" };
      });
    }),
);

export const update = api(
  { expose: true, auth: true, method: "PUT", path: "/things/:id" },
  async (req: { id: string }) => saveCore(req),
);

export const archive = api({ expose: true, auth: true, method: "DELETE", path: "/things/:id" }, archiveHandler);

async function archiveHandler(req: { id: string }) {
  requireStaff();
  return { ok: true };
}

const DESK = "things.desk";
export const desk = api({ expose: true, auth: true, method: "POST", path: "/things/desk" }, async () => {
  const a = tenantCaller();
  requirePermission(a, DESK as never, null);
  need(a, "things.audit");
  if (!can(a, "things.gate", null)) throw new Error("no");
  requirePermission(a, a.staff ? "things.staff" : "things.family", null);
  return { ok: true };
});

export const ping = api({ expose: true, method: "GET", path: "/things/ping" }, async () => ({ ok: true }));
`;
const CORE = `import { requirePermission, tenantCaller } from "../lib/authz";
import { recordAudit } from "./audit-publish";
export function requireStaff() {
  const a = tenantCaller();
  if (!a.staff) throw new Error("no");
}
export function need(a: unknown, perm: string) {
  requirePermission(a, perm as never, null);
  void recordAudit(a, "t", { action: perm === "x" ? "thing.x" : "thing.y" });
}
export async function saveCore(req: { id: string }) {
  const a = tenantCaller();
  requirePermission(a, "things.manage", null);
  await recordAudit(a, a.tenantID, { action: "thing.updated" });
  return { id: req.id };
}
`;
const FILES = { "/repo/services/things/api.ts": API, "/repo/services/things/core.ts": CORE };
const reader = createFactsReader(ts, { read: (p) => FILES[p] });
const lineOf = (needle) => API.split("\n").findIndex((l) => l.includes(needle)) + 1;

const row = (endpoint, method, path, needle, extra = {}) => ({
  service: "things",
  endpoint,
  kind: "typed",
  methods: [method],
  path,
  auth: true,
  expose: true,
  fields: [],
  response: { type: "object", properties: {}, name: `${endpoint}Response` },
  source: `services/things/api.ts:${lineOf(needle)}`,
  ...extra,
});
const IDEM = { name: "idempotencyKey", wireName: "Idempotency-Key", in: "header", required: true };
const inventory = {
  endpoints: [
    row("update", "PUT", "/things/:id", "export const update"),
    row("list", "GET", "/things", "export const list"),
    row("create", "POST", "/things", "export const create", { fields: [IDEM] }),
    row("archive", "DELETE", "/things/:id", "export const archive"),
    row("ping", "GET", "/things/ping", "export const ping", { auth: false }),
    row("intercomIdentity", "GET", "/support/intercom", "export const ping"),
    row("sweep", "POST", "/things.sweep", "export const ping", { expose: false, auth: false }),
  ],
};
const factsFor = (r) => {
  const [file, line] = r.source.split(":");
  return reader.factsAt(`/repo/${file}`, Number(line));
};
const build = (over = {}) =>
  buildCatalogue({
    inventory,
    factsFor,
    registry: { "things.create": { resource: "things", invalidates: ["things"] } },
    riskTable: { "things.view": "L0", "things.manage": "L2" },
    apps: {},
    ...over,
  });
const byKey = (doc) => Object.fromEntries(doc.actions.map((a) => [a.key, a]));

test("a handler's permission, audit action, idempotency and live announce are read from source", () => {
  const a = byKey(build());
  assert.deepEqual(a["things.create"].permission, ["things.manage"]);
  assert.equal(a["things.create"].permissionSource, "literal");
  assert.deepEqual(a["things.create"].audit, ["thing.created"]);
  assert.equal(a["things.create"].idempotency, "required");
  assert.equal(a["things.create"].live, true);
  assert.equal(a["things.create"].input.type, "CreateThingRequest");
  assert.equal(a["things.create"].resource, "things");
  assert.deepEqual(a["things.create"].invalidates, ["things"]);
  assert.equal(a["things.create"].risk, "L2");
});

test("an audit staged through the operation's transaction (`tx.audit`) is read", () => {
  const src = `import { api } from "encore.dev/api";
import { runOp } from "./op";
export const pay = api({ expose: true, auth: true, method: "POST", path: "/pay" }, async () =>
  runOp(async (tx) => {
    await tx.audit({ action: "payment.taken", scopePath: "/" });
    return { ok: true };
  }),
);
`;
  const money = createFactsReader(ts, { read: (p) => ({ "/repo/services/money/api.ts": src })[p] });
  const line = src.split("\n").findIndex((l) => l.includes("export const pay")) + 1;
  assert.deepEqual(money.factsAt("/repo/services/money/api.ts", line).audit, ["payment.taken"]);
});

test("a `can()` that only fills a flag is a check, not the permission", () => {
  const a = byKey(build())["things.list"];
  assert.deepEqual(a.permission, ["things.view"]);
  assert.deepEqual(a.permissionChecks, ["things.manage"]);
  assert.equal(a.risk, "L0");
  assert.equal(a.write, false);
});

test("a permission inside an imported helper is found and marked as such", () => {
  const a = byKey(build())["things.update"];
  assert.deepEqual(a.permission, ["things.manage"]);
  assert.equal(a.permissionSource, "helper");
  assert.deepEqual(a.audit, ["thing.updated"]);
});

test("a named handler is followed; a guard helper is listed when no permission is named", () => {
  const a = byKey(build())["things.archive"];
  assert.deepEqual(a.permission, []);
  assert.equal(a.permissionSource, "none");
  assert.deepEqual(a.guards, ["requireStaff"]);
  assert.equal(a.risk, null);
});

test("constants, bound helper parameters, ternaries and a negated can() are all read", () => {
  const facts = reader.factsAt("/repo/services/things/api.ts", lineOf("export const desk"));
  assert.deepEqual(facts.permission, [
    "things.audit",
    "things.desk",
    "things.family",
    "things.gate",
    "things.staff",
  ]);
  assert.equal(facts.permissionSource, "literal");
  assert.deepEqual(facts.permissionChecks, []);
  assert.deepEqual(facts.audit, ["thing.x", "thing.y"]);
});

test("actors: user, anonymous, service, operator", () => {
  const a = byKey(build());
  assert.deepEqual(a["things.create"].actors, ["user"]);
  assert.deepEqual(a["things.ping"].actors, ["anonymous"]);
  assert.deepEqual(a["things.sweep"].actors, ["service"]);
  assert.deepEqual(actorsOf({ expose: true, auth: true, path: "/ops/x" }, null), ["operator"]);
  assert.deepEqual(
    actorsOf({ expose: true, auth: true, path: "/x" }, { guards: ["requireSupportOperator"] }),
    ["operator"],
  );
});

test("Intercom endpoints are left out; rows are sorted by key; no tool is on", () => {
  const doc = build();
  assert.equal(doc.total, 6);
  assert.ok(!doc.actions.some((a) => /intercom/i.test(a.key)));
  const keys = doc.actions.map((a) => a.key);
  assert.deepEqual(keys, [...keys].sort());
  assert.ok(doc.actions.every((a) => a.tool.default === false));
  assert.equal(byKey(doc)["things.create"].tool.name, "things_create");
  assert.equal(
    toolName("video-analysis", "listSkillChallenges"),
    "video_analysis_list_skill_challenges",
  );
});

test("the output is deterministic and carries the generated header", () => {
  const one = render(build());
  const two = render(build({ inventory: { endpoints: [...inventory.endpoints].reverse() } }));
  assert.equal(one, two);
  assert.match(one, /Generated by tools\/scripts\/action-catalogue\.mjs - do not edit/);
  assert.doesNotMatch(one, /20\d\d-\d\d-\d\d/);
});

test("a duplicate key is refused", () => {
  const twice = { endpoints: [inventory.endpoints[0], inventory.endpoints[0]] };
  assert.throws(() => build({ inventory: twice }), /duplicate action key things\.update/);
});

test("small helpers", () => {
  assert.equal(idempotencyOf({ fields: [IDEM] }), "required");
  assert.equal(idempotencyOf({ fields: [{ ...IDEM, required: false }] }), "optional");
  assert.equal(idempotencyOf({ fields: [] }), "none");
  assert.equal(riskOf(["a", "b"], { a: "L1", b: "L3" }), "L3");
  assert.equal(riskOf(["a"], {}), null);
  assert.deepEqual(parseRiskTable(`export const R = {\n "a.b": "L1",\n 'c.d_e': 'L4',\n};`), {
    "a.b": "L1",
    "c.d_e": "L4",
  });
  assert.equal(shapeHash({ a: 1 }), shapeHash({ a: 1 }));
  assert.notEqual(shapeHash({ a: 1 }), shapeHash({ a: 2 }));
});

test("findings: a write with no permission or guard is reported; nothing blocks", () => {
  const doc = build({
    inventory: {
      endpoints: [row("bare", "POST", "/things/bare", "export const ping")],
    },
  });
  const f = catalogueFindings(doc);
  assert.deepEqual(f.map((x) => x.rule).sort(), [
    "write-without-audit",
    "write-without-idempotency",
    "write-without-permission",
  ]);
  assert.ok(f.every((x) => x.blocking === false));
  const guarded = catalogueFindings(build()).filter((x) => x.message.startsWith("things.archive"));
  assert.ok(!guarded.some((x) => x.rule === "write-without-permission"));
});

test("a tool whose risk is above L2, or unknown, disagrees with the risk scale", () => {
  const doc = build();
  const rows = byKey(doc);
  rows["things.create"].tool.default = true; // L2: allowed by the scale
  rows["things.archive"].tool.default = true; // no permission, unknown risk
  rows["things.list"].risk = "L3";
  rows["things.list"].tool.default = true;
  const bad = catalogueFindings(doc)
    .filter((x) => x.rule === "tool-risk-disagrees")
    .map((x) => x.message.split(" ")[0])
    .sort();
  assert.deepEqual(bad, ["things.archive", "things.list"]);
});

test("a tool switched on by a row is an error finding", () => {
  const doc = build();
  doc.actions[0].tool.default = true;
  assert.ok(
    catalogueFindings(doc).some((x) => x.rule === "tool-on-by-default" && x.severity === "error"),
  );
});

// ---- the write guard: a moved service file must not silently empty the catalogue -------------
const summaryOf = (permission, audit) => ({
  summary: { exposedWritesWithPermission: permission, exposedWritesWithAudit: audit },
  actions: [],
});

test("writeDecision: a row whose handler could not be read refuses the write", () => {
  const doc = build({ factsFor: () => null });
  assert.ok(unreadCount(doc) > 0);
  const d = writeDecision({ doc, committed: null });
  assert.equal(d.ok, false);
  assert.equal(d.unread, unreadCount(doc));
  assert.match(
    d.problems[0],
    /Regenerate the inventory first: node tools\/scripts\/api-inventory\.mjs/,
  );
  // --allow-drop accepts a real drop in a count, never an unread handler.
  assert.equal(writeDecision({ doc, committed: null, allowDrop: true }).ok, false);
});

test("writeDecision: a lower permission or audit count refuses, unless a person allows it", () => {
  const doc = summaryOf(8, 5);
  const was = summaryOf(10, 5);
  const refused = writeDecision({ doc, committed: was });
  assert.equal(refused.ok, false);
  assert.deepEqual(refused.drops, [{ key: "exposedWritesWithPermission", was: 10, now: 8 }]);
  assert.match(refused.problems[0], /exposedWritesWithPermission 10 -> 8/);
  assert.match(refused.problems[0], /--allow-drop/);
  const audit = writeDecision({ doc: summaryOf(10, 3), committed: was });
  assert.equal(audit.ok, false);
  assert.deepEqual(
    audit.drops.map((x) => x.key),
    ["exposedWritesWithAudit"],
  );
  const allowed = writeDecision({ doc, committed: was, allowDrop: true });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.drops.length, 1);
});

test("writeDecision: equal or higher counts, or no committed file, are written", () => {
  const was = summaryOf(10, 5);
  assert.equal(writeDecision({ doc: summaryOf(10, 5), committed: was }).ok, true);
  assert.equal(writeDecision({ doc: summaryOf(12, 9), committed: was }).ok, true);
  assert.equal(writeDecision({ doc: summaryOf(0, 0), committed: null }).ok, true);
  assert.equal(writeDecision({ doc: summaryOf(0, 0), committed: {} }).ok, true);
  const real = build();
  assert.equal(writeDecision({ doc: real, committed: real }).ok, true);
});

test("an unread handler is an error finding that never blocks", () => {
  const f = catalogueFindings(build({ factsFor: () => null })).filter(
    (x) => x.rule === "handler-unread",
  );
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "error");
  assert.equal(f[0].blocking, false);
  assert.equal(catalogueFindings(build()).filter((x) => x.rule === "handler-unread").length, 0);
});
