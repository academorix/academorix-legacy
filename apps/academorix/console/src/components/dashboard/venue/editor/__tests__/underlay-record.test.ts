import assert from "node:assert/strict";
import { test } from "node:test";

import {
  fromRecord,
  MAX_IMAGE_BYTES,
  toRecord,
  underlayKey,
  underlayKeysOfOthers,
  underlayPersonOf,
  UNDERLAY_RECORD_VERSION,
} from "../underlay-record.ts";

const image = (over: Record<string, unknown> = {}) => ({
  kind: "image" as const,
  name: "site.png",
  blob: new Blob([new Uint8Array(16)], { type: "image/png" }),
  pixels: [800, 600] as [number, number],
  segments: null,
  units: null,
  at: [3, 4] as [number, number],
  scale: 0.25,
  opacity: 0.6,
  visible: true,
  calibrated: true,
  ...over,
});
const dxf = (over: Record<string, unknown> = {}) => ({
  kind: "dxf" as const,
  name: "plan.dxf",
  blob: null,
  pixels: null,
  segments: [
    [0, 0, 10, 0],
    [10, 0, 10, 5],
  ] as [number, number, number, number][],
  units: [10, 5] as [number, number],
  at: [0, 0] as [number, number],
  scale: 1,
  opacity: 0.7,
  visible: false,
  calibrated: false,
  ...over,
});

test("the key follows the academy, the person and the venue, and is null while any is unknown", () => {
  assert.equal(underlayKey("ten_1", "usr_1", "res_9"), "ten_1:usr_1:res_9");
  assert.notEqual(underlayKey("ten_1", "usr_1", "res_9"), underlayKey("ten_2", "usr_1", "res_9"));
  assert.notEqual(underlayKey("ten_1", "usr_1", "res_9"), underlayKey("ten_1", "usr_2", "res_9"));
  assert.notEqual(underlayKey("ten_1", "usr_1", "res_9"), underlayKey("ten_1", "usr_1", "res_8"));
  assert.equal(underlayKey(null, "usr_1", "res_9"), null);
  assert.equal(underlayKey("ten_1", undefined, "res_9"), null);
  assert.equal(underlayKey("ten_1", "usr_1", ""), null);
});

test("a picture round-trips with its scale, placement and settings", () => {
  const rec = toRecord(image(), 1000)!;
  assert.equal(rec.v, UNDERLAY_RECORD_VERSION);
  assert.equal(rec.savedAt, 1000);
  const back = fromRecord(rec)!;
  assert.equal(back.kind, "image");
  assert.deepEqual(back.pixels, [800, 600]);
  assert.deepEqual(back.at, [3, 4]);
  assert.equal(back.scale, 0.25);
  assert.equal(back.opacity, 0.6);
  assert.equal(back.calibrated, true);
  assert.ok(back.blob instanceof Blob);
});

test("a drawing round-trips its lines and keeps hidden and not-scaled as left", () => {
  const back = fromRecord(toRecord(dxf(), 5))!;
  assert.equal(back.kind, "dxf");
  assert.equal(back.segments!.length, 2);
  assert.deepEqual(back.units, [10, 5]);
  assert.equal(back.visible, false);
  assert.equal(back.calibrated, false);
  assert.equal(back.blob, null);
});

test("the record holds the picture and its settings only", () => {
  const rec = toRecord(image({ src: "blob:http://x/1", owner: "someone" }), 1) as unknown as Record<
    string,
    unknown
  >;
  assert.equal("src" in rec, false);
  assert.equal("owner" in rec, false);
  assert.deepEqual(Object.keys(rec).sort(), [
    "at",
    "blob",
    "calibrated",
    "kind",
    "name",
    "opacity",
    "pixels",
    "savedAt",
    "scale",
    "segments",
    "units",
    "v",
    "visible",
  ]);
});

test("nothing is kept for a picture without its file, an empty file, one over the cap or a drawing without lines", () => {
  assert.equal(toRecord(image({ blob: null }), 1), null);
  assert.equal(toRecord(image({ blob: new Blob([]) }), 1), null);
  assert.equal(toRecord(image({ blob: { size: MAX_IMAGE_BYTES + 1 } }), 1), null);
  assert.equal(toRecord(dxf({ segments: [] }), 1), null);
  assert.equal(toRecord(image({ scale: 0 }), 1), null);
  assert.equal(toRecord(image({ at: [Number.NaN, 0] }), 1), null);
});

test("a record of another version, or a damaged one, reads as nothing", () => {
  const good = toRecord(dxf(), 1)!;
  assert.equal(fromRecord({ ...good, v: UNDERLAY_RECORD_VERSION + 1 }), null);
  assert.equal(fromRecord({ ...good, kind: "pdf" }), null);
  assert.equal(fromRecord({ ...good, scale: -1 }), null);
  assert.equal(fromRecord({ ...good, segments: [[0, 0, 1]] }), null);
  assert.equal(fromRecord({ ...good, units: [0, 5] }), null);
  assert.equal(fromRecord({ ...toRecord(image(), 1)!, blob: "nope" }), null);
  assert.equal(fromRecord(null), null);
  assert.equal(fromRecord("x"), null);
  assert.equal(fromRecord({}), null);
});

test("opacity read back stays inside the slider's range", () => {
  assert.equal(fromRecord({ ...toRecord(dxf(), 1)!, opacity: 5 })!.opacity, 1);
  assert.equal(fromRecord({ ...toRecord(dxf(), 1)!, opacity: 0 })!.opacity, 0.1);
});

test("a picture's key names its person; the same person's other academy is kept, others and personless keys go", () => {
  assert.equal(underlayPersonOf("ten_1:usr_1:res_9"), "usr_1");
  assert.equal(underlayPersonOf("res_9"), null);
  assert.equal(underlayPersonOf("ten_1::res_9"), null);
  const keys = [
    "ten_1:usr_1:res_9",
    "ten_2:usr_1:res_4",
    "ten_1:usr_7:res_9",
    "ten_2:usr_7:res_4",
    "old-key",
  ];
  assert.deepEqual(underlayKeysOfOthers(keys, "usr_1"), [
    "ten_1:usr_7:res_9",
    "ten_2:usr_7:res_4",
    "old-key",
  ]);
  assert.deepEqual(underlayKeysOfOthers(keys, null), keys);
});
