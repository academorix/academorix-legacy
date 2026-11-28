// node --test tools/scripts/write-permissions.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  LEDGER_PATH,
  prune,
  writePermissionFindings,
  writePermissionSummary,
} from "./write-permissions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "write-permissions.mjs");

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
    row("a.either", "check"),
  ],
};
const ledger = {
  public: { "a.public": "Sign-in step: the caller has no session yet." },
  own: {
    "a.mine": "The caller's own profile: the row is the session's user, never an id sent.",
    "a.either": "The family path: the caller's own child's record; the coach path is a check.",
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
      pending: ["a.fresh", "a.old"],
    });
    assert.deepEqual(errors(f), [`${list}-without-reason`], list);
  }
});

test("an own entry needs a session; an operator entry needs an operator guard", () => {
  const f = writePermissionFindings(doc, {
    public: {},
    own: { "a.public": "The caller's own records, says the entry, but there is no caller." },
    operator: { "a.mine": "Ops roster only, says the entry, but no operator guard is read." },
    pending: ["a.fresh", "a.old", "a.ops"],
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

test("a check-only write may keep a reasoned entry; it must still fit, and goes once gated", () => {
  const f = writePermissionFindings(doc, ledger);
  assert.ok(!f.some((x) => x.rule === "ledger-entry-resolved" && /a\.either/.test(x.message)));
  const wrong = writePermissionFindings(doc, {
    ...ledger,
    own: { "a.mine": ledger.own["a.mine"] },
    operator: { ...ledger.operator, "a.either": "Ops roster only, says the entry, but no guard." },
  });
  assert.ok(errors(wrong).includes("operator-without-guard"));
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

test("summary and prune", () => {
  assert.deepEqual(writePermissionSummary(doc, ledger), {
    undeclared: 5,
    public: 1,
    own: 1,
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
