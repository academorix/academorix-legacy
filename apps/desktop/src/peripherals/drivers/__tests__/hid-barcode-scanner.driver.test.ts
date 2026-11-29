// Academorix file contract:
// Purpose: the keyboard-wedge scanner's burst timing: a fast burst ending in Enter is a scan; slow typing, a late Enter,
//          held keys, modified keys, a burst split across two pages, too short or too long codes and control characters
//          never are; the key stream runs only while someone listens; and the shared port test of @academorix/peripherals.
// Boundary: a fake key stream and clock; Electron is never loaded.
// Runtime: node --test.
// Governing contract: ACA-2792 (scanner burst-timing tests).

import assert from "node:assert/strict";
import { test } from "node:test";

import { portContractCases } from "@academorix/peripherals/testing";

import { createKeyRelay } from "../../functions/key-relay.function.ts";
import type { KeyInput } from "../../types/key-input.type.ts";
import { HidBarcodeScannerDriver } from "../hid-barcode-scanner.driver.ts";

const CONFIG = { keyGapMs: 50, minLength: 3, maxLength: 16 };

/** A scanner over a relay and a clock the test moves. */
function rig(config: unknown = CONFIG) {
  const relay = createKeyRelay();
  const clock = { now: 1_000 };
  const scanner = new HidBarcodeScannerDriver(config, relay.source, () => clock.now);
  const key = (k: string, more: Partial<KeyInput> = {}, gap = 10) => {
    clock.now += gap;
    relay.push({
      type: "keyDown",
      key: k,
      isAutoRepeat: false,
      control: false,
      meta: false,
      alt: false,
      source: 1,
      ...more,
    });
  };
  /** Types `text` then Enter, `gap` ms apart. */
  const type = (text: string, gap = 10, more: Partial<KeyInput> = {}) => {
    for (const ch of text) key(ch, more, gap);
    key("Enter", more, gap);
  };
  return { relay, clock, scanner, key, type };
}

test("a fast burst ending in Enter is one scan, delivered to every listener", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.type("PK-7F3Q-91");
  r.type("4006381333931", 5);
  assert.deepEqual(heard, ["PK-7F3Q-91", "4006381333931"]);
});

test("a key exactly at the gap still counts; one key over it starts again", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.type("ABC123", 50);
  assert.deepEqual(heard, ["ABC123"]);
  r.type("XYZ789", 51);
  assert.deepEqual(heard, ["ABC123"]);
});

test("a person typing, then pausing before Enter, is never a scan", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  for (const ch of "hello") r.key(ch, {}, 150);
  r.key("Enter", {}, 150);
  r.type("ABC", 10);
  heard.length = 0;
  for (const ch of "ABCD") r.key(ch, {}, 10);
  r.key("Enter", {}, 400);
  assert.deepEqual(heard, []);
});

test("slow keys before a pause never join the burst after it", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.key("x", {}, 500);
  r.key("y", {}, 500);
  [..."CODE42"].forEach((ch, i) => r.key(ch, {}, i === 0 ? 120 : 8));
  r.key("Enter", {}, 8);
  assert.deepEqual(heard, ["CODE42"]);
});

test("held keys, modified keys, key-ups and named keys never join a code", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.key("A");
  r.key("B");
  r.key("B", { isAutoRepeat: true });
  r.key("C");
  r.key("Enter");
  assert.deepEqual(heard, [], "a held key drops the burst");
  r.type("ABC", 10, {});
  assert.deepEqual(heard, ["ABC"]);
  heard.length = 0;
  r.key("1");
  r.key("c", { control: true });
  r.key("v", { meta: true });
  r.key("x", { alt: true });
  r.key("Shift");
  r.key("2");
  r.key("3", { type: "keyUp" });
  r.key("3");
  r.key("Enter");
  assert.deepEqual(heard, ["123"]);
});

test("a burst split across two pages is never one code", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.key("A", { source: 1 });
  r.key("B", { source: 1 });
  r.key("C", { source: 2 });
  r.key("D", { source: 2 });
  r.key("Enter", { source: 2 });
  assert.deepEqual(heard, []);
  r.type("EFG", 10, { source: 2 });
  assert.deepEqual(heard, ["EFG"]);
});

test("too short and too long codes are dropped; the next burst counts again", () => {
  const r = rig();
  const heard: string[] = [];
  r.scanner.onScan((code) => heard.push(code));
  r.type("AB");
  r.type("X".repeat(17));
  r.type("X".repeat(16));
  assert.deepEqual(heard, ["X".repeat(16)]);
});

test("the key stream runs only while someone listens, and a stop is final", () => {
  const r = rig();
  const heard: string[] = [];
  r.type("EARLY1");
  const stop = r.scanner.onScan((code) => heard.push(code));
  r.type("LIVE01");
  stop();
  stop();
  r.type("LATE01");
  assert.deepEqual(heard, ["LIVE01"]);
  const again = r.scanner.onScan((code) => heard.push(code));
  r.type("AGAIN1");
  again();
  assert.deepEqual(heard, ["LIVE01", "AGAIN1"]);
});

test("a config that does not check out refuses its probe and never listens", async () => {
  for (const config of [
    null,
    {},
    { keyGapMs: 5, minLength: 3, maxLength: 16 },
    { ...CONFIG, minLength: 20 },
  ]) {
    const r = rig(config);
    assert.deepEqual(await r.scanner.probe(), {
      ok: false,
      error: { code: "unavailable", capability: "scanner" },
    });
    const heard: string[] = [];
    r.scanner.onScan((code) => heard.push(code))();
    r.type("ABC123");
    assert.deepEqual(heard, []);
  }
  assert.deepEqual(await rig().scanner.probe(), { ok: true, data: undefined });
});

for (const c of portContractCases({
  barcodeScanner: {
    make: () => {
      const r = rig({ keyGapMs: 50, minLength: 3, maxLength: 512 });
      return { scanner: r.scanner, emit: (code: string) => r.type(code) };
    },
    makeAbsent: () => {
      const r = rig(null);
      return { scanner: r.scanner, emit: (code: string) => r.type(code) };
    },
  },
}))
  test(`shared port test (desktop): ${c.name}`, c.run);
