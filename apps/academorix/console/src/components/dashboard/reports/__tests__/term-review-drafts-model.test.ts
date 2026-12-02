import assert from "node:assert/strict";
import { test } from "node:test";

import { termDraftRuns, termDraftStatus } from "../term-review-drafts-model.ts";

test("only term-report runs, newest first, capped", () => {
  const mk = (id: string, kind: string, startedAt: string) => ({
    id,
    kind,
    status: "sent",
    startedAt,
    link: null,
  });
  const out = termDraftRuns(
    [
      mk("a", "term_report", "2026-01-01"),
      mk("b", "coach_brief", "2026-02-01"),
      mk("c", "term_report", "2026-03-01"),
    ],
    1,
  );
  assert.deepEqual(
    out.map((j) => j.id),
    ["c"],
  );
});

test("status words map to a lifecycle", () => {
  assert.equal(termDraftStatus("sent"), "published");
  assert.equal(termDraftStatus("failed"), "failed");
  assert.equal(termDraftStatus("skipped"), "inactive");
  assert.equal(termDraftStatus("pending"), "pending");
});
