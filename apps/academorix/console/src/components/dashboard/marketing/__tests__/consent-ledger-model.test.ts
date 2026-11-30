import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterLedger, type ConsentLedgerRow } from "../consent-ledger-model";

const row = (o: Partial<ConsentLedgerRow>): ConsentLedgerRow => ({
  id: "c1",
  userId: "usr_1",
  name: "Sara Khan",
  channel: "email",
  value: "opt_in",
  source: "registration",
  textVersion: "v1",
  actorName: null,
  at: "2026-11-01T10:00:00Z",
  ...o,
});

describe("filterLedger", () => {
  const rows = [
    row({ id: "a" }),
    row({ id: "b", channel: "sms", value: "opt_out", at: "2026-11-05T10:00:00Z" }),
    row({ id: "c", name: "Omar Ali", source: "link", at: "2026-11-03T10:00:00Z" }),
  ];
  it("sorts newest first", () => {
    assert.deepEqual(
      filterLedger(rows, {}).map((r) => r.id),
      ["b", "c", "a"],
    );
  });
  it("filters by channel, value, source and name", () => {
    assert.deepEqual(
      filterLedger(rows, { channel: "sms" }).map((r) => r.id),
      ["b"],
    );
    assert.deepEqual(
      filterLedger(rows, { value: "opt_in" }).map((r) => r.id),
      ["c", "a"],
    );
    assert.deepEqual(
      filterLedger(rows, { source: "link" }).map((r) => r.id),
      ["c"],
    );
    assert.deepEqual(
      filterLedger(rows, { search: " omar" }).map((r) => r.id),
      ["c"],
    );
  });
});
