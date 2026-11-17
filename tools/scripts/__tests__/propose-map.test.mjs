// Academorix file contract:
// Purpose: proves the map proposer drafts a complete, valid map from file contents: kinds by name and content, tests beside their subject, resource files and migrations kept.
// Boundary: builds a throwaway service under the OS temp directory; never reads a real service.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md (sections 3 and 8)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { validateMap } from "../lib/move-engine.mjs";
import { classify, proposeMap } from "../propose-map.mjs";

const dir = mkdtempSync(join(tmpdir(), "propose-map-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const put = (rel, text = "export {};\n") => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
};

put("encore.service.ts");
put("db.ts", 'export const db = new SQLDatabase("x", { migrations: "./migrations" });\n');
put("orm.ts");
put("migrations/1_init.up.sql", "create table t ();\n");
put("entities.ts", "export class Row {}\n");
put("events.ts", 'export const t = new Topic("t");\n');
put("api.ts", 'export const a = api({ method: "POST", path: "/x" }, async () => 1);\n');
put("api-reports.ts", 'export const r = api({ method: "GET", path: "/r" }, async () => 1);\n');
put("subscriptions.ts", 'new Subscription(t, "s", {});\n');
put("rules.ts", "export const rule = (n: number) => n > 1;\n");
put("store.ts", 'import { getOrm } from "./orm";\nexport const s = getOrm;\n');
put("settings-definitions.ts");
put("wire.ts", "export type W = 1;\n");
put("test-world.ts");
put("api.test.ts");
put("rules.test.ts");
put("orphan.test.ts");
put("README.md", "# x\n");

test("kinds follow the name first and the content second", () => {
  assert.equal(classify("entities.ts", "").kind, "model");
  assert.equal(classify("events.ts", "").kind, "event");
  assert.equal(classify("x.ts", 'export const a = api({ method: "GET" }, f);').kind, "query");
  assert.equal(
    classify(
      "x.ts",
      'export const a = api({ method: "GET" }, f);\nexport const b = api({ method: "POST" }, f);',
    ).kind,
    "action",
  );
  assert.equal(classify("x.ts", 'new Subscription(t, "s", {})').kind, "listener");
  assert.equal(classify("x.ts", "export const f = 1;").kind, "function");
  assert.equal(classify("x.ts", "withTenant(orm, a, f);").kind, "service");
});

test("the draft keeps Encore's resource files and migrations, and covers every other file once", () => {
  const map = proposeMap(dir, "care/demo");
  assert.deepEqual(map.keep.sort(), [
    "db.ts",
    "encore.service.ts",
    "migrations/1_init.up.sql",
    "orm.ts",
  ]);
  assert.equal(map.reviewed, null);
  const to = Object.fromEntries(map.moves.map((m) => [m.from, m.to]));
  assert.equal(to["entities.ts"], "src/modules/demo/models/entities.model.ts");
  assert.equal(to["api.ts"], "src/modules/demo/actions/demo.action.ts");
  assert.equal(to["api-reports.ts"], "src/modules/demo/queries/reports.query.ts");
  assert.equal(to["wire.ts"], "src/contracts/types/wire.type.ts");
  assert.equal(to["settings-definitions.ts"], "src/modules/demo/demo.settings.ts");
  assert.equal(to["test-world.ts"], "src/contracts/testing/test-world.testing.ts");
  assert.ok(validateMap(dir, map) instanceof Map);
});

test("a test goes beside its subject; one with no subject goes to the service's own __tests__", () => {
  const to = Object.fromEntries(proposeMap(dir, "care/demo").moves.map((m) => [m.from, m.to]));
  assert.equal(to["api.test.ts"], "src/modules/demo/actions/__tests__/demo.action.test.ts");
  assert.equal(to["rules.test.ts"], "src/modules/demo/functions/__tests__/rules.function.test.ts");
  assert.equal(to["orphan.test.ts"], "src/__tests__/orphan.test.ts");
});
