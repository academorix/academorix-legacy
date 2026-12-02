// node --test packages/academorix/cli/__tests__/api/action-catalogue.test.mjs  (pnpm academorix test api)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  actorsOf,
  applyDeclaration,
  buildCatalogue,
  catalogueFindings,
  declarationReadFindings,
  idempotencyOf,
  parseRiskTable,
  readToolSensitive,
  RISK_LEVELS,
  RISK_SOURCES,
  render,
  resolveRisk,
  riskOf,
  rowsWithoutRisk,
  shapeHash,
  summarize,
  toolName,
  UNKNOWN_RISK,
  unreadCount,
  writeDecision,
} from "../../src/core/scripts/api/action-catalogue.script.mjs";
import {
  declaredIndex,
  readDeclarations,
  readDeclarationsFrom,
} from "../../src/core/api/functions/declaration-facts.function.mjs";
import {
  createFactsReader,
  loadTypeScript,
  ROLE_NAMES,
} from "../../src/core/api/functions/handler-facts.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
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
  if (!can(a, "things.gate", a.root)) throw new Error("no");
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
  // no permission with a level and no meta.risk: unknown, so L4 (ACA-2720)
  assert.equal(a.risk, "L4");
  assert.equal(a.riskSource, "unknown");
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

test("requireOn / allowedOn are the record forms of requirePermission / can", () => {
  const src = `import { api } from "encore.dev/api";
import { tenantCaller } from "../lib/authz";
import { allowedOn, requireOn } from "../lib/relations";
const mayEdit = (a: unknown, t: unknown) =>
  allowedOn(a, "things.manage", t) || allowedOn(a, "things.site", t);
export const pin = api({ expose: true, auth: true, method: "POST", path: "/things/pin" }, async () => {
  const a = tenantCaller();
  requireOn(a, "things.pin", { type: "thing", id: "t", scopePath: "r", ownerIds: [] });
  if (!allowedOn(a, "things.gate", { type: "thing", id: "t", scopePath: "r", ownerIds: [] })) throw new Error("no");
  return { ok: true };
});
export const save = api({ expose: true, auth: true, method: "PUT", path: "/things/save" }, async () => {
  const a = tenantCaller();
  if (!mayEdit(a, {})) throw new Error("no");
  return { ok: true };
});
`;
  const file = "/repo/services/rel/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? src : undefined) });
  const at = (needle) => src.split("\n").findIndex((l) => l.includes(needle)) + 1;
  const pin = r.factsAt(file, at("export const pin"));
  assert.deepEqual(pin.permission, ["things.gate", "things.pin"]);
  assert.equal(pin.permissionSource, "literal");
  assert.deepEqual(pin.guards, []);
  // An either-of inside a helper whose answer the handler throws on decides the throw: both keys
  // gate (one of them is needed), read through the helper.
  const save = r.factsAt(file, at("export const save"));
  assert.deepEqual(save.permission, ["things.manage", "things.site"]);
  assert.equal(save.permissionSource, "helper");
  assert.deepEqual(save.permissionChecks, []);
});

test("holdsAsStaff() asks anywhere in the academy: a check, never the permission (ACA-2649)", () => {
  // The record-node rule, narrow form (CTO 28 Nov, FIG-88): a grant on one branch must not decide
  // a write about another branch's record, so a negated holdsAsStaff is only a check too.
  const SRC = `import { api } from "encore.dev/api";
import { holdsAsStaff, tenantCaller } from "../lib/authz";

export const coach = api({ expose: true, auth: true, method: "POST", path: "/c" }, async () => {
  const a = tenantCaller();
  if (!holdsAsStaff(a, "things.enter")) throw new Error("no");
  return { peek: holdsAsStaff(a, "things.peek") };
});
`;
  const file = "/repo/services/c/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const line = SRC.split("\n").findIndex((l) => l.includes("export const coach")) + 1;
  const facts = r.factsAt(file, line);
  assert.deepEqual(facts.permission, []);
  assert.equal(facts.permissionSource, "flag");
  assert.deepEqual(facts.permissionChecks, ["things.enter", "things.peek"]);
});

test("allowedOn() is read like can() on an object; requireOn() is its gate", () => {
  const SRC = `import { api } from "encore.dev/api";
import { tenantCaller } from "../lib/authz";
import { allowedOn, requireOn } from "../lib/relations";

export const onObject = api({ expose: true, auth: true, method: "POST", path: "/o" }, async () => {
  const a = tenantCaller();
  const team = { type: "team", id: "t", scopePath: "x.t", ownerIds: ["t"] };
  requireOn(a, "things.request", team);
  if (!allowedOn(a, "things.edit", team)) throw new Error("no");
  return { peek: allowedOn(a, "things.peek", team) };
});
`;
  const file = "/repo/services/o/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const line = SRC.split("\n").findIndex((l) => l.includes("export const onObject")) + 1;
  const facts = r.factsAt(file, line);
  assert.deepEqual(facts.permission, ["things.edit", "things.request"]);
  assert.equal(facts.permissionSource, "literal");
  assert.deepEqual(facts.permissionChecks, ["things.peek"]);
  assert.deepEqual(facts.guards, []);
});

test("a can() whose answer decides a throw or a return is the permission, through callbacks, helpers and locals", () => {
  const SRC = `import { api } from "encore.dev/api";
import { can, tenantCaller } from "../lib/authz";
import { allowedOn } from "../lib/relations";
import { resolvePermissions, toIamGrants } from "../lib/iam";

async function options(a, teams) {
  const out = [];
  const mine = teams.filter((t) => allowedOn(a, "things.view", { type: "team", id: t.id, scopePath: t.path, ownerIds: [t.id] }));
  for (const t of mine) out.push({ id: t.id });
  return out;
}
function viewOf(a, r) {
  const decide = can(a, "things.decide", r.path);
  return { id: r.id, can: { decide } };
}
function checkDecision(view) {
  return view.can.decide ? null : "you can't decide this";
}

export const everyNode = api({ expose: true, auth: true, method: "POST", path: "/g/every" }, async (req) => {
  const a = tenantCaller();
  if (!req.nodes.every((n) => can(a, "things.grant", n))) throw new Error("no");
  return {};
});
export const listed = api({ expose: true, auth: true, method: "POST", path: "/g/listed" }, async (req) => {
  const a = tenantCaller();
  const opt = (await options(a, req.teams)).find((o) => o.id === req.id);
  if (!opt) throw new Error("no");
  return {};
});
export const viewed = api({ expose: true, auth: true, method: "POST", path: "/g/viewed" }, async (req) => {
  const a = tenantCaller();
  const view = viewOf(a, req.row);
  const why = checkDecision(view);
  if (why) throw new Error(why);
  return {};
});
export const localKey = api({ expose: true, auth: true, method: "POST", path: "/g/local" }, async (req) => {
  const a = tenantCaller();
  const perm = req.clinical ? "things.edit" : "things.manage";
  if (!can(a, perm, req.path)) throw new Error("no");
  return {};
});
export const permissionSet = api({ expose: true, auth: true, method: "POST", path: "/g/set" }, async () => {
  const a = tenantCaller();
  if (!resolvePermissions(toIamGrants(a), a.root).mayHave("things.peek")) throw new Error("no");
  return {};
});
export const flagged = api({ expose: true, auth: true, method: "POST", path: "/g/flag" }, async (req) => {
  const a = tenantCaller();
  const canEdit = can(a, "things.edit", req.path);
  return { canEdit };
});
`;
  const file = "/repo/services/g/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const at = (name) =>
    r.factsAt(file, SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1);
  assert.deepEqual(at("everyNode").permission, ["things.grant"]);
  assert.equal(at("everyNode").permissionSource, "literal");
  assert.deepEqual(at("listed").permission, ["things.view"]);
  assert.equal(at("listed").permissionSource, "helper");
  assert.deepEqual(at("viewed").permission, ["things.decide"]);
  assert.deepEqual(at("localKey").permission, ["things.edit", "things.manage"]);
  assert.deepEqual(at("permissionSet").permission, ["things.peek"]);
  const flagged = at("flagged");
  assert.deepEqual(flagged.permission, []);
  assert.equal(flagged.permissionSource, "flag");
  assert.deepEqual(flagged.permissionChecks, ["things.edit"]);
});

test("resolvePermissions(…).mayHave / .has gate in a refusal; a refused predicate helper's answer gates", () => {
  const SRC = `import { api } from "encore.dev/api";
import { resolvePermissions } from "@academorix/iam";
import { tenantCaller } from "../lib/authz";

const canManage = (a) => resolvePermissions(toIamGrants(a), a.root).mayHave("things.manage");
const seesAll = (a) =>
  resolvePermissions(toIamGrants(a), a.root).has("things.view") ||
  resolvePermissions(toIamGrants(a), a.root).has("things.manage");
function mayHave(a, permission) {
  return resolvePermissions(toIamGrants(a), a.root).mayHave(permission);
}
function staffAnd(a) {
  return mayHave(a, "things.staff") && resolvePermissions(toIamGrants(a), a.root).has("things.both");
}
function twoAnswers(a, own) {
  if (own) return true;
  return mayHave(a, "things.other");
}

export const manage = api({ expose: true, auth: true, method: "POST", path: "/m" }, async () => {
  const a = tenantCaller();
  if (!canManage(a)) throw new Error("no");
  const p = resolvePermissions(toIamGrants(a), a.root);
  if (!p.has("things.local")) throw new Error("no");
  if (!staffAnd(a) || !mayHave(a, "things.view")) {
    throw new Error("no");
  }
  return { all: seesAll(a), peek: p.mayHave("things.peek") };
});
export const paths = api({ expose: true, auth: true, method: "POST", path: "/p" }, async () => {
  const a = tenantCaller();
  if (!canManage(a)) return { family: true };
  if (!seesAll(a)) throw new Error("no");
  if (!twoAnswers(a, false)) throw new Error("no");
  return { family: false };
});
`;
  const file = "/repo/services/m/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const at = (name) =>
    r.factsAt(file, SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1);
  // A helper answering one permission, asked in a refusal, gates it; so do a local permission set's
  // key and every arm of an `&&` answer, through a helper that binds the key.
  const manage = at("manage");
  assert.deepEqual(manage.permission, [
    "things.both",
    "things.local",
    "things.manage",
    "things.staff",
    "things.view",
  ]);
  assert.equal(manage.permissionSource, "literal");
  assert.deepEqual(manage.permissionChecks, ["things.peek"]);
  // A helper's answer that decides a return or a throw gates (the reader's rule since batch 21):
  // `if (!helper(a)) return …`, an either-of answer and a helper with several answers all decide
  // the flow, so their keys are the permission, read through the helpers.
  const paths = at("paths");
  assert.deepEqual(paths.permission, ["things.manage", "things.other", "things.view"]);
  assert.equal(paths.permissionSource, "helper");
  assert.deepEqual(paths.permissionChecks, []);
});

test("a gate inside a .catch() that lets the refusal go never counts: it is listed as a check, the source is flag", () => {
  const SRC = `import { api } from "encore.dev/api";
import { can, requirePermission, tenantCaller } from "../lib/authz";

async function coachOnly(a) {
  if (!can(a, "things.coach", a.root)) throw new Error("no");
  requireCoachRoster(a);
  return a;
}
async function staffOnly(a) {
  requirePermission(a, "things.staff");
  return a;
}
const ignore = () => undefined;
const rethrow = (e) => {
  throw e;
};

export const swallowed = api({ expose: true, auth: true, method: "POST", path: "/s" }, async () => {
  const a = tenantCaller();
  const coach = await coachOnly(a).catch(() => null);
  const staff = await staffOnly(a).catch(ignore);
  return { coach, staff };
});

export const logged = api({ expose: true, auth: true, method: "POST", path: "/l" }, async () => {
  const a = tenantCaller();
  return coachOnly(a).catch((e) => {
    console.log(e);
    return null;
  });
});

export const kept = api({ expose: true, auth: true, method: "POST", path: "/k" }, async () => {
  const a = tenantCaller();
  await staffOnly(a).catch(rethrow);
  return coachOnly(a).catch((e) => {
    if (e) throw e;
    return null;
  });
});
`;
  const file = "/repo/services/c/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const at = (name) =>
    r.factsAt(file, SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1);

  const swallowed = at("swallowed");
  assert.deepEqual(swallowed.permission, []);
  assert.equal(swallowed.permissionSource, "flag");
  assert.deepEqual(swallowed.permissionChecks, ["things.coach", "things.staff"]);
  assert.deepEqual(swallowed.guards, []);

  const logged = at("logged");
  assert.deepEqual(logged.permission, []);
  assert.deepEqual(logged.permissionChecks, ["things.coach"]);

  // A handler that throws the refusal on keeps the gate.
  const kept = at("kept");
  assert.deepEqual(kept.permission, ["things.coach", "things.staff"]);
  assert.equal(kept.permissionSource, "helper");
  assert.deepEqual(kept.guards, ["requireCoachRoster"]);
});

test("role-name gates are read as roleGates; a role on another record or a permission helper is not", () => {
  const SRC = `import { api } from "encore.dev/api";
import { can, resolvePermissions, tenantCaller } from "../lib/authz";

const OWNER = "owner";
function holdsRole(a, role) {
  return a.grants.some((g) => g.role === role);
}
const seesAll = (a) => resolvePermissions(a, null).has("teams.view");
const ownerOrAdmin = (a) => a.grants.some((g) => ["owner", "admin"].includes(g.role));

export const byHelper = api({ expose: true, auth: true, method: "POST", path: "/h" }, async () => {
  const a = tenantCaller();
  if (!holdsRole(a, "admin")) throw new Error("no");
  return {};
});

export const byRaw = api({ expose: true, auth: true, method: "POST", path: "/r" }, async () => {
  const a = tenantCaller();
  if (!a.grants.some((g) => OWNER === g.role)) throw new Error("no");
  if (a.grants[0].role !== "coach") throw new Error("no");
  return {};
});

export const byList = api({ expose: true, auth: true, method: "POST", path: "/l" }, async () => {
  const a = tenantCaller();
  if (!ownerOrAdmin(a)) throw new Error("no");
  return {};
});

export const data = api({ expose: true, auth: true, method: "POST", path: "/d" }, async (req) => {
  const a = tenantCaller();
  const owners = req.members.filter((m) => m.role === "owner").length;
  const chat = req.history.filter((h) => h.role === "user");
  if (!seesAll(a)) throw new Error("no");
  return { owners, chat };
});
`;
  const file = "/repo/services/r/api.ts";
  const r = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const at = (name) =>
    r.factsAt(file, SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1);

  // The helper by name, and the raw comparison inside it (its role bound to "admin" at the call).
  assert.deepEqual(at("byHelper").roleGates, ["holdsRole", "role ==="]);
  assert.equal(at("byHelper").permissionSource, "none");
  // A constant on either side, and a role read straight off the caller's grants.
  assert.deepEqual(at("byRaw").roleGates, ["role ==="]);
  // A role-gate helper with a role list.
  assert.deepEqual(at("byList").roleGates, ["ownerOrAdmin", "role ==="]);
  // A member being counted, a chat turn's role, and a `seesAll` that asks a permission: none is a
  // role-name gate on the caller.
  assert.deepEqual(at("data").roleGates, []);
});

test("ROLE_NAMES covers every iam role in roles.ts", () => {
  const text = readFileSync(
    resolve(root, "packages/academorix/iam/src/core/permissions/roles.ts"),
    "utf8",
  );
  const body = text.slice(text.indexOf("export const ACADEMORIX_ROLES"));
  const keys = [...body.slice(0, body.indexOf("\n});")).matchAll(/^ {2}([a-z_]+): \{/gm)].map(
    (m) => m[1],
  );
  assert.ok(keys.includes("owner") && keys.includes("admin") && keys.length >= 10, keys.join());
  for (const k of keys) assert.ok(ROLE_NAMES.has(k), `${k} is missing from ROLE_NAMES`);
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

test("every inventory row is an action; rows are sorted by key; no tool is on", () => {
  const doc = build();
  assert.equal(doc.total, 6);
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
  assert.match(one, /Generated by pnpm academorix api catalogue - do not edit/);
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
    "risk-unknown",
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
    /Regenerate the inventory first: node packages\/academorix\/cli\/bin\/academorix\.mjs api inventory/,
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

// ---- declared endpoints (encore-gen declarations): permission, audit, idempotency, meta ------
const SERVICE_FILE = `import { defineService } from "../../lib/kit/declaration";
export const declaration = defineService({ name: "things", summary: "things", middlewares: [], handWritten: { endpoints: [] } });
`;
const CREATE_FILE = `import { defineAction } from "../../../lib/kit/declaration";
export const create = defineAction({
  key: "thing.create",
  doc: "Create.",
  endpoint: { method: "POST", path: "/things" },
  permission: { key: "things.manage", scope: null },
  idempotency: { op: "create" },
  audit: { action: "thing.created" },
  input: "Idem & CreateThingRequest",
  output: "{ id: string }",
  typeImports: [],
  handler: { file: "../things", export: "createHandler" },
  meta: {
    risk: "L3",
    live: false,
    tool: { name: "things_make", default: false, description: "Add a thing." },
  },
});
`;
const LIST_FILE = `import { defineQuery } from "../../../lib/kit/declaration";
export const list = defineQuery({
  key: "thing.list",
  doc: null,
  endpoint: { method: "GET", path: "/things" },
  permission: { key: "things.view", scope: null },
  input: null,
  output: "{ items: string[]; canEdit: boolean }",
  typeImports: [],
  handler: { file: "../things", export: "listHandler" },
  meta: {
    risk: "L0",
    actors: ["user", "agent"],
    app: "facilities",
    resource: "thing_list",
    invalidates: ["thing_summary"],
    sensitive: true,
  },
});
`;
const UPDATE_FILE = `import { defineAction } from "../../../lib/kit/declaration";
export const update = defineAction({
  key: "thing.update",
  doc: null,
  endpoint: { method: "PUT", path: "/things/:id" },
  permission: { key: "things.other", scope: null },
  idempotency: { op: "update:{req.id}" },
  audit: { action: "thing.updated" },
  input: "{ id: string }",
  output: "{ id: string }",
  typeImports: [],
  handler: { file: "../things", export: "updateHandler" },
});
`;
const declare = (extra = {}) =>
  declaredIndex(
    readDeclarationsFrom({
      ts,
      files: {
        "services/g/things/src/service.declaration.ts": SERVICE_FILE,
        "services/g/things/actions/create.action.ts": CREATE_FILE,
        "services/g/things/queries/list.query.ts": LIST_FILE,
        ...extra,
      },
    }),
  ).index;
const withDeclared = (over = {}) => {
  const findings = [];
  const doc = build({ declared: declare(), findings, ...over });
  return { doc, findings, rows: byKey(doc) };
};

test("a declared write takes permission, audit and idempotency from its declaration", () => {
  const { rows } = withDeclared();
  const a = rows["things.create"];
  assert.deepEqual(a.permission, ["things.manage"]);
  assert.equal(a.permissionSource, "declared");
  assert.deepEqual(a.audit, ["thing.created"]);
  assert.equal(a.idempotency, "required");
  assert.deepEqual(a.permissionChecks, []);
});

test("meta wins: risk over the permission-risk table, actors, app, live, sensitive, tool, resource", () => {
  const { rows } = withDeclared();
  const create = rows["things.create"];
  assert.equal(create.risk, "L3"); // the table says L2
  assert.equal(create.live, false); // the handler announces, meta says no
  assert.deepEqual(create.tool, {
    name: "things_make",
    default: false,
    description: "Add a thing.",
  });
  assert.equal(create.resource, "things"); // meta has none: the registry's stays
  const list = rows["things.list"];
  assert.deepEqual(list.actors, ["user", "agent"]);
  assert.equal(list.app, "facilities");
  assert.equal(list.resource, "thing_list");
  assert.deepEqual(list.invalidates, ["thing_summary"]);
  assert.equal(list.sensitive, true);
  assert.equal(list.risk, "L0");
  assert.deepEqual(list.permission, ["things.view"]);
  // a check that is not the permission stays a check
  assert.deepEqual(list.permissionChecks, ["things.manage"]);
  assert.equal(list.permissionSource, "declared");
  assert.equal(list.write, false);
});

test("a meta risk that differs from the permission-risk table is a warn finding, and meta wins", () => {
  const { findings } = withDeclared();
  const f = findings.filter((x) => x.rule === "meta-risk-disagrees");
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "warn");
  assert.equal(f[0].blocking, false);
  assert.match(
    f[0].message,
    /things\.create: meta\.risk is L3 but the permission-risk table says L2/,
  );
  assert.equal(findings.filter((x) => x.rule === "declaration-disagrees").length, 0);
});

test("rows without a declaration keep today's reading, byte for byte", () => {
  const plain = byKey(build());
  const { rows } = withDeclared();
  for (const key of Object.keys(plain))
    if (!["things.create", "things.list"].includes(key))
      assert.deepEqual(rows[key], plain[key], key);
  // and the declared rows differ only in the fields the declaration decides
  for (const key of ["things.create", "things.list"]) {
    const changed = Object.keys(plain[key]).filter(
      (k) => JSON.stringify(plain[key][k]) !== JSON.stringify(rows[key][k]),
    );
    for (const k of changed)
      assert.ok(
        [
          "permissionSource",
          "risk",
          "riskSource",
          "live",
          "tool",
          "actors",
          "app",
          "resource",
          "invalidates",
          "sensitive",
        ].includes(k),
        `${key}.${k}`,
      );
  }
  assert.deepEqual(rows["things.list"].permission, plain["things.list"].permission);
  assert.deepEqual(rows["things.create"].permission, plain["things.create"].permission);
  assert.deepEqual(rows["things.create"].audit, plain["things.create"].audit);
});

test("a wrapper that does not do what its declaration says is an error finding that never blocks", () => {
  const findings = [];
  const doc = build({
    declared: declare({ "services/g/things/actions/update.action.ts": UPDATE_FILE }),
    findings,
  });
  const f = findings.filter((x) => x.rule === "declaration-disagrees");
  assert.ok(f.length >= 1);
  assert.ok(f.every((x) => x.severity === "error" && x.blocking === false));
  assert.ok(f.every((x) => x.path === "services/things/api.ts"));
  const permission = f.filter((x) => /permission things\.other/.test(x.message));
  assert.equal(permission.length, 1);
  assert.match(
    permission[0].message,
    /things\.update: the declaration \(services\/g\/things\/actions\/update\.action\.ts\) says permission things\.other but the generated wrapper does not check it/,
  );
  // update's wrapper delegates to a helper and has no key on the wire: the replay is named too
  assert.ok(f.some((x) => /does not replay/.test(x.message)));
  // the row still reads, as a declared row, with what the declaration and the helper both say
  const a = byKey(doc)["things.update"];
  assert.equal(a.permissionSource, "declared");
  assert.deepEqual(a.permission, ["things.manage", "things.other"]);
});

test("a declared audit action, method, path or replay that the wrapper or wire lacks is named", () => {
  const rowCreate = inventory.endpoints.find((e) => e.endpoint === "create");
  const decl = declare().get("things.create");
  const call = (over, wire = rowCreate) =>
    applyDeclaration({
      row: wire,
      facts: factsFor(wire),
      decl: { ...decl, ...over },
      riskTable: {},
    }).findings.map((x) => x.message);
  assert.deepEqual(call({}), []);
  assert.match(
    call({ audit: "thing.other" })[0],
    /audit action thing\.other but the generated wrapper does not record it/,
  );
  assert.match(call({ method: "PATCH" })[0], /PATCH but the inventory has POST/);
  assert.match(call({ path: "/other" })[0], /path \/other but the inventory has \/things/);
  assert.match(
    call({ permission: { member: true, keys: [], scope: null } })[0],
    /permission "member" but the generated wrapper checks a permission/,
  );
  assert.match(call({ kind: "query" })[0], /a query but the generated wrapper replays/);
  assert.match(
    call({}, { ...rowCreate, fields: [] })[0],
    /idempotent write but its request has no Idempotency-Key header/,
  );
});

test("a declared op takes the wire's required or optional key; with no key on the wire it is required", () => {
  const optional = {
    ...inventory,
    endpoints: inventory.endpoints.map((e) =>
      e.endpoint === "create" ? { ...e, fields: [{ ...IDEM, required: false }] } : e,
    ),
  };
  assert.equal(
    byKey(build({ declared: declare(), inventory: optional }))["things.create"].idempotency,
    "optional",
  );
  const none = {
    ...inventory,
    endpoints: inventory.endpoints.map((e) => (e.endpoint === "create" ? { ...e, fields: [] } : e)),
  };
  assert.equal(
    byKey(build({ declared: declare(), inventory: none }))["things.create"].idempotency,
    "required",
  );
});

test("a row whose handler was not found stays unread even when it is declared", () => {
  const findings = [];
  const doc = build({ declared: declare(), factsFor: () => null, findings });
  assert.equal(byKey(doc)["things.create"].permissionSource, "unread");
  assert.equal(unreadCount(doc), doc.total);
  assert.equal(writeDecision({ doc, committed: null }).ok, false);
  assert.equal(findings.filter((x) => x.rule === "declaration-disagrees").length, 0);
});

test("a declared endpoint the inventory does not have is a warn finding", () => {
  const ghost = `import { defineQuery } from "../../../lib/kit/declaration";
export const ghost = defineQuery({ key: "thing.ghost", doc: null, endpoint: { method: "GET", path: "/ghost" }, permission: "member", input: null, output: "{}", typeImports: [], handler: { file: "../x", export: "y" } });
`;
  const findings = [];
  build({ declared: declare({ "services/g/things/queries/ghost.query.ts": ghost }), findings });
  const f = findings.filter((x) => x.rule === "declaration-not-in-inventory");
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "warn");
  assert.match(f[0].message, /things\.ghost is declared but the inventory has no such endpoint/);
});

test("an invalid meta value is ignored with a warn finding", () => {
  const decl = declare().get("things.create");
  const create = inventory.endpoints.find((e) => e.endpoint === "create");
  const { patch, findings } = applyDeclaration({
    row: create,
    facts: factsFor(create),
    decl: { ...decl, meta: { risk: "L9", actors: [], app: 3, invalidates: "x", tool: {} } },
    riskTable: { "things.manage": "L2" },
  });
  assert.equal(patch.risk, "L2");
  assert.equal("actors" in patch, false);
  assert.equal("app" in patch, false);
  assert.deepEqual(
    findings.map((x) => x.rule),
    [
      "declaration-invalid",
      "declaration-invalid",
      "declaration-invalid",
      "declaration-invalid",
      "declaration-invalid",
    ],
  );
  assert.ok(findings.every((x) => x.severity === "warn" && x.blocking === false));
});

test("a declaration that turns a tool on is caught by the existing tool findings", () => {
  const files = {
    "services/g/things/actions/create.action.ts": CREATE_FILE.replace(
      "default: false",
      "default: true",
    ),
  };
  const doc = build({ declared: declare(files) });
  assert.equal(byKey(doc)["things.create"].tool.default, true);
  assert.ok(
    catalogueFindings(doc).some((x) => x.rule === "tool-on-by-default" && x.severity === "error"),
  );
});

test("the output with declarations is deterministic", () => {
  const one = render(withDeclared().doc);
  const two = render(
    build({ declared: declare(), inventory: { endpoints: [...inventory.endpoints].reverse() } }),
  );
  assert.equal(one, two);
});

test("declaration read problems become warn findings that never block", () => {
  const read = readDeclarationsFrom({
    ts,
    files: {
      "services/g/things/src/service.declaration.ts": SERVICE_FILE,
      "services/g/things/actions/create.action.ts": CREATE_FILE.replace(
        'key: "things.manage"',
        "key: KEY",
      ),
    },
  });
  const f = declarationReadFindings(read, ["things.create"]);
  // encore-gen's reader refuses the whole service once (G8, a non-literal value): one finding
  assert.deepEqual(f.map((x) => x.rule).sort(), [
    "declaration-duplicate",
    "declaration-unreadable",
  ]);
  assert.ok(f.every((x) => x.severity === "warn" && x.blocking === false));
  const unreadable = f.find((x) => x.rule === "declaration-unreadable");
  assert.equal(unreadable.path, "services/g/things/actions/create.action.ts");
  assert.ok(Number.isInteger(unreadable.line));
});

test("the committed catalogue: every declared endpoint of the repository is a declared row", () => {
  const { index } = declaredIndex(readDeclarations(root, ts));
  // Whatever is declared on this branch (V3 converts one service per piece; none on the base yet).
  const committed = JSON.parse(
    readFileSync(resolve(root, "apps/academorix/docs/src/internal/api/actions.json"), "utf8"),
  );
  const rows = byKey(committed);
  for (const [key, decl] of index) {
    assert.ok(rows[key], `${key} has a catalogue row`);
    assert.equal(rows[key].permissionSource, "declared", key);
    assert.deepEqual(rows[key].permission, [...rows[key].permission].sort(), key);
    for (const k of decl.permission.keys)
      assert.ok(rows[key].permission.includes(k), `${key} ${k}`);
    if (decl.audit) assert.ok(rows[key].audit.includes(decl.audit), `${key} audit`);
  }
});

// ---- every row has a risk (ACA-2720) --------------------------------------------------------
test("resolveRisk: a read level keeps its source; anything else is unknown and L4", () => {
  assert.equal(UNKNOWN_RISK, "L4");
  assert.deepEqual(RISK_SOURCES, ["permission", "declared", "unknown"]);
  assert.deepEqual(resolveRisk("L1", "permission"), { risk: "L1", riskSource: "permission" });
  assert.deepEqual(resolveRisk("L0", "declared"), { risk: "L0", riskSource: "declared" });
  assert.deepEqual(resolveRisk(null, null), { risk: "L4", riskSource: "unknown" });
  assert.deepEqual(resolveRisk(undefined, undefined), { risk: "L4", riskSource: "unknown" });
  // a level with no source, or a source with no level, or a level off the scale: unknown
  assert.deepEqual(resolveRisk("L1", null), { risk: "L4", riskSource: "unknown" });
  assert.deepEqual(resolveRisk(null, "permission"), { risk: "L4", riskSource: "unknown" });
  assert.deepEqual(resolveRisk("L9", "declared"), { risk: "L4", riskSource: "unknown" });
  assert.deepEqual(resolveRisk("L2", "guessed"), { risk: "L4", riskSource: "unknown" });
});

const withDesk = {
  endpoints: [...inventory.endpoints, row("desk", "POST", "/things/desk", "export const desk")],
};

test("every fixture row has a risk from L0 to L4, and its source says where it came from", () => {
  const rows = byKey(build({ inventory: withDesk }));
  for (const a of Object.values(rows)) {
    assert.ok(RISK_LEVELS.includes(a.risk), a.key);
    assert.ok(RISK_SOURCES.includes(a.riskSource), a.key);
  }
  assert.deepEqual(
    [rows["things.create"].risk, rows["things.create"].riskSource],
    ["L2", "permission"],
  );
  assert.deepEqual(
    [rows["things.list"].risk, rows["things.list"].riskSource],
    ["L0", "permission"],
  );
  // a permission inside a helper is still the permission: update reads L2 from things.manage
  assert.deepEqual(
    [rows["things.update"].risk, rows["things.update"].riskSource],
    ["L2", "permission"],
  );
  // no permission (a guard only), anonymous, internal: nothing to read, so unknown and L4
  for (const key of ["things.archive", "things.ping", "things.sweep"])
    assert.deepEqual([rows[key].risk, rows[key].riskSource], ["L4", "unknown"], key);
  // a permission the table has no level for: unknown too, never a guess from a neighbour
  const desk = rows["things.desk"];
  assert.ok(desk.permission.length > 0);
  assert.deepEqual([desk.risk, desk.riskSource], ["L4", "unknown"]);
  // the key order of a row is stable: riskSource sits right after risk
  const keys = Object.keys(rows["things.create"]);
  assert.equal(keys.indexOf("riskSource"), keys.indexOf("risk") + 1);
});

test("a declared meta.risk is the row's risk with the source declared, even with no permission", () => {
  const ONLY_META = `import { defineQuery } from "../../../lib/kit/declaration";
export const archive = defineQuery({
  key: "thing.archive",
  doc: null,
  endpoint: { method: "DELETE", path: "/things/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "{ ok: boolean }",
  typeImports: [],
  handler: { file: "../things", export: "archiveHandler" },
  meta: { risk: "L1" },
});
`;
  const rows = byKey(
    build({ declared: declare({ "services/g/things/queries/archive.query.ts": ONLY_META }) }),
  );
  assert.deepEqual(
    [rows["things.archive"].risk, rows["things.archive"].riskSource],
    ["L1", "declared"],
  );
  assert.deepEqual(
    [rows["things.create"].risk, rows["things.create"].riskSource],
    ["L3", "declared"],
  );
  // a declared row with no meta at all keeps the table's level, read from its permission
  const plainDecl = byKey(
    build({ declared: declare({ "services/g/things/actions/update.action.ts": UPDATE_FILE }) }),
  )["things.update"];
  assert.deepEqual([plainDecl.risk, plainDecl.riskSource], ["L2", "permission"]);
});

test("a declared row whose meta.risk is invalid and whose permission has no level is unknown, L4", () => {
  const decl = declare().get("things.create");
  const create = inventory.endpoints.find((e) => e.endpoint === "create");
  const { patch } = applyDeclaration({
    row: create,
    facts: factsFor(create),
    decl: { ...decl, meta: { risk: "high" } },
    riskTable: {},
  });
  assert.equal(patch.risk, null);
  assert.equal(patch.riskSource, null);
  assert.deepEqual(resolveRisk(patch.risk, patch.riskSource), {
    risk: "L4",
    riskSource: "unknown",
  });
});

test("the summary counts: no row without a risk; read and unknown add up to the total", () => {
  const doc = build();
  const s = doc.summary;
  assert.equal(s.withoutRisk, 0);
  assert.equal(s.withRisk, doc.total);
  assert.equal(s.withRiskRead + s.withRiskUnknown, doc.total);
  assert.equal(s.withRiskRead, 3); // create, list and update, read from their permissions
  assert.deepEqual(s.riskBySource, { permission: 3, declared: 0, unknown: doc.total - 3 });
  assert.equal(
    Object.values(s.riskByLevel).reduce((x, y) => x + y, 0),
    doc.total,
  );
  assert.equal(s.riskByLevel.L4, doc.total - 3);
  // a row with no risk (a hand edit) is counted, never hidden
  const broken = doc.actions.map((a, i) => (i === 0 ? { ...a, risk: null } : a));
  assert.equal(summarize(broken).withoutRisk, 1);
});

test("a row without a risk refuses the write and the check, and is an error finding", () => {
  const doc = build();
  assert.deepEqual(rowsWithoutRisk(doc), []);
  assert.equal(writeDecision({ doc, committed: null }).ok, true);
  doc.actions[0].risk = null;
  doc.actions[1].risk = "L7";
  assert.deepEqual(rowsWithoutRisk(doc), [doc.actions[0].key, doc.actions[1].key]);
  const d = writeDecision({ doc, committed: null, allowDrop: true });
  assert.equal(d.ok, false);
  assert.match(d.problems.join("\n"), /2 action row\(s\) have no risk from L0 to L4/);
  const f = catalogueFindings(doc).filter((x) => x.rule === "risk-missing");
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "error");
});

test("the unknown rows are one info finding with their count by actor", () => {
  const doc = build({ inventory: withDesk });
  const f = catalogueFindings(doc).filter((x) => x.rule === "risk-unknown");
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "info");
  // archive and desk: user; ping: anonymous; sweep: internal (not exposed)
  assert.match(f[0].message, /^4 row\(s\) have no permission with a level and no meta\.risk/);
  assert.match(f[0].message, /count as L4 and are never a tool/);
  assert.match(f[0].message, /anonymous 1, internal 1, user 2/);
  // a permission with no level is still named on its own row
  assert.ok(
    catalogueFindings(doc).some(
      (x) => x.rule === "permission-without-risk" && x.message.startsWith("things.desk"),
    ),
  );
});

test("unknown means L4: a tool on an unknown row disagrees even if the level was hand-lowered", () => {
  const doc = build();
  const rows = byKey(doc);
  rows["things.archive"].tool.default = true;
  rows["things.archive"].risk = "L0"; // a hand edit: the source still says nobody read it
  const bad = catalogueFindings(doc).filter((x) => x.rule === "tool-risk-disagrees");
  assert.deepEqual(
    bad.map((x) => x.message.split(" ")[0]),
    ["things.archive"],
  );
});

test("withRiskRead is a guarded count: fewer read risks refuse the write unless allowed", () => {
  const was = { summary: { withRiskRead: 10 }, actions: [] };
  const fewer = writeDecision({
    doc: { summary: { withRiskRead: 9 }, actions: [] },
    committed: was,
  });
  assert.equal(fewer.ok, false);
  assert.deepEqual(fewer.drops, [{ key: "withRiskRead", was: 10, now: 9 }]);
  assert.equal(
    writeDecision({
      doc: { summary: { withRiskRead: 9 }, actions: [] },
      committed: was,
      allowDrop: true,
    }).ok,
    true,
  );
});

test("parseRiskTable reads organization keys (org:<action>) next to academy keys", () => {
  assert.deepEqual(
    parseRiskTable(
      `export const O = {\n  "org:manage_sso": "L3",\n  "org:view": "L0",\n  "a.b": "L1",\n};`,
    ),
    { "org:manage_sso": "L3", "org:view": "L0", "a.b": "L1" },
  );
  const rows = byKey(
    build({
      inventory: { endpoints: [row("list", "GET", "/things", "export const list")] },
      riskTable: { "things.view": "L1" },
    }),
  );
  assert.equal(rows["things.list"].risk, "L1");
});

test("the committed catalogue: 0 rows without a risk, every unknown row is L4", () => {
  const committed = JSON.parse(
    readFileSync(resolve(root, "apps/academorix/docs/src/internal/api/actions.json"), "utf8"),
  );
  assert.equal(committed.summary.withoutRisk, 0);
  assert.equal(committed.summary.withRisk, committed.total);
  assert.deepEqual(rowsWithoutRisk(committed), []);
  for (const a of committed.actions) {
    assert.ok(RISK_SOURCES.includes(a.riskSource), a.key);
    if (a.riskSource === "unknown") assert.equal(a.risk, "L4", a.key);
  }
  assert.equal(committed.summary.withRiskRead + committed.summary.withRiskUnknown, committed.total);
});

test("the repository's permission-risk table gives a level to every organization action", () => {
  const table = parseRiskTable(
    readFileSync(
      resolve(root, "packages/academorix/iam/src/core/permissions/permission-risk.ts"),
      "utf8",
    ),
  );
  const orgText = readFileSync(
    resolve(root, "packages/academorix/domain/src/core/platform/organizations.ts"),
    "utf8",
  );
  const actions = [...orgText.matchAll(/^\s*\|\s*"([a-z_]+)"/gm)].map((m) => m[1]);
  assert.ok(actions.includes("manage_sso"));
  for (const action of actions) assert.ok(table[`org:${action}`], `org:${action}`);
});

// ---- the tool-sensitive list is a committed input (ACA-3145) --------------------------------
const TOOL_SENSITIVE = ".generated/tool-sensitive-endpoints.json";

test("the tool-sensitive list is committed, sorted, and matches the committed catalogue (ACA-3145)", () => {
  // Tracked, so a clean checkout can run `api catalogue --check` (it was lost once under the
  // ignored .generated/ folder when the structure transplant moved it there).
  execFileSync("git", ["ls-files", "--error-unmatch", TOOL_SENSITIVE], {
    cwd: root,
    stdio: "pipe",
  });
  const doc = JSON.parse(readFileSync(resolve(root, TOOL_SENSITIVE), "utf8"));
  assert.deepEqual(
    doc.keys,
    [...new Set(doc.keys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const repoInventory = JSON.parse(
    readFileSync(resolve(root, "apps/e2e/src/__tests__/api/inventory.json"), "utf8"),
  );
  const keys = readToolSensitive(root, repoInventory);
  const rows = byKey(
    JSON.parse(
      readFileSync(resolve(root, "apps/academorix/docs/src/internal/api/actions.json"), "utf8"),
    ),
  );
  // Every listed endpoint is a sensitive row; a sensitive row not listed says meta.sensitive.
  for (const key of keys) assert.equal(rows[key]?.sensitive, true, key);
  const { index } = declaredIndex(readDeclarations(root, ts));
  for (const entry of Object.values(rows))
    if (entry.sensitive && !keys.has(entry.key))
      assert.equal(index.get(entry.key)?.meta?.sensitive, true, entry.key);
});

test("readToolSensitive refuses a missing list and a key that names no endpoint", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-sensitive-"));
  const fakeInventory = { endpoints: [{ service: "ai", endpoint: "generate" }] };
  assert.throws(() => readToolSensitive(dir, fakeInventory), /missing or has no `keys`.*committed/);
  mkdirSync(join(dir, ".generated"));
  writeFileSync(join(dir, TOOL_SENSITIVE), JSON.stringify({ keys: ["ai.generate", "ai.gone"] }));
  assert.throws(() => readToolSensitive(dir, fakeInventory), /names no endpoint: ai\.gone/);
  writeFileSync(join(dir, TOOL_SENSITIVE), JSON.stringify({ keys: ["ai.generate"] }));
  assert.deepEqual([...readToolSensitive(dir, fakeInventory)], ["ai.generate"]);
});
