// node --test packages/academorix/cli/__tests__/api/org-guard-facts.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createFactsReader,
  loadTypeScript,
} from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  createOrgGuardReader,
  ORG_ACTIONS_FILE,
  ORG_GUARDS,
} from "../../src/core/api/functions/org-guard-facts.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ts = loadTypeScript(root);

// ---- a fixture checkout, in memory ---------------------------------------------------------
const ERRORS = `export async function guard<T>(fn: () => Promise<T>): Promise<T> { return fn(); }`;
const GUARD = `export async function requireOrgPermission(id: string, action: string) {
  return { a: { userID: "u" }, org: { id, name: "x" }, reach: new Set<string>() };
}`;
const ACTIONS = `export type OrgAction = "view" | "rename";
const ACTIONS: Readonly<Record<OrgAction, readonly string[]>> = {
  view: ["owner", "admin", "viewer"],
  rename: ["owner", "admin"],
};
export const orgCan = (r: string, a: OrgAction) => ACTIONS[a].includes(r);`;
const ELSEWHERE = `export async function requireOrgPermission(id: string, action: string) { return {}; }`;

/** One handler per name; each case is the body inside `guard(async () => { … })`. */
const CASES = {
  first: `const { a, org } = await requireOrgPermission(req.id, "rename");
      return org.name + a.userID;`,
  bare: `await requireOrgPermission(req.id, "rename");
      return "ok";`,
  assigned: `let m;
      m = await requireOrgPermission(req.id, "rename");
      return m.org.name;`,
  enclosed: `return shape(await requireOrgPermission(req.id, "rename"));`,
  afterRead: `const a = caller();
      const m = await requireOrgPermission(req.id, "rename");
      return m.org.name + a;`,
  underIf: `if (req.id) await requireOrgPermission(req.id, "rename");
      return "ok";`,
  underTry: `try {
        await requireOrgPermission(req.id, "rename");
      } catch {}
      return "ok";`,
  ternary: `const m = req.id ? await requireOrgPermission(req.id, "rename") : null;
      return String(m);`,
  andAnd: `const m = req.id && (await requireOrgPermission(req.id, "rename"));
      return String(m);`,
  notAwaited: `const m = requireOrgPermission(req.id, "rename");
      return String(m);`,
  callInArgs: `const m = await requireOrgPermission(caller().tenantID, "rename");
      return String(m);`,
  unknownAction: `const m = await requireOrgPermission(req.id, "delete_everything");
      return String(m);`,
  computedAction: `const m = await requireOrgPermission(req.id, req.action);
      return String(m);`,
  defaultRuns: `const { a = caller() } = await requireOrgPermission(req.id, "rename");
      return String(a);`,
  sameNameElsewhere: `const m = await other(req.id, "rename");
      return String(m);`,
};

const API = `import { api } from "encore.dev/api";
import { guard } from "#lib/errors";
import { caller } from "#lib/authz";
import { requireOrgPermission } from "../../org/services/org-guard.service";
import { requireOrgPermission as other } from "../services/not-the-guard";
const shape = (x: unknown) => String(x);
${Object.entries(CASES)
  .map(
    ([name, body]) => `export const ${name} = api(
  { expose: true, auth: true, method: "PUT", path: "/organizations/:id/${name}" },
  async (req: { id: string; action: string }) =>
    guard(async () => {
      ${body}
    }),
);`,
  )
  .join("\n")}
export const academyKey = api(
  { expose: true, auth: true, method: "PUT", path: "/things" },
  async (req: { id: string }) =>
    guard(async () => {
      const m = await requireOrgPermission(req.id, "rename");
      requirePermission(caller(), "things.manage");
      return String(m);
    }),
);
`;

const files = {
  "/repo/services/platform/service-kit/errors.ts": ERRORS,
  "/repo/services/platform/service-kit/authz.ts": `export function caller() { return { tenantID: "t" }; }`,
  [`/repo/${ORG_GUARDS.requireOrgPermission.files[0]}`]: GUARD,
  "/repo/services/platform/tenancy/src/modules/tenancy/services/not-the-guard.ts": ELSEWHERE,
  "/repo/services/platform/tenancy/src/modules/tenancy/actions/api.ts": API,
  [`/repo/${ORG_ACTIONS_FILE}`]: ACTIONS,
};
const read = (p) => files[p];
const API_FILE = "/repo/services/platform/tenancy/src/modules/tenancy/actions/api.ts";
const lineOf = (needle) => API.split("\n").findIndex((l) => l.includes(needle)) + 1;
const facts = createFactsReader(ts, { read });
const factsOf = (name) => facts.factsAt(API_FILE, lineOf(`export const ${name} = api(`));

test("an organization guard awaited first declares org:<action>", () => {
  for (const name of ["first", "bare", "assigned", "enclosed"]) {
    const f = factsOf(name);
    assert.deepEqual(f.org, { action: "rename", guard: "requireOrgPermission" }, name);
    assert.deepEqual(f.permission, ["org:rename"], name);
    assert.equal(f.permissionSource, "org", name);
  }
});

test("a guard that can be skipped, caught, preceded or fed by a call declares nothing", () => {
  for (const name of [
    "afterRead",
    "underIf",
    "underTry",
    "ternary",
    "andAnd",
    "notAwaited",
    "callInArgs",
    "defaultRuns",
  ]) {
    const f = factsOf(name);
    assert.equal(f.org, null, name);
    assert.deepEqual(f.permission, [], name);
    assert.equal(f.permissionSource, "none", name);
  }
});

test("only a catalogued action, written as a literal, is taken", () => {
  for (const name of ["unknownAction", "computedAction"]) {
    assert.equal(factsOf(name).org, null, name);
    assert.equal(factsOf(name).permissionSource, "none", name);
  }
});

test("a function of the same name in another file is not the guard", () => {
  const f = factsOf("sameNameElsewhere");
  assert.equal(f.org, null);
  assert.equal(f.permissionSource, "none");
});

test("an academy permission keeps its source; the org permission is listed beside it", () => {
  const f = factsOf("academyKey");
  assert.deepEqual(f.permission, ["org:rename", "things.manage"]);
  assert.equal(f.permissionSource, "literal");
});

test("without the action table no action is taken (fail closed)", () => {
  const without = { ...files, [`/repo/${ORG_ACTIONS_FILE}`]: undefined };
  const reader = createFactsReader(ts, { read: (p) => without[p] });
  const f = reader.factsAt(API_FILE, lineOf("export const first = api("));
  assert.equal(f.org, null);
  assert.equal(f.permissionSource, "none");
});

test("the reader stands alone over a handler node", () => {
  const reader = createOrgGuardReader(ts, { read });
  const sf = ts.createSourceFile(API_FILE, API, ts.ScriptTarget.Latest, true);
  let handler = null;
  const visit = (n) => {
    if (
      !handler &&
      ts.isCallExpression(n) &&
      n.expression.getText(sf) === "api" &&
      n.arguments[0].getText(sf).includes("/organizations/:id/first")
    )
      handler = n.arguments[1];
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.deepEqual(reader.orgGuardOf(API_FILE, handler), {
    action: "rename",
    guard: "requireOrgPermission",
  });
});

test("the organization hub writes of this checkout open with the organization guard", () => {
  const disk = createFactsReader(ts);
  const want = {
    "services/platform/identity/tenancy/src/modules/org/actions/org-site-hub.action.ts": ["saveOrgSiteHub"],
    "services/platform/identity/tenancy/src/modules/org/actions/org-site-hub-domains.action.ts": [
      "addOrgHubDomain",
      "verifyOrgHubDomain",
      "setOrgHubDomainMain",
      "removeOrgHubDomain",
      "emailOrgHubDomainSteps",
    ],
  };
  for (const [file, names] of Object.entries(want)) {
    const path = join(root, file);
    const lines = readFileSync(path, "utf8").split("\n");
    for (const name of names) {
      const line = lines.findIndex((l) => l.startsWith(`export const ${name} = api(`)) + 1;
      assert.ok(line > 0, name);
      const f = disk.factsAt(path, line);
      assert.deepEqual(f.org, { action: "rename", guard: "requireOrgPermission" }, name);
      assert.deepEqual(f.permission, ["org:rename"], name);
      assert.equal(f.permissionSource, "org", name);
    }
  }
});

test("an organization's single sign-on opens with identity's organization guard (manage_sso)", () => {
  assert.deepEqual(ORG_GUARDS.requireOrgPermission.files, [
    "services/platform/identity/tenancy/src/modules/org/services/org-guard.service.ts",
    "services/platform/identity/accounts/src/modules/org/functions/org-guard.function.ts",
  ]);
  const disk = createFactsReader(ts);
  const want = {
    "services/platform/identity/accounts/src/modules/sso/actions/sso.action.ts": [
      "getOrganizationSso",
      "saveOrganizationSso",
      "organizationSsoDomain",
      "testOrganizationSso",
    ],
    "services/platform/identity/accounts/src/modules/identity/actions/scim.action.ts": ["organizationScim"],
    "services/platform/identity/accounts/src/modules/security/events/security-events.event.ts": [
      "organizationSecurityEvents",
    ],
  };
  for (const [file, names] of Object.entries(want)) {
    const path = join(root, file);
    const lines = readFileSync(path, "utf8").split("\n");
    for (const name of names) {
      const line = lines.findIndex((l) => l.startsWith(`export const ${name} = api(`)) + 1;
      assert.ok(line > 0, name);
      const f = disk.factsAt(path, line);
      assert.deepEqual(f.org, { action: "manage_sso", guard: "requireOrgPermission" }, name);
      assert.deepEqual(f.permission, ["org:manage_sso"], name);
    }
  }
});
