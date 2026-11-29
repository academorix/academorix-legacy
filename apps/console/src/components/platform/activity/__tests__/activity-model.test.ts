import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BackgroundJob } from "@academorix/domain";

import {
  clusterJobs,
  deadlineState,
  recentUpdates,
  rowKeyAction,
  sortNeedsYou,
  waitingItems,
} from "../activity-model";

const NOW = Date.parse("2026-11-17T12:00:00Z");
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

describe("deadline state", () => {
  it("reads overdue, soon, later and none", () => {
    assert.equal(deadlineState(at(-1), NOW), "overdue");
    assert.equal(deadlineState(at(5), NOW), "soon");
    assert.equal(deadlineState(at(48), NOW), "later");
    assert.equal(deadlineState(null, NOW), null);
    assert.equal(deadlineState("not a date", NOW), null);
  });
});

describe("needs you order", () => {
  it("puts the nearest deadline first and undated items last, newest first", () => {
    const items = [
      { id: "a", deadline: null, createdAt: at(-5) },
      { id: "b", deadline: at(30), createdAt: at(-9) },
      { id: "c", deadline: at(-2), createdAt: at(-9) },
      { id: "d", deadline: null, createdAt: at(-1) },
    ];
    assert.deepEqual(
      sortNeedsYou(items).map((i) => i.id),
      ["c", "b", "d", "a"],
    );
  });

  it("keeps only what is not archived or answered", () => {
    const items = [
      { id: "a", archivedAt: null, actedWith: null },
      { id: "b", archivedAt: at(-1), actedWith: null },
      { id: "c", archivedAt: null, actedWith: "acknowledge" as const },
    ];
    assert.deepEqual(
      waitingItems(items).map((i) => i.id),
      ["a"],
    );
  });
});

describe("updates", () => {
  it("keeps 30 days and drops archived", () => {
    const items = [
      { id: "new", createdAt: at(-1), archivedAt: null },
      { id: "old", createdAt: at(-24 * 31), archivedAt: null },
      { id: "gone", createdAt: at(-2), archivedAt: at(-1) },
      { id: "edge", createdAt: at(-24 * 29), archivedAt: null },
    ];
    assert.deepEqual(
      recentUpdates(items, NOW).map((i) => i.id),
      ["new", "edge"],
    );
  });
});

describe("jobs grouping", () => {
  it("clusters alike jobs", () => {
    const j = (id: string, kind: BackgroundJob["kind"]) => ({ id, kind }) as BackgroundJob;
    const out = clusterJobs([j("1", "export"), j("2", "import"), j("3", "export")]);
    assert.deepEqual(
      out.map((c) => [c.kind, c.jobs.map((x) => x.id)]),
      [
        ["export", ["1", "3"]],
        ["import", ["2"]],
      ],
    );
  });
});

describe("row keys", () => {
  it("maps E to archive and H to read, nothing else", () => {
    assert.equal(rowKeyAction({ key: "e" }), "archive");
    assert.equal(rowKeyAction({ key: "H" }), "read");
    assert.equal(rowKeyAction({ key: "Enter" }), null);
    assert.equal(rowKeyAction({ key: "p" }), null);
  });

  it("ignores a modifier", () => {
    assert.equal(rowKeyAction({ key: "e", metaKey: true }), null);
    assert.equal(rowKeyAction({ key: "h", ctrlKey: true }), null);
  });
});
