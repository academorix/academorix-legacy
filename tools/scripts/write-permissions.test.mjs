// node --test tools/scripts/write-permissions.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { prune, writePermissionFindings, writePermissionSummary } from "./write-permissions.mjs";

const row = (key, permissionSource, extra = {}) => ({
  key,
  endpoint: { method: "POST", path: `/${key}`, expose: true, ...extra.endpoint },
  write: extra.write ?? true,
  permissionSource,
  source: `services/${key}.ts`,
});

const doc = {
  actions: [
    row("a.declared", "literal"),
    row("a.old", "none"),
    row("a.public", "none"),
    row("a.fresh", "none"),
    row("a.read", "none", { write: false }),
    row("a.private", "none", { endpoint: { expose: false } }),
  ],
};
const ledger = {
  public: { "a.public": "Sign-in step: the caller has no session yet." },
  pending: ["a.old", "a.declared", "a.gone"],
};

test("a new exposed write without a permission is an error; ledgered ones are not", () => {
  const f = writePermissionFindings(doc, ledger);
  const errors = f.filter((x) => x.severity === "error");
  assert.deepEqual(
    errors.map((x) => x.rule),
    ["new-write-without-permission"],
  );
  assert.match(errors[0].message, /a\.fresh/);
});

test("resolved and vanished entries are reported as fixable", () => {
  const f = writePermissionFindings(doc, ledger).filter((x) => x.rule === "ledger-entry-resolved");
  assert.equal(f.length, 2);
  assert.ok(f.every((x) => x.fixable));
});

test("a public entry needs a real reason", () => {
  const f = writePermissionFindings(doc, {
    public: { "a.public": "" },
    pending: ["a.fresh", "a.old"],
  });
  assert.deepEqual(
    f.filter((x) => x.severity === "error").map((x) => x.rule),
    ["public-without-reason"],
  );
});

test("summary and prune", () => {
  assert.deepEqual(writePermissionSummary(doc, ledger), {
    undeclared: 3,
    public: 1,
    pending: 1,
    new: 1,
  });
  assert.deepEqual(prune(doc, ledger).pending, ["a.old"]);
});
