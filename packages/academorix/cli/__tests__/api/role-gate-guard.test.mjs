// node --test packages/academorix/cli/__tests__/api/role-gate-guard.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCatalogue } from "../../src/core/scripts/api/action-catalogue.script.mjs";
import {
  createFactsReader,
  loadTypeScript,
} from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  roleGateFindings,
  roleOnlyWrites,
} from "../../src/core/scripts/api/role-gate-guard.script.mjs";
import {
  LEDGER_PATH,
  readCatalogue,
  readLedger,
} from "../../src/core/scripts/api/write-permissions.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../..");
const script = join(here, "../../src/core/scripts/api/role-gate-guard.script.mjs");

const row = (key, permissionSource, roleGates, extra = {}) => ({
  key,
  endpoint: { method: "POST", path: `/${key}`, expose: true, auth: true, ...extra.endpoint },
  write: extra.write ?? true,
  actors: extra.actors ?? ["user"],
  permissionSource,
  roleGates,
  source: `services/${key}.ts`,
});

// The must-fail fixture: `a.roleOnly`, `a.pendingRole` and `a.flagged` are writes gated by a role
// name alone (`a.flagged` reads permissions, but none gates the flow: "flag").
const doc = {
  actions: [
    row("a.roleOnly", "none", ["seesAll"]),
    row("a.pendingRole", "none", ["role ==="]),
    row("a.permitted", "literal", ["isAcademyOwner"]),
    row("a.declared", "declared", ["seesAll"]),
    row("a.onNode", "helper", ["holdsRole"]),
    row("a.flagged", "flag", ["holdsRole"]),
    row("a.org", "org", ["organizationAdmin"]),
    row("a.ops", "none", ["holdsRole"], { actors: ["operator"] }),
    row("a.mine", "none", ["role ==="]),
    row("a.read", "none", ["seesAll"], { write: false }),
    row("a.private", "none", ["seesAll"], { endpoint: { expose: false } }),
    row("a.plain", "none", []),
  ],
};
const ledger = {
  public: {},
  own: { "a.mine": "The caller's own preference row, keyed to the session's user id." },
  operator: {},
  // "pending" is the undeclared-write backlog, never a reason: it does not excuse a role gate.
  pending: ["a.pendingRole", "a.plain"],
};

test("a write gated by a role name alone fails; pending does not excuse it", () => {
  assert.deepEqual(
    roleOnlyWrites(doc, ledger).map((a) => a.key),
    ["a.roleOnly", "a.pendingRole", "a.flagged"],
  );
  const f = roleGateFindings(doc, ledger);
  assert.deepEqual(
    f.map((x) => [x.rule, x.severity]),
    [
      ["role-name-only-write", "error"],
      ["role-name-only-write", "error"],
      ["role-name-only-write", "error"],
    ],
  );
  assert.match(f[0].message, /a\.roleOnly .* only gate is a role name \(seesAll\)/);
  assert.match(f[0].fix, /requirePermission/);
});

test("a permission, an operator guard or a written reason passes; reads and internal calls are out", () => {
  const ok = roleOnlyWrites(doc, ledger).map((a) => a.key);
  for (const k of [
    "a.permitted",
    "a.declared",
    "a.onNode",
    "a.org",
    "a.ops",
    "a.mine",
    "a.read",
    "a.private",
    "a.plain",
  ])
    assert.ok(!ok.includes(k), k);
  const green = roleGateFindings(doc, {
    ...ledger,
    own: {
      ...ledger.own,
      "a.roleOnly": "The caller's own opt-in row, keyed to the session's user id.",
      "a.pendingRole": "The caller's own consent row, keyed to the session's user id.",
      "a.flagged": "The caller's own notification setting, keyed to the session's user id.",
    },
  });
  assert.deepEqual(green, []);
});

test("a catalogue without roleGates facts is refused, not read as clean", () => {
  const stale = {
    actions: doc.actions.map((a) =>
      Object.fromEntries(Object.entries(a).filter(([k]) => k !== "roleGates")),
    ),
  };
  assert.deepEqual(
    roleGateFindings(stale, ledger).map((x) => x.rule),
    ["catalogue-without-role-gates"],
  );
});

test("from source: a role-name-only write handler fails the guard; a permission makes it pass", () => {
  const ts = loadTypeScript(root);
  const SRC = `import { api } from "encore.dev/api";
import { requirePermission, tenantCaller } from "../lib/authz";

export function seesAll(a) {
  return a.grants.some((g) => g.role === "owner" || g.role === "admin");
}

export const rename = api({ expose: true, auth: true, method: "POST", path: "/x/rename" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) throw new Error("only an owner or admin");
  return {};
});

export const archive = api({ expose: true, auth: true, method: "POST", path: "/x/archive" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) throw new Error("only an owner or admin");
  requirePermission(a, "settings.tenant.edit", a.root);
  return {};
});
`;
  const file = "/repo/services/x/api.ts";
  const reader = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const lineOf = (name) => SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1;
  const endpoint = (name, path) => ({
    service: "x",
    endpoint: name,
    kind: "typed",
    methods: ["POST"],
    path,
    expose: true,
    auth: true,
    fields: [],
    response: null,
    source: `services/x/api.ts:${lineOf(name)}`,
  });
  const catalogue = buildCatalogue({
    inventory: { endpoints: [endpoint("rename", "/x/rename"), endpoint("archive", "/x/archive")] },
    factsFor: (r) => reader.factsAt(file, lineOf(r.endpoint)),
  });
  const empty = { public: {}, own: {}, operator: {}, pending: ["x.rename"] };
  assert.deepEqual(
    roleGateFindings(catalogue, empty).map((f) => f.message.split(" ")[0]),
    ["x.rename"],
  );
});

// Must-fail shapes from source: each is a write whose only gate is a role name, written the ways a
// role check hides (role-gate sweep verifier, CTO 28 Nov). Two controls pass beside them.
const SHAPES = `import { api } from "encore.dev/api";
import { can, requirePermission, tenantCaller } from "../lib/authz";
import * as policy from "./policy";
import { isAcademyOwner, seesAcademyGrants } from "./policy";

function seesAll(a) {
  return a.grants.some((g) => g.role === "owner" || g.role === "admin");
}
async function requireManager(a) {
  requirePermission(a, "things.manage", a.root);
}

// (a) find-then-compare on a grant bound from a.grants: find, at, an index
export const findThenCompare = api({ expose: true, auth: true, method: "POST", path: "/x/find" }, async () => {
  const a = tenantCaller();
  const g = a.grants.find((x) => x.scopePath === a.root);
  if (g?.role !== "owner") throw new Error("only the owner");
  return {};
});
export const atThenCompare = api({ expose: true, auth: true, method: "POST", path: "/x/at" }, async () => {
  const a = tenantCaller();
  const first = a.grants.at(0);
  if (!first || first.role !== "admin") throw new Error("only an admin");
  return {};
});
export const indexThenCompare = api({ expose: true, auth: true, method: "POST", path: "/x/index" }, async () => {
  const a = tenantCaller();
  const head = a.grants[0];
  if (head.role !== "owner") throw new Error("only the owner");
  return {};
});

// (b) a destructured grant
export const destructured = api({ expose: true, auth: true, method: "POST", path: "/x/destructured" }, async () => {
  const a = tenantCaller();
  const [{ role }] = a.grants;
  if (role !== "owner") throw new Error("only the owner");
  return {};
});
// (b2) a renamed role binding reads like plain { role }: object, array, for…of, a callback's parameter
export const renamedObject = api({ expose: true, auth: true, method: "POST", path: "/x/renamed-object" }, async () => {
  const a = tenantCaller();
  const { role: r } = a.grants[0];
  if (r !== "admin") throw new Error("only an admin");
  return {};
});
export const renamedArray = api({ expose: true, auth: true, method: "POST", path: "/x/renamed-array" }, async () => {
  const a = tenantCaller();
  const [{ role: r }] = a.grants;
  if (r !== "owner") throw new Error("only the owner");
  return {};
});
export const renamedForOf = api({ expose: true, auth: true, method: "POST", path: "/x/renamed-for-of" }, async () => {
  const a = tenantCaller();
  for (const { role: r } of a.grants) if (r !== "admin") throw new Error("only an admin");
  return {};
});
export const renamedParam = api({ expose: true, auth: true, method: "POST", path: "/x/renamed-param" }, async () => {
  const a = tenantCaller();
  if (!a.grants.some(({ role: r }) => r === "owner")) throw new Error("only the owner");
  return {};
});
// (b3) a role nested under the caller's grants key, destructured in one go or through a local
// (b22 r4 verifier): the path to the binding, not the initializer, names grants
export const nestedRename = api({ expose: true, auth: true, method: "POST", path: "/x/nested-rename" }, async () => {
  const a = tenantCaller();
  const { grants: [{ role: r }] } = a;
  if (r !== "owner") throw new Error("only the owner");
  return {};
});
export const nestedFromCaller = api({ expose: true, auth: true, method: "POST", path: "/x/nested-caller" }, async () => {
  const { grants: [{ role: r }] } = tenantCaller();
  if (r !== "admin") throw new Error("only an admin");
  return {};
});
export const nestedPlain = api({ expose: true, auth: true, method: "POST", path: "/x/nested-plain" }, async () => {
  const a = tenantCaller();
  const { grants: [{ role }] } = a;
  if (role !== "owner") throw new Error("only the owner");
  return {};
});
export const nestedFirst = api({ expose: true, auth: true, method: "POST", path: "/x/nested-first" }, async () => {
  const a = tenantCaller();
  const { grants: [first] } = a;
  if (first.role !== "admin") throw new Error("only an admin");
  return {};
});
export const nestedForOf = api({ expose: true, auth: true, method: "POST", path: "/x/nested-for-of" }, async () => {
  const a = tenantCaller();
  for (const { grants: [{ role: r }] } of [a]) if (r !== "owner") throw new Error("only the owner");
  return {};
});
export const nestedViaLocal = api({ expose: true, auth: true, method: "POST", path: "/x/nested-local" }, async () => {
  const a = tenantCaller();
  const { grants: gs } = a;
  const [{ role: r }] = gs;
  if (r !== "admin") throw new Error("only an admin");
  return {};
});

// (c) the mapped role names asked with .includes / .has
export const mappedIncludes = api({ expose: true, auth: true, method: "POST", path: "/x/includes" }, async () => {
  const a = tenantCaller();
  const roles = a.grants.map((g) => g.role);
  if (!roles.includes("owner")) throw new Error("only the owner");
  return {};
});
export const mappedHas = api({ expose: true, auth: true, method: "POST", path: "/x/has" }, async () => {
  const a = tenantCaller();
  if (!new Set(a.grants.map((g) => g.role)).has("admin")) throw new Error("only an admin");
  return {};
});

// (d) a role helper called through a namespace
export const namespaceHelper = api({ expose: true, auth: true, method: "POST", path: "/x/namespace" }, async () => {
  const a = tenantCaller();
  if (!policy.holdsRole(a, "owner")) throw new Error("only the owner");
  return {};
});

// (e) a role helper handed over as a callback
export const helperCallback = api({ expose: true, auth: true, method: "POST", path: "/x/callback" }, async () => {
  const a = tenantCaller();
  if (![a].every(seesAcademyGrants)) throw new Error("only an owner or admin");
  return {};
});

// (f) a role name OR a permission in one condition: the role alone passes
export const roleOrCan = api({ expose: true, auth: true, method: "POST", path: "/x/role-or-can" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a) && !can(a, "things.manage", a.root)) throw new Error("no");
  return {};
});
export const roleOrAllowed = api({ expose: true, auth: true, method: "POST", path: "/x/role-or-allowed" }, async () => {
  const a = tenantCaller();
  if (!(isAcademyOwner(a) || can(a, "things.manage", a.root))) throw new Error("no");
  return {};
});
export const roleSkipsGate = api({ expose: true, auth: true, method: "POST", path: "/x/role-skips" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) requirePermission(a, "things.manage", a.root);
  return {};
});

// a role gate beside a can() that only fills a flag
export const roleAndFlagCan = api({ expose: true, auth: true, method: "POST", path: "/x/flag" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) throw new Error("only an owner or admin");
  const canEdit = can(a, "things.manage", a.root);
  return { canEdit };
});

// a role gate beside a permission whose refusal is swallowed
export const roleAndSwallowed = api({ expose: true, auth: true, method: "POST", path: "/x/swallowed" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) throw new Error("only an owner or admin");
  await requireManager(a).catch(() => null);
  return {};
});

// controls: both needed (a conjunction), and a gate beside the role
export const roleAndCan = api({ expose: true, auth: true, method: "POST", path: "/x/role-and-can" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a) || !can(a, "things.manage", a.root)) throw new Error("no");
  return {};
});
export const roleAndGate = api({ expose: true, auth: true, method: "POST", path: "/x/role-and-gate" }, async () => {
  const a = tenantCaller();
  if (!seesAll(a)) throw new Error("only an owner or admin");
  await requireManager(a);
  return {};
});
`;
const POLICY = `export function holdsRole(a, role) {
  return a.grants.some((g) => g.role === role);
}
export function isAcademyOwner(a) {
  return !!a.tenantID && holdsRole(a, "owner");
}
export function seesAcademyGrants(a) {
  return !!a.tenantID && (holdsRole(a, "owner") || holdsRole(a, "admin"));
}
`;
const MUST_FAIL = [
  "findThenCompare",
  "atThenCompare",
  "indexThenCompare",
  "destructured",
  "renamedObject",
  "renamedArray",
  "renamedForOf",
  "renamedParam",
  "nestedRename",
  "nestedFromCaller",
  "nestedPlain",
  "nestedFirst",
  "nestedForOf",
  "nestedViaLocal",
  "mappedIncludes",
  "mappedHas",
  "namespaceHelper",
  "helperCallback",
  "roleOrCan",
  "roleOrAllowed",
  "roleSkipsGate",
  "roleAndFlagCan",
  "roleAndSwallowed",
];

/** The catalogue of SHAPES (services/x), read from source like the repository's. */
function shapesCatalogue(ts) {
  const files = { "/repo/services/x/api.ts": SHAPES, "/repo/services/x/policy.ts": POLICY };
  const reader = createFactsReader(ts, { read: (p) => files[p] });
  const lines = SHAPES.split("\n");
  const names = [...SHAPES.matchAll(/^export const (\w+) = api/gm)].map((m) => m[1]);
  const lineOf = (name) => lines.findIndex((l) => l.startsWith(`export const ${name} = api`)) + 1;
  const pathOf = (name) => /path: "([^"]+)"/.exec(lines[lineOf(name) - 1])[1];
  return buildCatalogue({
    inventory: {
      endpoints: names.map((name) => ({
        service: "x",
        endpoint: name,
        kind: "typed",
        methods: ["POST"],
        path: pathOf(name),
        expose: true,
        auth: true,
        fields: [],
        response: null,
        source: `services/x/api.ts:${lineOf(name)}`,
      })),
    },
    factsFor: (r) => reader.factsAt("/repo/services/x/api.ts", lineOf(r.endpoint)),
  });
}

test("must-fail shapes: every hidden role check fails; a conjunction or a real gate passes", () => {
  const ts = loadTypeScript(root);
  const catalogue = shapesCatalogue(ts);
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const failing = roleGateFindings(catalogue, empty).map((f) => f.message.split(" ")[0]);
  assert.deepEqual(failing, MUST_FAIL.map((n) => `x.${n}`).sort());
  const by = Object.fromEntries(catalogue.actions.map((a) => [a.endpoint.path, a]));
  for (const a of catalogue.actions)
    assert.ok(a.roleGates.length > 0, `${a.key} reads no role gate`);
  // The role names each shape hides are read as role gates.
  assert.deepEqual(by["/x/namespace"].roleGates, ["holdsRole", "role ==="]);
  assert.ok(by["/x/callback"].roleGates.includes("seesAcademyGrants"));
  assert.ok(by["/x/role-or-allowed"].roleGates.includes("isAcademyOwner"));
  // A role nested under the caller's grants key is a raw role comparison, however it is reached.
  for (const path of [
    "/x/nested-rename",
    "/x/nested-caller",
    "/x/nested-plain",
    "/x/nested-first",
    "/x/nested-for-of",
    "/x/nested-local",
  ])
    assert.deepEqual(by[path].roleGates, ["role ==="], path);
  // A permission beside a role in one condition, skipped by the role, a flag or swallowed: no gate.
  for (const path of [
    "/x/role-or-can",
    "/x/role-or-allowed",
    "/x/role-skips",
    "/x/flag",
    "/x/swallowed",
  ]) {
    assert.equal(by[path].permissionSource, "flag", path);
    assert.deepEqual(by[path].permission, [], path);
    assert.deepEqual(by[path].permissionChecks, ["things.manage"], path);
  }
  for (const path of ["/x/role-and-can", "/x/role-and-gate"])
    assert.deepEqual(by[path].permission, ["things.manage"], path);
});

test("the repository: no exposed write is gated by a role name alone", () => {
  const findings = roleGateFindings(readCatalogue(root), readLedger(root));
  assert.deepEqual(
    findings.map((f) => `${f.rule}: ${f.message}`),
    [],
  );
});

test("--check exits 1 on a checkout with a role-name-only write, 0 once it names a permission", () => {
  const dir = mkdtempSync(join(tmpdir(), "role-gate-guard-"));
  try {
    mkdirSync(join(dir, "apps/academorix/help/src/internal/api"), { recursive: true });
    mkdirSync(join(dir, dirname(LEDGER_PATH)), { recursive: true });
    writeFileSync(
      join(dir, "apps/academorix/help/src/internal/api/actions.json"),
      JSON.stringify(doc),
    );
    writeFileSync(join(dir, LEDGER_PATH), JSON.stringify(ledger));
    const red = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(red.status, 1, red.stdout + red.stderr);
    assert.match(red.stderr, /role-name-only-write: a\.roleOnly/);
    assert.match(red.stderr, /role-name-only-write: a\.pendingRole/);
    assert.match(red.stderr, /role-name-only-write: a\.flagged/);

    const fixed = {
      actions: doc.actions.map((a) =>
        a.key === "a.roleOnly" || a.key === "a.pendingRole" || a.key === "a.flagged"
          ? { ...a, permissionSource: "literal" }
          : a,
      ),
    };
    writeFileSync(
      join(dir, "apps/academorix/help/src/internal/api/actions.json"),
      JSON.stringify(fixed),
    );
    const green = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(green.status, 0, green.stdout + green.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
