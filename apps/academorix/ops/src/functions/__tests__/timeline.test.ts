import assert from "node:assert/strict";
import { test } from "node:test";

import { timelineOf } from "../timeline.function.ts";

const base = {
  tenant: { createdAt: "2026-01-01T00:00:00Z", live: true, liveAt: "2026-02-01T00:00:00Z" },
  liveMarkedBy: { operatorName: "Sam", at: "2026-02-01T00:00:00Z" },
  log: [
    {
      id: "n1",
      kind: "note" as const,
      action: null,
      body: "Called the owner",
      operatorName: "Lee",
      at: "2026-03-01T00:00:00Z",
    },
  ],
};

test("the timeline merges notes, go-live and creation, newest first", () => {
  // The tenant is a partial in this test: only the fields the timeline reads.
  const events = timelineOf(base as never);
  assert.deepEqual(
    events.map((e) => e.kind),
    ["note", "live", "created"],
  );
  assert.equal(events[1]!.who, "Sam");
});

test("an academy still in setup has no go-live moment", () => {
  const events = timelineOf({
    ...base,
    tenant: { ...base.tenant, live: false, liveAt: null },
  } as never);
  assert.deepEqual(
    events.map((e) => e.kind),
    ["note", "created"],
  );
});
