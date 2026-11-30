// Academorix file contract:
// Purpose: proves the proof of a move: wire facts ignore file paths and notice a lost, new or changed endpoint, topic, subscription, cron job, database, secret or migration count.
// Boundary: pure functions on plain objects; the command itself is covered by the move engine's fixture tests and a dry run.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md (section 5, rule 4)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyWeightRenames,
  diffFacts,
  loadMap,
  weightRenames,
  wireFacts,
} from "../../src/core/scripts/structure/move-unit.script.mjs";

const facts = (file) => ({
  endpoints: [
    { name: "listThings", method: "GET", path: "/things", expose: "true", auth: "true", file },
  ],
  topics: [{ name: "thing-changed", file }],
  subscriptions: [{ name: "thing-sub", topic: "thingChanged", file }],
  crons: [{ name: "thing-sweep", file }],
  databases: [{ name: "things", file }],
  secrets: [
    { name: "ThingKey", file },
    { name: "ThingKey", file: "other.ts" },
  ],
  migrations: 3,
});

test("moving a file changes no wire fact", () => {
  assert.deepEqual(
    diffFacts(
      wireFacts(facts("api.ts")),
      wireFacts(facts("src/modules/things/queries/list-things.query.ts")),
    ),
    [],
  );
});

test("a lost endpoint, a changed path and a new topic are each reported", () => {
  const after = facts("x.ts");
  after.endpoints = [{ ...after.endpoints[0], path: "/things/v2" }];
  after.topics.push({ name: "extra", file: "x.ts" });
  const lines = diffFacts(wireFacts(facts("api.ts")), wireFacts(after));
  assert.ok(lines.some((l) => l.startsWith("endpoints: lost listThings GET /things")));
  assert.ok(lines.some((l) => l.startsWith("endpoints: new listThings GET /things/v2")));
  assert.ok(lines.includes("topics: new extra"));
});

test("a migration that went missing is reported", () => {
  const after = facts("x.ts");
  after.migrations = 2;
  assert.deepEqual(diffFacts(wireFacts(facts("api.ts")), wireFacts(after)), ["migrations: 3 -> 2"]);
});

test("a service without a module-map block is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "move-unit-"));
  try {
    writeFileSync(join(dir, "README.md"), "# a service\n\nno map here\n");
    assert.throws(() => loadMap(dir, undefined, join(dir, "maps")), /no ```module-map block/);
    writeFileSync(
      join(dir, "README.md"),
      '# a service\n\n```module-map\n{"reviewed":{"by":"x"},"moves":[],"keep":[]}\n```\n',
    );
    assert.deepEqual(loadMap(dir).keep, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the weight keys of a moved test are renamed and the rest of the file is kept", () => {
  const dir = mkdtempSync(join(tmpdir(), "move-weights-"));
  try {
    mkdirSync(join(dir, "scripts"));
    const file = join(dir, "scripts/test-weights.json");
    writeFileSync(
      file,
      JSON.stringify({
        source: "x",
        unit: "ms",
        files: { "care/demo/a.test.ts": 100, "care/demo/b.test.ts": 200 },
      }),
    );
    const plan = {
      moves: [
        {
          from: join(dir, "care/demo/a.test.ts"),
          to: join(dir, "care/demo/src/__tests__/a.test.ts"),
        },
      ],
    };
    const found = weightRenames(plan, dir);
    assert.deepEqual(found.renames, [["care/demo/a.test.ts", "care/demo/src/__tests__/a.test.ts"]]);
    applyWeightRenames(found);
    const doc = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(doc.files, {
      "care/demo/src/__tests__/a.test.ts": 100,
      "care/demo/b.test.ts": 200,
    });
    assert.equal(doc.source, "x");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
