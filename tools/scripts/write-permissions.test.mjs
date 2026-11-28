// node --test tools/scripts/write-permissions.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCatalogue } from "./action-catalogue.mjs";
import { createFactsReader, loadTypeScript } from "./lib/handler-facts.mjs";
import {
  LEDGER_PATH,
  prune,
  writePermissionFindings,
  writePermissionSummary,
} from "./write-permissions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "write-permissions.mjs");
const repoRoot = resolve(here, "../..");

const row = (key, permissionSource, extra = {}) => ({
  key,
  endpoint: { method: "POST", path: `/${key}`, expose: true, auth: true, ...extra.endpoint },
  write: extra.write ?? true,
  actors: extra.actors ?? ["user"],
  permissionSource,
  source: `services/${key}.ts`,
});

const doc = {
  actions: [
    row("a.declared", "literal"),
    row("a.old", "none"),
    row("a.public", "none", { endpoint: { auth: false }, actors: ["anonymous"] }),
    row("a.mine", "none"),
    row("a.ops", "none", { actors: ["operator"] }),
    row("a.fresh", "none"),
    row("a.read", "none", { write: false }),
    row("a.private", "none", { endpoint: { expose: false } }),
    row("a.either", "flag"),
  ],
};
const ledger = {
  public: { "a.public": "Sign-in step: the caller has no session yet." },
  own: {
    "a.mine": "The caller's own profile: the row is the session's user, never an id sent.",
    "a.either": "The family path: the caller's own child's record; the coach path is a flag.",
  },
  operator: { "a.ops": "Ops roster only: requireOperatorFlag answers not_found to anyone else." },
  pending: ["a.old", "a.declared", "a.gone"],
};

const errors = (f) => f.filter((x) => x.severity === "error").map((x) => x.rule);

test("a new exposed write without a permission is an error; ledgered ones are not", () => {
  const f = writePermissionFindings(doc, ledger);
  assert.deepEqual(errors(f), ["new-write-without-permission"]);
  assert.match(f.find((x) => x.severity === "error").message, /a\.fresh/);
});

test("resolved and vanished entries are reported as fixable", () => {
  const f = writePermissionFindings(doc, ledger).filter((x) => x.rule === "ledger-entry-resolved");
  assert.equal(f.length, 2);
  assert.ok(f.every((x) => x.fixable));
});

test("every reasoned entry needs a real reason", () => {
  for (const list of ["public", "own", "operator"]) {
    const key = { public: "a.public", own: "a.mine", operator: "a.ops" }[list];
    const f = writePermissionFindings(doc, {
      ...ledger,
      [list]: { [key]: "" },
      pending: ["a.fresh", "a.old", "a.either"],
    });
    assert.deepEqual(errors(f), [`${list}-without-reason`], list);
  }
});

test("an own entry needs a session; an operator entry needs an operator guard", () => {
  const f = writePermissionFindings(doc, {
    public: {},
    own: { "a.public": "The caller's own records, says the entry, but there is no caller." },
    operator: { "a.mine": "Ops roster only, says the entry, but no operator guard is read." },
    pending: ["a.fresh", "a.old", "a.ops", "a.either"],
  });
  assert.deepEqual(errors(f).sort(), ["operator-without-guard", "own-without-session"]);
});

test("a key in two lists is a fixable warning", () => {
  const f = writePermissionFindings(doc, {
    ...ledger,
    own: { ...ledger.own, "a.ops": "Listed again under own, which is the wrong list here." },
    pending: [...ledger.pending, "a.mine"],
  });
  const twice = f.filter((x) => x.rule === "listed-twice");
  assert.equal(twice.length, 2);
  assert.ok(twice.every((x) => x.severity === "warn" && x.fixable));
});

test("a flag-only write (flags or swallowed gates, none gating) is undeclared like none", () => {
  // A permission that only fills a flag, or whose refusal a .catch(() => null) swallows, is
  // `permissionSource: "flag"`: the write fails unless a reasoned list names it.
  const flagged = { actions: [row("a.flagOnly", "flag"), row("a.swallowed", "flag")] };
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(flagged, empty);
  assert.deepEqual(errors(f), ["new-write-without-permission", "new-write-without-permission"]);
  assert.match(f[0].message, /a\.flagOnly .* declares no permission/);
  // A reasoned entry must still fit its row, and goes once a permission gates the write.
  const wrong = writePermissionFindings(doc, {
    ...ledger,
    own: { "a.mine": ledger.own["a.mine"] },
    operator: { ...ledger.operator, "a.either": "Ops roster only, says the entry, but no guard." },
  });
  assert.ok(errors(wrong).includes("operator-without-guard"));
  assert.ok(
    !writePermissionFindings(doc, ledger).some(
      (x) => x.rule === "ledger-entry-resolved" && /a\.either/.test(x.message),
    ),
  );
  const gated = {
    actions: doc.actions.map((a) =>
      a.key === "a.either" ? { ...a, permissionSource: "helper" } : a,
    ),
  };
  const resolved = writePermissionFindings(gated, ledger).filter(
    (x) => x.rule === "ledger-entry-resolved",
  );
  assert.ok(resolved.some((x) => /a\.either/.test(x.message)));
  assert.ok(!Object.hasOwn(prune(gated, ledger).own, "a.either"));
});

test("from source: a can() used only as a flag, or a gate behind .catch(() => null), declares nothing", () => {
  const ts = loadTypeScript(repoRoot);
  const SRC = `import { api } from "encore.dev/api";
import { can, requirePermission, tenantCaller } from "../lib/authz";

async function requireManager(a) {
  requirePermission(a, "things.manage", a.root);
}

export const flagOnly = api({ expose: true, auth: true, method: "POST", path: "/y/flag" }, async () => {
  const a = tenantCaller();
  const canEdit = can(a, "things.manage", a.root);
  return { canEdit };
});

export const swallowed = api({ expose: true, auth: true, method: "POST", path: "/y/swallowed" }, async () => {
  const a = tenantCaller();
  await requireManager(a).catch(() => null);
  return {};
});

export const gated = api({ expose: true, auth: true, method: "POST", path: "/y/gated" }, async () => {
  const a = tenantCaller();
  if (!can(a, "things.manage", a.root)) throw new Error("no");
  return {};
});
`;
  const file = "/repo/services/y/api.ts";
  const reader = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const lineOf = (name) => SRC.split("\n").findIndex((l) => l.includes(`export const ${name}`)) + 1;
  const endpoint = (name, path) => ({
    service: "y",
    endpoint: name,
    kind: "typed",
    methods: ["POST"],
    path,
    expose: true,
    auth: true,
    fields: [],
    response: null,
    source: `services/y/api.ts:${lineOf(name)}`,
  });
  const catalogue = buildCatalogue({
    inventory: {
      endpoints: [
        endpoint("flagOnly", "/y/flag"),
        endpoint("swallowed", "/y/swallowed"),
        endpoint("gated", "/y/gated"),
      ],
    },
    factsFor: (r) => reader.factsAt(file, lineOf(r.endpoint)),
  });
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(catalogue, empty).filter((x) => x.severity === "error");
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    ["new-write-without-permission: y.flagOnly", "new-write-without-permission: y.swallowed"],
  );
});

test("from source: a gate whose refusal a try/catch swallows declares nothing (CTO 28 Nov)", () => {
  // A refusal caught by a catch that neither rethrows it nor leaves the flow, or a gate whose only
  // effect is the predicate's answer read as a flag, gates nothing: "flag". A catch that rethrows
  // (or rethrows every APIError), work after the gate inside the try, a catch that leaves the flow
  // before the work, and a predicate whose answer the handler throws on all keep it a gate.
  const ts = loadTypeScript(repoRoot);
  const SRC = `import { api, APIError } from "encore.dev/api";
import { requirePermission, tenantCaller } from "../lib/authz";

async function requireManager(a) {
  requirePermission(a, "things.manage", a.root);
}
function mayManage(a) {
  try {
    requirePermission(a, "things.manage", a.root);
    return true;
  } catch {
    return false;
  }
}

export const tryEmpty = api({ expose: true, auth: true, method: "POST", path: "/z/empty" }, async () => {
  const a = tenantCaller();
  try {
    requirePermission(a, "things.manage", a.root);
  } catch {}
  await archive(a);
  return {};
});
export const tryLogged = api({ expose: true, auth: true, method: "POST", path: "/z/logged" }, async () => {
  const a = tenantCaller();
  try {
    await requireManager(a);
  } catch (e) {
    console.warn(e);
  }
  await archive(a);
  return {};
});
export const tryPredicate = api({ expose: true, auth: true, method: "POST", path: "/z/predicate" }, async () => {
  const a = tenantCaller();
  await archive(a);
  return { canManage: mayManage(a) };
});
export const tryConditional = api({ expose: true, auth: true, method: "POST", path: "/z/conditional" }, async () => {
  const a = tenantCaller();
  try {
    requirePermission(a, "things.manage", a.root);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
  }
  await archive(a);
  return {};
});

export const tryRethrow = api({ expose: true, auth: true, method: "POST", path: "/z/rethrow" }, async () => {
  const a = tenantCaller();
  try {
    requirePermission(a, "things.manage", a.root);
  } catch (e) {
    console.warn(e);
    throw e;
  }
  await archive(a);
  return {};
});
export const tryApiError = api({ expose: true, auth: true, method: "POST", path: "/z/api-error" }, async () => {
  const a = tenantCaller();
  try {
    await requireManager(a);
  } catch (e) {
    if (e instanceof APIError) throw e;
    console.warn(e);
  }
  await archive(a);
  return {};
});
export const tryWork = api({ expose: true, auth: true, method: "POST", path: "/z/work" }, async () => {
  const a = tenantCaller();
  const failed = [];
  try {
    requirePermission(a, "things.manage", a.root);
    await archive(a);
  } catch {
    failed.push(a.root);
  }
  return { failed };
});
export const tryLeaves = api({ expose: true, auth: true, method: "POST", path: "/z/leaves" }, async () => {
  const a = tenantCaller();
  try {
    requirePermission(a, "things.manage", a.root);
  } catch {
    return null;
  }
  await archive(a);
  return {};
});
export const tryPredicateGuarded = api({ expose: true, auth: true, method: "POST", path: "/z/predicate-guarded" }, async () => {
  const a = tenantCaller();
  if (!mayManage(a)) throw new Error("no");
  await archive(a);
  return {};
});
`;
  const file = "/repo/services/z/api.ts";
  const reader = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const lines = SRC.split("\n");
  const names = [...SRC.matchAll(/^export const (\w+) = api/gm)].map((m) => m[1]);
  const lineOf = (name) => lines.findIndex((l) => l.startsWith(`export const ${name} = api`)) + 1;
  const catalogue = buildCatalogue({
    inventory: {
      endpoints: names.map((name) => ({
        service: "z",
        endpoint: name,
        kind: "typed",
        methods: ["POST"],
        path: /path: "([^"]+)"/.exec(lines[lineOf(name) - 1])[1],
        expose: true,
        auth: true,
        fields: [],
        response: null,
        source: `services/z/api.ts:${lineOf(name)}`,
      })),
    },
    factsFor: (r) => reader.factsAt(file, lineOf(r.endpoint)),
  });
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(catalogue, empty).filter((x) => x.severity === "error");
  const mustFail = ["tryConditional", "tryEmpty", "tryLogged", "tryPredicate"];
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    mustFail.map((n) => `new-write-without-permission: z.${n}`),
  );
  const by = Object.fromEntries(catalogue.actions.map((a) => [a.key, a]));
  for (const n of mustFail) {
    assert.equal(by[`z.${n}`].permissionSource, "flag", n);
    assert.deepEqual(by[`z.${n}`].permissionChecks, ["things.manage"], n);
  }
  for (const n of ["tryRethrow", "tryApiError", "tryWork", "tryLeaves", "tryPredicateGuarded"])
    assert.deepEqual(by[`z.${n}`].permission, ["things.manage"], n);
});

test("summary and prune", () => {
  assert.deepEqual(writePermissionSummary(doc, ledger), {
    undeclared: 6,
    public: 1,
    own: 2,
    operator: 1,
    pending: 1,
    new: 1,
  });
  const next = prune(doc, { ...ledger, pending: [...ledger.pending, "a.mine"] });
  assert.deepEqual(next.pending, ["a.old"]);
  assert.deepEqual(Object.keys(next.own), ["a.either", "a.mine"]);
  assert.deepEqual(Object.keys(next.operator), ["a.ops"]);
});

test("--check exits 1 on a checkout with an unpermissioned write, 0 once it is ledgered", () => {
  const dir = mkdtempSync(join(tmpdir(), "write-permissions-"));
  try {
    mkdirSync(join(dir, "docs/api"), { recursive: true });
    mkdirSync(join(dir, dirname(LEDGER_PATH)), { recursive: true });
    writeFileSync(join(dir, "docs/api/actions.json"), JSON.stringify(doc));
    writeFileSync(join(dir, LEDGER_PATH), JSON.stringify(ledger));
    const red = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(red.status, 1, red.stdout + red.stderr);
    assert.match(red.stderr, /new-write-without-permission: a\.fresh/);

    writeFileSync(
      join(dir, LEDGER_PATH),
      JSON.stringify({
        ...ledger,
        own: { ...ledger.own, "a.fresh": "The caller's own device token, keyed by the session." },
      }),
    );
    const green = spawnSync(process.execPath, [script, "--check", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(green.status, 0, green.stdout + green.stderr);

    const pruned = spawnSync(process.execPath, [script, "--prune", "--root", dir], {
      encoding: "utf8",
    });
    assert.equal(pruned.status, 0, pruned.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, LEDGER_PATH), "utf8")).pending, ["a.old"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
