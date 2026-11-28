// node --test tools/scripts/role-gate-guard.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCatalogue } from "./action-catalogue.mjs";
import { createFactsReader, loadTypeScript } from "./lib/handler-facts.mjs";
import { roleGateFindings, roleOnlyWrites } from "./role-gate-guard.mjs";
import { LEDGER_PATH, readCatalogue, readLedger } from "./write-permissions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const script = join(here, "role-gate-guard.mjs");

const row = (key, permissionSource, roleGates, extra = {}) => ({
  key,
  endpoint: { method: "POST", path: `/${key}`, expose: true, auth: true, ...extra.endpoint },
  write: extra.write ?? true,
  actors: extra.actors ?? ["user"],
  permissionSource,
  roleGates,
  source: `services/${key}.ts`,
});

// The must-fail fixture: `a.roleOnly` and `a.pendingRole` are writes gated by a role name alone.
const doc = {
  actions: [
    row("a.roleOnly", "none", ["seesAll"]),
    row("a.pendingRole", "none", ["role ==="]),
    row("a.permitted", "literal", ["isAcademyOwner"]),
    row("a.declared", "declared", ["seesAll"]),
    row("a.onNode", "check", ["holdsRole"]),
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
    ["a.roleOnly", "a.pendingRole"],
  );
  const f = roleGateFindings(doc, ledger);
  assert.deepEqual(
    f.map((x) => [x.rule, x.severity]),
    [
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
    mkdirSync(join(dir, "docs/api"), { recursive: true });
    mkdirSync(join(dir, dirname(LEDGER_PATH)), { recursive: true });
    writeFileSync(join(dir, "docs/api/actions.json"), JSON.stringify(doc));
    writeFileSync(join(dir, LEDGER_PATH), JSON.stringify(ledger));
    const red = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(red.status, 1, red.stdout + red.stderr);
    assert.match(red.stderr, /role-name-only-write: a\.roleOnly/);
    assert.match(red.stderr, /role-name-only-write: a\.pendingRole/);

    const fixed = {
      actions: doc.actions.map((a) =>
        a.key === "a.roleOnly" || a.key === "a.pendingRole"
          ? { ...a, permissionSource: "literal" }
          : a,
      ),
    };
    writeFileSync(join(dir, "docs/api/actions.json"), JSON.stringify(fixed));
    const green = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(green.status, 0, green.stdout + green.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
