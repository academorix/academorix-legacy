import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseDeskScan } from "../desk-scan-model";

describe("parseDeskScan", () => {
  it("reads a day pass QR or a bare pass id", () => {
    assert.deepEqual(parseDeskScan("academorix://day-pass?id=dps_01JQ"), {
      kind: "dayPass",
      id: "dps_01JQ",
    });
    assert.deepEqual(parseDeskScan(" dps_01JQ "), { kind: "dayPass", id: "dps_01JQ" });
  });

  it("reads a member card QR link as its token, and a typed display id as itself", () => {
    assert.deepEqual(parseDeskScan("https://club.academorix.com/r/rqr_01JQ.aB-c_9"), {
      kind: "record",
      input: "rqr_01JQ.aB-c_9",
    });
    assert.deepEqual(parseDeskScan("ath-000123"), { kind: "record", input: "ATH-000123" });
  });

  it("ignores anything else, pickup codes included", () => {
    assert.equal(parseDeskScan("academorix://pickup?code=123456"), null);
    assert.equal(parseDeskScan("hello"), null);
    assert.equal(parseDeskScan(""), null);
  });
});
