import assert from "node:assert/strict";
import { test } from "node:test";

import { checkHead, createdCounts, importKeys, joinParts } from "../import-route-model";

test("importKeys builds every key under the base", () => {
  const k = importKeys("console.teams.import");
  assert.equal(k.field("name"), "console.teams.import.field.name");
  assert.equal(k.willCreate, "console.teams.import.willCreate");
  assert.equal(k.willSkip, "console.teams.import.willSkip");
  assert.equal(k.title, "console.teams.import.title");
});

test("importKeys lets a sibling share the will-skip sentence", () => {
  const k = importKeys("console.schedule.history.sessions", {
    willSkip: "console.schedule.history.willSkip",
  });
  assert.equal(k.willSkip, "console.schedule.history.willSkip");
  assert.equal(k.imported, "console.schedule.history.sessions.imported");
});

test("joinParts drops empty parts", () => {
  assert.equal(joinParts(["a", undefined, "", "b"], " · "), "a · b");
  assert.equal(joinParts([null, ""], " · "), "");
});

test("checkHead keeps only the report counts", () => {
  const report = {
    total: 3,
    valid: 2,
    invalid: 1,
    fileErrors: ["x"],
    ignoredColumns: [],
    rows: [1],
  };
  const head = checkHead(report);
  assert.deepEqual(head, { total: 3, valid: 2, invalid: 1, fileErrors: ["x"], ignoredColumns: [] });
});

test("createdCounts counts the created rows and skips the invalid ones", () => {
  const out = createdCounts({ created: [1, 2], invalid: 1, failed: undefined, queued: false });
  assert.equal(out.created, 2);
  assert.equal(out.skipped, 1);
  assert.equal(out.queued, false);
});
