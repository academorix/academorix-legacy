// node --test packages/academorix/cli/__tests__/api/write-permissions.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  BY_DESIGN,
  LEDGER_PATH,
  NODE_SCOPED,
  nodeScopedFindings,
  pendingGrowth,
  prune,
  readCatalogue,
  readLedger,
  readLedgerAt,
  writePermissionFindings,
  writePermissionSummary,
} from "../../src/core/scripts/api/write-permissions.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/api/write-permissions.script.mjs");
const repoRoot = resolve(here, "../../../../..");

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

test("a byDesign write is declared; it needs a reason, a ruling and a write that exists (FIG-88, 28 Nov)", () => {
  const entry = {
    write: "a.fresh",
    reason: "the connect code is the credential; the preview shows only public content",
    ruling: "FIG-88, 28 Nov",
  };
  const ok = writePermissionFindings(doc, { ...ledger, [BY_DESIGN]: [entry] });
  assert.deepEqual(errors(ok), []);
  assert.equal(writePermissionSummary(doc, { ...ledger, [BY_DESIGN]: [entry] }).byDesign, 1);

  // Must fail: a missing (or blank) reason, a missing ruling, and an entry whose write is gone.
  const noReason = { write: entry.write, ruling: entry.ruling };
  assert.deepEqual(errors(writePermissionFindings(doc, { ...ledger, [BY_DESIGN]: [noReason] })), [
    "by-design-without-reason",
  ]);
  const blankReason = { ...entry, reason: "  " };
  assert.deepEqual(
    errors(writePermissionFindings(doc, { ...ledger, [BY_DESIGN]: [blankReason] })),
    ["by-design-without-reason"],
  );
  const noRuling = { write: entry.write, reason: entry.reason };
  assert.deepEqual(errors(writePermissionFindings(doc, { ...ledger, [BY_DESIGN]: [noRuling] })), [
    "by-design-without-ruling",
  ]);
  const gone = { ...entry, write: "a.vanished" };
  const goneFindings = writePermissionFindings(doc, { ...ledger, [BY_DESIGN]: [entry, gone] });
  assert.deepEqual(errors(goneFindings), ["by-design-write-gone"]);
  assert.match(goneFindings.find((x) => x.severity === "error").message, /a\.vanished/);

  // In pending as well it is listed twice; prune keeps a live entry and drops a gone one.
  const twice = writePermissionFindings(doc, {
    ...ledger,
    [BY_DESIGN]: [entry],
    pending: [...ledger.pending, "a.fresh"],
  });
  assert.ok(twice.some((x) => x.rule === "listed-twice" && /a\.fresh/.test(x.message)));
  assert.deepEqual(prune(doc, { ...ledger, [BY_DESIGN]: [gone, entry] })[BY_DESIGN], [entry]);
});

test("pending only grows by failing: a key the base ledger did not have in pending is an error", () => {
  const grown = { ...ledger, pending: [...ledger.pending, "a.fresh"] };
  // Listed in pending, a.fresh passes the ledger check alone; against the base it fails.
  assert.deepEqual(errors(writePermissionFindings(doc, grown)), []);
  const f = pendingGrowth(ledger, grown);
  assert.deepEqual(errors(f), ["pending-grew"]);
  assert.match(f[0].message, /a\.fresh joined pending/);
  assert.deepEqual(pendingGrowth(ledger, { ...ledger, pending: ["a.old"] }), []);
  assert.deepEqual(pendingGrowth(ledger, ledger), []);
  // Restoring an entry the base still holds is not growth: the base is the ledger the pull
  // request merges into (CI: HEAD^1), not the branch's previous commit, so an entry a branch
  // pruned and then put back passes (competition.archiveLadder on batch 22). Against the
  // pruned commit itself the same restore reads as growth.
  const pruned = { ...ledger, pending: ["a.old", "a.declared"] };
  const restored = { ...pruned, pending: [...pruned.pending, "a.gone"] };
  assert.deepEqual(pendingGrowth(ledger, restored), []);
  assert.deepEqual(errors(pendingGrowth(pruned, restored)), ["pending-grew"]);
});

test("the repository ledger: byDesign entries carry a reason and a ruling; pending matches HEAD's or shrinks", () => {
  const real = readLedger(repoRoot);
  const entries = real[BY_DESIGN] ?? [];
  assert.ok(entries.some((e) => e.write === "marketing.previewWidgetConnect"));
  for (const e of entries) {
    assert.ok(typeof e.reason === "string" && e.reason.trim().length > 0, e.write);
    assert.ok(typeof e.ruling === "string" && e.ruling.trim().length > 0, e.write);
    assert.ok(!real.pending.includes(e.write), e.write);
  }
  const findings = writePermissionFindings(readCatalogue(repoRoot), real);
  assert.deepEqual(
    findings.filter((x) => x.rule.startsWith("by-design-")),
    [],
    "every byDesign entry is whole and names an exposed write",
  );
  assert.deepEqual(errors(pendingGrowth(readLedgerAt("HEAD", repoRoot), real)), []);
});

test("the repository ledger: the 22 line's last seven writes are declared where their gate is (ACA-2654)", () => {
  const real = readLedger(repoRoot);
  const catalogue = readCatalogue(repoRoot);
  const by = new Map(catalogue.actions.map((a) => [a.key, a]));
  const declared = {
    // Self-service: the caller's own session, read from AuthData; no request field names anyone.
    own: [
      "identity.lockMySession",
      "identity.passkeyStepUpOptions",
      "identity.passkeyStepUpVerify",
    ],
    // Ops roster only (operatorToWrite: platform_config + a fresh second factor), never academy staff.
    operator: [
      "assistant.resetPlatformGuide",
      "assistant.savePlatformGuide",
      "assistant.seedPlatformGuides",
    ],
  };
  const keys = Object.values(declared).flat();
  for (const [list, names] of Object.entries(declared))
    for (const key of names) {
      const a = by.get(key);
      assert.ok(a, `${key} is in the catalogue`);
      assert.equal(a.write, true, `${key} is a write`);
      assert.equal(a.endpoint.expose, true, `${key} is exposed`);
      assert.ok(Object.hasOwn(real[list], key), `${key} is declared ${list}`);
      assert.ok(!real.pending.includes(key), `${key} is not pending`);
    }
  for (const key of declared.own) {
    assert.equal(by.get(key).endpoint.auth, true, `${key} needs a session`);
    assert.ok(!by.get(key).actors.includes("operator"), `${key} is no operator write`);
  }
  for (const key of declared.operator) {
    assert.ok(by.get(key).actors.includes("operator"), `${key} shows the operator guard`);
    assert.ok(by.get(key).guards.includes("requireOperatorStepUp"), `${key} asks a fresh factor`);
  }
  const bad = writePermissionFindings(catalogue, real).filter(
    (f) => f.severity === "error" && keys.some((k) => f.message.startsWith(`${k} `)),
  );
  assert.deepEqual(bad, []);
});

test("the repository ledger: the 22c line's seven writes are declared where their gate is (ACA-2654)", () => {
  const real = readLedger(repoRoot);
  const declared = {
    // The sites Worker's password form: no account; the site's password is the credential.
    public: ["marketing.siteAccess"],
    // A guardian's own first-use family consent: the session's own children, byUser = the caller.
    own: ["safety.giveFamilyConsent", "safety.withdrawFamilyConsent"],
    // Ops roster only: operatorWith("platform_config", { stepUp: true }) and a typed reason.
    operator: [
      "support.discardOperatorNotificationCopyDraft",
      "support.publishOperatorNotificationCopy",
      "support.saveOperatorNotificationCopyDraft",
      "support.withdrawOperatorNotificationCopy",
    ],
  };
  const keys = Object.values(declared).flat();
  for (const [list, names] of Object.entries(declared))
    for (const key of names) {
      assert.ok(Object.hasOwn(real[list], key), `${key} is declared ${list}`);
      assert.ok(!real.pending.includes(key), `${key} is not pending`);
    }
  for (const key of declared.operator)
    assert.match(real.operator[key], /operatorWith\("platform_config", \{ stepUp: true \}\)/);
  // The catalogue rows these writes have on the 22c line (train tip eeb92f079d): each declaration
  // fits its row, so none of the seven is new, misfit or listed twice.
  const site = { method: "POST", path: "/sites/access", auth: false };
  const rows = [
    row("marketing.siteAccess", "none", { endpoint: site, actors: ["anonymous"] }),
    row("safety.giveFamilyConsent", "none", { actors: ["user"] }),
    row("safety.withdrawFamilyConsent", "none", { actors: ["user"] }),
    ...declared.operator.map((key) => row(key, "none", { actors: ["operator"] })),
  ];
  const mine = (f) => keys.some((k) => f.message.startsWith(`${k} `));
  const shaped = writePermissionFindings({ actions: rows }, real).filter(
    (f) => mine(f) && f.severity !== "info",
  );
  assert.deepEqual(shaped, []);
  // Against the repository catalogue: wherever a row is there (the 22c merge and after), it fits.
  const catalogue = readCatalogue(repoRoot);
  const by = new Map(catalogue.actions.map((a) => [a.key, a]));
  for (const key of declared.own.filter((k) => by.has(k))) {
    assert.equal(by.get(key).endpoint.auth, true, `${key} needs a session`);
    assert.ok(!by.get(key).actors.includes("operator"), `${key} is no operator write`);
  }
  for (const key of declared.operator.filter((k) => by.has(k))) {
    assert.ok(by.get(key).actors.includes("operator"), `${key} shows the operator guard`);
    assert.ok(by.get(key).guards.includes("requireOperatorStepUp"), `${key} asks a fresh factor`);
  }
  if (by.has("marketing.siteAccess")) {
    assert.equal(by.get("marketing.siteAccess").endpoint.auth, false);
    assert.equal(by.get("marketing.siteAccess").endpoint.path, "/sites/access");
  }
  const bad = writePermissionFindings(catalogue, real).filter(
    (f) => f.severity === "error" && mine(f),
  );
  assert.deepEqual(bad, []);
});

test("the repository ledger: the four open tenancy seeds are byDesign, public only behind the local-dev guard (CTO 28 Nov, ACA-2654)", () => {
  const real = readLedger(repoRoot);
  const catalogue = readCatalogue(repoRoot);
  const by = new Map(catalogue.actions.map((a) => [a.key, a]));
  const seeds = {
    "tenancy.seed": "/dev/seed",
    "tenancy.seedWorld": "/dev/seed-world",
    "tenancy.startSeedWorld": "/dev/seed-world/start",
    "tenancy.devFoundingChoice": "/dev/tenancy/founding-choice",
  };
  const entries = real[BY_DESIGN] ?? [];
  for (const [key, path] of Object.entries(seeds)) {
    const a = by.get(key);
    assert.ok(a, `${key} is in the catalogue`);
    assert.equal(a.write, true, `${key} is a write`);
    assert.equal(a.endpoint.expose, true, `${key} is exposed`);
    assert.equal(a.endpoint.auth, false, `${key} needs no session`);
    assert.equal(a.endpoint.path, path, `${key} is ${path}`);
    assert.deepEqual(a.roleGates ?? [], [], `${key} reaches no role-name gate`);
    const entry = entries.find((e) => e.write === key);
    assert.ok(entry, `${key} is listed byDesign`);
    assert.equal(
      entry.reason,
      "dev-only seed; refused (not_found) in every deployed environment",
      `${key} carries the ruling's written reason`,
    );
    assert.match(entry.ruling, /28 Nov/, `${key} names its ruling and date`);
    assert.match(entry.ruling, /openDevSeedHere/, `${key} names the guard it stands behind`);
    for (const list of ["public", "own", "operator"])
      assert.ok(!Object.hasOwn(real[list] ?? {}, key), `${key} is not also ${list}`);
    assert.ok(!real.pending.includes(key), `${key} is not pending`);
  }
  const bad = writePermissionFindings(catalogue, real).filter(
    (f) => f.severity !== "info" && Object.keys(seeds).some((k) => f.message.startsWith(`${k} `)),
  );
  assert.deepEqual(bad, []);
});

test("from source: a helper whose catch returns lets the refusal go unless the caller guards on it", () => {
  // Inside a helper a catch that leaves by `return` ends only the helper (r5 verifier defect 1):
  // the caller's work goes on, so the gate is swallowed ("flag") unless the caller guards on the
  // helper's answer (`if (!check(a)) throw …`).
  const ts = loadTypeScript(repoRoot);
  const SRC = `import { api } from "encore.dev/api";
import { requirePermission, tenantCaller } from "../lib/authz";

function check(a) {
  try {
    requirePermission(a, "settings.tenant.edit", a.root);
  } catch {
    return;
  }
}
function checkAnswer(a) {
  try {
    requirePermission(a, "settings.tenant.edit", a.root);
  } catch {
    return false;
  }
  return true;
}

export const helperReturn = api({ expose: true, auth: true, method: "POST", path: "/h/return" }, async () => {
  const a = tenantCaller();
  check(a);
  await sideEffect(a);
  return {};
});
export const helperAnswerIgnored = api({ expose: true, auth: true, method: "POST", path: "/h/ignored" }, async () => {
  const a = tenantCaller();
  checkAnswer(a);
  await sideEffect(a);
  return {};
});
export const helperGuarded = api({ expose: true, auth: true, method: "POST", path: "/h/guarded" }, async () => {
  const a = tenantCaller();
  if (!check(a)) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const helperAnswerGuarded = api({ expose: true, auth: true, method: "POST", path: "/h/answer-guarded" }, async () => {
  const a = tenantCaller();
  if (!checkAnswer(a)) throw new Error("no");
  await sideEffect(a);
  return {};
});
`;
  const file = "/repo/services/h/api.ts";
  const reader = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const lines = SRC.split("\n");
  const names = [...SRC.matchAll(/^export const (\w+) = api/gm)].map((m) => m[1]);
  const lineOf = (name) => lines.findIndex((l) => l.startsWith(`export const ${name} = api`)) + 1;
  const catalogue = buildCatalogue({
    inventory: {
      endpoints: names.map((name) => ({
        service: "h",
        endpoint: name,
        kind: "typed",
        methods: ["POST"],
        path: /path: "([^"]+)"/.exec(lines[lineOf(name) - 1])[1],
        expose: true,
        auth: true,
        fields: [],
        response: null,
        source: `services/h/api.ts:${lineOf(name)}`,
      })),
    },
    factsFor: (r) => reader.factsAt(file, lineOf(r.endpoint)),
  });
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(catalogue, empty).filter((x) => x.severity === "error");
  const mustFail = ["helperAnswerIgnored", "helperReturn"];
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    mustFail.map((n) => `new-write-without-permission: h.${n}`),
  );
  const by = Object.fromEntries(catalogue.actions.map((a) => [a.key, a]));
  for (const n of mustFail) {
    assert.equal(by[`h.${n}`].permissionSource, "flag", n);
    assert.deepEqual(by[`h.${n}`].permissionChecks, ["settings.tenant.edit"], n);
  }
  for (const n of ["helperGuarded", "helperAnswerGuarded"])
    assert.deepEqual(by[`h.${n}`].permission, ["settings.tenant.edit"], n);
});

/** The catalogue of one fixture file read with the real reader (as the tests above build it). */
function catalogueOf(service, SRC) {
  const ts = loadTypeScript(repoRoot);
  const file = `/repo/services/${service}/api.ts`;
  const reader = createFactsReader(ts, { read: (p) => (p === file ? SRC : undefined) });
  const lines = SRC.split("\n");
  const names = [...SRC.matchAll(/^export const (\w+) = api/gm)].map((m) => m[1]);
  const lineOf = (name) => lines.findIndex((l) => l.startsWith(`export const ${name} = api`)) + 1;
  return buildCatalogue({
    inventory: {
      endpoints: names.map((name) => ({
        service,
        endpoint: name,
        kind: "typed",
        methods: ["POST"],
        path: /path: "([^"]+)"/.exec(lines[lineOf(name) - 1])[1],
        expose: true,
        auth: true,
        fields: [],
        response: null,
        source: `services/${service}/api.ts:${lineOf(name)}`,
      })),
    },
    factsFor: (r) => reader.factsAt(file, lineOf(r.endpoint)),
  });
}

test("from source: a permission asked on no node never decides a write (record-node rule, ACA-2649)", () => {
  // The narrow form (CTO 28 Nov, FIG-88): `can(a, "x", null)`, `holdsAsStaff`, a set resolved on a
  // null node (`resolvePermissions(…, null).has / .mayHave`, `mayHave`), and a helper whose scope
  // parameter the call site hands `null`, answer for a grant anywhere in the academy, so a grant on
  // one branch would decide a write about another's record: each is only a flag. The same asks on
  // the record's node gate; `requirePermission` / `requireOn` with a null node still gate here.
  const SRC = `import { api } from "encore.dev/api";
import { resolvePermissions } from "@academorix/iam";
import { can, holdsAsStaff, requirePermission, tenantCaller, toIamGrants } from "../lib/authz";

function desk(a, scopePath) {
  if (!can(a, "reception.checkin", scopePath)) throw new Error("no");
}
function mayHave(a, permission) {
  return resolvePermissions(toIamGrants(a), null).mayHave(permission);
}

export const anyNodeCan = api({ expose: true, auth: true, method: "POST", path: "/n/can" }, async () => {
  const a = tenantCaller();
  if (!can(a, "reception.checkin", null)) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const anyNodeStaff = api({ expose: true, auth: true, method: "POST", path: "/n/staff" }, async () => {
  const a = tenantCaller();
  if (!holdsAsStaff(a, "reception.checkin")) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const anyNodeSet = api({ expose: true, auth: true, method: "POST", path: "/n/set" }, async () => {
  const a = tenantCaller();
  if (!resolvePermissions(toIamGrants(a), null).has("reception.checkin")) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const anyNodeMayHave = api({ expose: true, auth: true, method: "POST", path: "/n/may" }, async () => {
  const a = tenantCaller();
  if (!mayHave(a, "reception.checkin")) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const nullParam = api({ expose: true, auth: true, method: "POST", path: "/n/null-param" }, async () => {
  const a = tenantCaller();
  desk(a, null);
  await sideEffect(a);
  return {};
});
export const nodeCan = api({ expose: true, auth: true, method: "POST", path: "/n/node" }, async (req) => {
  const a = tenantCaller();
  const row = await load(req.id);
  if (!can(a, "reception.checkin", row.scopePath)) throw new Error("not found");
  await sideEffect(a);
  return {};
});
export const nodeParam = api({ expose: true, auth: true, method: "POST", path: "/n/node-param" }, async (req) => {
  const a = tenantCaller();
  const row = await load(req.id);
  desk(a, row.scopePath);
  await sideEffect(a);
  return {};
});
export const nodeSet = api({ expose: true, auth: true, method: "POST", path: "/n/node-set" }, async (req) => {
  const a = tenantCaller();
  const row = await load(req.id);
  if (!resolvePermissions(toIamGrants(a), row.scopePath).has("reception.checkin")) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const requireNull = api({ expose: true, auth: true, method: "POST", path: "/n/require" }, async () => {
  const a = tenantCaller();
  requirePermission(a, "reception.checkin", null);
  await sideEffect(a);
  return {};
});
`;
  const catalogue = catalogueOf("n", SRC);
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(catalogue, empty).filter((x) => x.severity === "error");
  const mustFail = ["anyNodeCan", "anyNodeMayHave", "anyNodeSet", "anyNodeStaff", "nullParam"];
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    mustFail.map((n) => `new-write-without-permission: n.${n}`),
  );
  const by = Object.fromEntries(catalogue.actions.map((a) => [a.key, a]));
  for (const n of mustFail) {
    assert.equal(by[`n.${n}`].permissionSource, "flag", n);
    assert.deepEqual(by[`n.${n}`].permissionChecks, ["reception.checkin"], n);
  }
  for (const n of ["nodeCan", "nodeParam", "nodeSet", "requireNull"])
    assert.deepEqual(by[`n.${n}`].permission, ["reception.checkin"], n);
});

test("from source: a helper's if that leaves only by return gates only the work after it in the helper", () => {
  // CTO ruling (28 Nov, FIG-88) on ACA-2649: inside a helper (depth > 0) whose caller ignores its
  // answer, `if (!can(…)) return` ends only the helper, as a catch that leaves by return does.
  // It gates the work that follows it in the helper; a throw, or a caller that guards on the
  // helper's answer, keeps it a gate.
  const SRC = `import { api } from "encore.dev/api";
import { can, tenantCaller } from "../lib/authz";

function outer(a) {
  if (!can(a, "settings.tenant.edit", a.root)) return;
}
function outerWork(a) {
  if (!can(a, "settings.tenant.edit", a.root)) return;
  return sideEffect(a);
}
function outerThrow(a) {
  if (!can(a, "settings.tenant.edit", a.root)) throw new Error("no");
}
function outerAnswer(a) {
  if (!can(a, "settings.tenant.edit", a.root)) return false;
  return true;
}
function outerLoop(a, ids) {
  for (const id of ids) {
    if (!can(a, "settings.tenant.edit", a.root)) continue;
  }
}

export const ignored = api({ expose: true, auth: true, method: "POST", path: "/d/ignored" }, async () => {
  const a = tenantCaller();
  outer(a);
  await sideEffect(a);
  return {};
});
export const answerIgnored = api({ expose: true, auth: true, method: "POST", path: "/d/answer-ignored" }, async () => {
  const a = tenantCaller();
  outerAnswer(a);
  await sideEffect(a);
  return {};
});
export const loopIgnored = api({ expose: true, auth: true, method: "POST", path: "/d/loop" }, async (req) => {
  const a = tenantCaller();
  outerLoop(a, req.ids);
  await sideEffect(a);
  return {};
});
export const workInside = api({ expose: true, auth: true, method: "POST", path: "/d/work" }, async () => {
  const a = tenantCaller();
  await outerWork(a);
  return {};
});
export const thrown = api({ expose: true, auth: true, method: "POST", path: "/d/thrown" }, async () => {
  const a = tenantCaller();
  outerThrow(a);
  await sideEffect(a);
  return {};
});
export const guardedAnswer = api({ expose: true, auth: true, method: "POST", path: "/d/guarded" }, async () => {
  const a = tenantCaller();
  if (!outerAnswer(a)) throw new Error("no");
  await sideEffect(a);
  return {};
});
export const ownReturn = api({ expose: true, auth: true, method: "POST", path: "/d/own" }, async () => {
  const a = tenantCaller();
  if (!can(a, "settings.tenant.edit", a.root)) return {};
  await sideEffect(a);
  return {};
});
`;
  const catalogue = catalogueOf("d", SRC);
  const empty = { public: {}, own: {}, operator: {}, pending: [] };
  const f = writePermissionFindings(catalogue, empty).filter((x) => x.severity === "error");
  const mustFail = ["answerIgnored", "ignored", "loopIgnored"];
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    mustFail.map((n) => `new-write-without-permission: d.${n}`),
  );
  const by = Object.fromEntries(catalogue.actions.map((a) => [a.key, a]));
  for (const n of mustFail) assert.equal(by[`d.${n}`].permissionSource, "flag", n);
  for (const n of ["guardedAnswer", "ownReturn", "thrown", "workInside"])
    assert.deepEqual(by[`d.${n}`].permission, ["settings.tenant.edit"], n);
});

test("nodeScoped: a listed write must keep a permission that gates on a node", () => {
  const scoped = {
    actions: [
      row("s.node", "literal"),
      row("s.helper", "helper"),
      row("s.flag", "flag"),
      row("s.none", "none"),
      row("s.read", "literal", { write: false }),
    ],
  };
  const f = nodeScopedFindings(scoped, {
    [NODE_SCOPED]: ["s.node", "s.helper", "s.flag", "s.none", "s.read", "s.gone"],
  });
  assert.deepEqual(
    f.map((x) => `${x.rule}: ${x.message.split(" ")[0]}`),
    ["s.flag", "s.none", "s.read", "s.gone"].map((k) => `node-scoped-write-ungated: ${k}`),
  );
  assert.ok(f.every((x) => x.severity === "error"));
  assert.deepEqual(nodeScopedFindings(scoped, {}), []);
});

test("the repository ledger: the narrow 90 (and mediaday's two) each gate on the record's node (ACA-2649)", () => {
  const real = readLedger(repoRoot);
  const list = real[NODE_SCOPED];
  assert.ok(Array.isArray(list), `${LEDGER_PATH} lists "${NODE_SCOPED}"`);
  // 92 less studio's prop archive and drill fork (train 22d, the ledger's $comment): declared since
  // ACA-1146 V3, and neither writes node-scoped data (a prop has no scope path; a fork is the
  // caller's own private copy).
  assert.equal(list.length, 90);
  for (const key of ["studio.archiveStudioProp", "studio.forkStudioDrill"])
    assert.ok(
      real.$comment.some((line) => line.includes(key)),
      `${key} left ${NODE_SCOPED} with a written reason`,
    );
  assert.equal(new Set(list).size, list.length, "no key twice");
  assert.deepEqual([...list].sort(), list, "kept sorted");
  for (const key of [
    "assistant.saveGuide",
    "attendance.revokeCredential",
    "community.setReaction",
    "messaging.startThread",
    "reports.runReport",
    "safety.updateSafeguardingCase",
    "studio.saveStudioDrill",
    "video-analysis.approveMatch",
    "workforce.approveLeave",
    "workforce.createShift",
  ])
    assert.ok(list.includes(key), key);
  for (const key of list) assert.ok(!real.pending.includes(key), `${key} is not pending`);
  assert.deepEqual(nodeScopedFindings(readCatalogue(repoRoot), real), []);
});

test("summary and prune", () => {
  assert.deepEqual(writePermissionSummary(doc, ledger), {
    undeclared: 6,
    public: 1,
    own: 2,
    operator: 1,
    byDesign: 0,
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
    mkdirSync(join(dir, "apps/academorix/docs/src/internal/api"), { recursive: true });
    mkdirSync(join(dir, dirname(LEDGER_PATH)), { recursive: true });
    writeFileSync(
      join(dir, "apps/academorix/docs/src/internal/api/actions.json"),
      JSON.stringify(doc),
    );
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
