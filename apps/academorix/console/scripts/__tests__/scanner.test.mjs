#!/usr/bin/env node
/* Backlog 3D.7: HID scanner input — a fast burst ended by Enter / Tab is a scan, typing is not. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createScanBuffer,
  createScanDeduper,
  withoutScan,
} from "../../src/functions/scanner.function.ts";

const feed = (b, s, gap, from = 0) => [...s].forEach((c, i) => b.push(c, from + i * gap));

test("a fast burst ended by Enter is a scan", () => {
  const b = createScanBuffer();
  feed(b, "ATH123", 10);
  assert.equal(b.push("Enter", 70), "ATH123");
});

test("a scanner that ends with Tab is read too", () => {
  const b = createScanBuffer();
  feed(b, "ATH123", 10);
  assert.equal(b.push("Tab", 70), "ATH123");
});

test("slow human typing is not a scan", () => {
  const b = createScanBuffer();
  feed(b, "ATH123", 200);
  assert.equal(b.push("Enter", 1300), null);
});

test("too-short bursts are ignored", () => {
  const b = createScanBuffer();
  feed(b, "ab", 10);
  assert.equal(b.push("Enter", 30), null);
});

test("a pause starts the burst over", () => {
  const b = createScanBuffer();
  feed(b, "xx", 10);
  feed(b, "482913", 10, 500);
  assert.equal(b.push("Enter", 600), "482913");
});

test("modifier and navigation keys are not part of a code", () => {
  const b = createScanBuffer();
  b.push("Shift", 0);
  feed(b, "AB12", 10, 5);
  b.push("ArrowLeft", 50);
  assert.equal(b.push("Enter", 55), "AB12");
});

test("an over-long burst is dropped, and a reset forgets a half-typed one", () => {
  const b = createScanBuffer({ maxLength: 8 });
  feed(b, "123456789", 5);
  assert.equal(b.push("Enter", 60), null);
  feed(b, "1234", 5, 100);
  b.reset();
  assert.equal(b.push("Enter", 130), null);
});

test("the scan is taken back out of the field it was typed into", () => {
  assert.equal(withoutScan("ann482913", "482913"), "ann");
  assert.equal(withoutScan("482913", "482913"), "");
  assert.equal(withoutScan("ann", "482913"), "ann");
});

test("the same code twice in a row is read once", () => {
  const fresh = createScanDeduper(2000);
  assert.equal(fresh("A1B2", 0), true);
  assert.equal(fresh("A1B2", 500), false);
  assert.equal(fresh("C3D4", 600), true);
  assert.equal(fresh("C3D4", 3000), true);
  assert.equal(fresh("A1B2", 3100), true);
});
