#!/usr/bin/env node
import assert from "node:assert/strict";
import { test } from "node:test";

import { createScanBuffer } from "../src/lib/scanner.ts";

const feed = (b, s, gap) => [...s].forEach((c, i) => b.push(c, i * gap));

test("a fast burst ended by Enter is a scan", () => {
  const b = createScanBuffer();
  feed(b, "ATH123", 10);
  assert.equal(b.push("Enter", 70), "ATH123");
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
