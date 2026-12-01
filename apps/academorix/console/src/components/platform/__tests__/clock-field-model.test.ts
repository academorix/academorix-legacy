import assert from "node:assert/strict";
import { test } from "node:test";
import { clockHourCycle, formatClockValue, parseClockValue } from "../clock-field-model.ts";

test("parses stored clock strings", () => {
  assert.deepEqual(parseClockValue("07:30"), { hour: 7, minute: 30 });
  assert.deepEqual(parseClockValue("7:05"), { hour: 7, minute: 5 });
  assert.deepEqual(parseClockValue(" 23:59 "), { hour: 23, minute: 59 });
  assert.deepEqual(parseClockValue("00:00"), { hour: 0, minute: 0 });
});

test("rejects what is not a clock", () => {
  for (const v of ["", null, undefined, "24:00", "12:60", "ab", "7", "07:3", "07:30:00"])
    assert.equal(parseClockValue(v), null, String(v));
});

test("formats as zero-padded 24-hour", () => {
  assert.equal(formatClockValue({ hour: 7, minute: 5 }), "07:05");
  assert.equal(formatClockValue({ hour: 21, minute: 0 }), "21:00");
});

test("round-trips", () => {
  for (const v of ["00:00", "09:15", "21:00", "23:59"])
    assert.equal(formatClockValue(parseClockValue(v)!), v);
});

test("time fields are 24-hour unless the person chose 12-hour", () => {
  assert.equal(clockHourCycle("locale"), 24);
  assert.equal(clockHourCycle("h24"), 24);
  assert.equal(clockHourCycle("h12"), 12);
});
