import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bucketIdByLabel,
  bucketKey,
  columnKey,
  mapColumn,
  type TableShape,
} from "../report-columns-model";

describe("columnKey", () => {
  it("words the same key by the report it belongs to", () => {
    assert.equal(columnKey("revenue", "rate"), "console.ops.reports.col.collectedRate");
    assert.equal(columnKey("attendance", "rate"), "console.ops.reports.col.attendanceRate");
  });
  it("reuses a word that already has a key", () => {
    assert.equal(columnKey("arrears", "payer"), "console.ops.reports.chart.payer");
  });
  it("is null for a column or report it does not know", () => {
    assert.equal(columnKey("revenue", "nope"), null);
    assert.equal(columnKey("nope", "rate"), null);
    // an inherited object key is not a column
    assert.equal(columnKey("revenue", "constructor"), null);
  });
});

describe("bucketKey", () => {
  it("names a bucket by its id", () => {
    assert.equal(bucketKey("31_60"), "console.ops.reports.bucket.31_60");
  });
});

describe("mapColumn", () => {
  const table: TableShape = {
    currency: null,
    columns: [
      { key: "step", label: "Step", kind: "text" },
      { key: "reached", label: "Reached", kind: "number" },
    ],
    rows: [
      ["Enquiry", 10],
      ["Enrolled", 4],
    ],
  };
  it("replaces one column's cells and keeps the rest", () => {
    const next = mapColumn(table, "step", (v, i) => `${i}:${String(v).toUpperCase()}`);
    assert.deepEqual(next.rows, [
      ["0:ENQUIRY", 10],
      ["1:ENROLLED", 4],
    ]);
    assert.equal(next.columns, table.columns);
  });
  it("leaves the table as it was for an unknown column", () => {
    assert.equal(
      mapColumn(table, "nope", () => "x"),
      table,
    );
  });
});

describe("bucketIdByLabel", () => {
  it("finds a bucket from the server's label", () => {
    const find = bucketIdByLabel([
      { id: "0_30", label: "0–30 days" },
      { id: "90_plus", label: "90+ days" },
    ]);
    assert.equal(find("90+ days"), "90_plus");
    assert.equal(find("other"), null);
  });
});
