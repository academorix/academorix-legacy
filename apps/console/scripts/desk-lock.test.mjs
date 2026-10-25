#!/usr/bin/env node
/* The Desk's shared-desk lock (OD-7): idle relock from the academy setting, the PIN verifier. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isIdle,
  MAX_MISSES,
  newPinRecord,
  parsePinRecord,
  relockMs,
  tryPin,
  validPin,
} from "../src/components/dashboard/desk/desk-lock-model.ts";

test("relock follows frontDesk.sharedDesk.idleRelockMinutes, 2 minutes by default", () => {
  assert.equal(relockMs([]), 120_000);
  assert.equal(relockMs([{ key: "frontDesk.sharedDesk.idleRelockMinutes", value: 5 }]), 300_000);
  assert.equal(relockMs([{ key: "frontDesk.sharedDesk.idleRelockMinutes", value: 0 }]), 120_000);
  assert.equal(relockMs([{ key: "frontDesk.sharedDesk.idleRelockMinutes", value: "x" }]), 120_000);
  assert.equal(isIdle(0, 119_999, 120_000), false);
  assert.equal(isIdle(0, 120_000, 120_000), true);
});

test("a PIN is 4–6 digits", () => {
  for (const ok of ["1234", "123456"]) assert.equal(validPin(ok), true, ok);
  for (const bad of ["123", "1234567", "12a4", ""]) assert.equal(validPin(bad), false, bad);
});

test("only a salted hash is kept; misses count and run out into a sign-out", async () => {
  const r = await newPinRecord("2468");
  assert.ok(!JSON.stringify(r).includes("2468"));
  assert.notEqual((await newPinRecord("2468")).hash, r.hash, "a fresh salt each time");
  assert.equal((await tryPin(r, "2468")).ok, true);
  let rec = r;
  for (let i = 1; i <= MAX_MISSES; i++) {
    const out = await tryPin(rec, "0000");
    assert.equal(out.ok, false);
    assert.equal(out.record.misses, i);
    assert.equal(out.signOut, i === MAX_MISSES);
    rec = out.record;
  }
  const back = await tryPin({ ...r, misses: 3 }, "2468");
  assert.equal(back.record.misses, 0);
});

test("a stored record parses back; junk is ignored", () => {
  assert.deepEqual(parsePinRecord('{"salt":"s","hash":"h","misses":2}'), {
    salt: "s",
    hash: "h",
    misses: 2,
  });
  assert.equal(parsePinRecord("nope"), null);
  assert.equal(parsePinRecord(null), null);
  assert.equal(parsePinRecord('{"salt":1}'), null);
});
