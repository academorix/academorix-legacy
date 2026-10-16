#!/usr/bin/env node
/* Backlog 3D.7: the check-in station's scanner reader, PIN lock and arrival lookup. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createPinRecord,
  createScanReader,
  firstName,
  isPinRecord,
  locateArrival,
  lockoutMs,
  normalizeScan,
  verifyPin,
} from "../src/lib/desktop/kiosk-model.ts";

/** Type `text` as a scanner does (every `gap` ms) and press Enter; returns what the reader answered. */
function type(reader, text, gap, start = 1000) {
  let out = null;
  let at = start;
  for (const ch of text) {
    out = reader.push(ch, at) ?? out;
    at += gap;
  }
  return reader.push("Enter", at) ?? out;
}

test("a burst of keys ending in Enter is one scan", () => {
  assert.equal(type(createScanReader(), "ATH-000123", 5), "ATH-000123");
});

test("slow typing is a person, not a scan: only the last burst counts", () => {
  const r = createScanReader();
  // 200 ms between keys restarts the buffer each time: the answer is the single last character.
  assert.equal(type(r, "ATH-1", 200), null);
});

test("too short is ignored, named keys never join a code, controls are stripped", () => {
  const r = createScanReader();
  assert.equal(type(r, "AB", 5), null);
  r.push("Shift", 5000);
  assert.equal(type(r, "ATH-9", 5, 6000), "ATH-9");
  assert.equal(normalizeScan("  AT\u0000H-1\n "), "ATH-1");
  assert.equal(normalizeScan("x".repeat(200)).length, 64);
});

test("PIN: only 4 to 8 digits, stored as a salted hash, verified without the digits", async () => {
  await assert.rejects(() => createPinRecord("12"));
  await assert.rejects(() => createPinRecord("12ab"));
  const rec = await createPinRecord("4821");
  assert.ok(isPinRecord(rec));
  assert.ok(!JSON.stringify(rec).includes("4821"));
  assert.equal(await verifyPin("4821", rec), true);
  assert.equal(await verifyPin("4822", rec), false);
  assert.equal(await verifyPin("abcd", rec), false);
  const other = await createPinRecord("4821");
  assert.notEqual(other.hash, rec.hash); // fresh salt per record
});

test("a stored value that isn't a PIN record is refused", () => {
  assert.equal(isPinRecord(null), false);
  assert.equal(isPinRecord({ salt: "x", hash: "y", iterations: 1 }), false);
  assert.equal(isPinRecord("1234"), false);
});

test("lockout: five free tries, then 30 s doubling up to five minutes", () => {
  assert.equal(lockoutMs(0), 0);
  assert.equal(lockoutMs(4), 0);
  assert.equal(lockoutMs(5), 30_000);
  assert.equal(lockoutMs(6), 60_000);
  assert.equal(lockoutMs(20), 300_000);
});

const session = (over) => ({
  eventId: "evt_1",
  canCheckIn: true,
  startsAt: "2026-10-16T16:00:00Z",
  arrivals: [{ athleteId: "ath_1", name: "Adam Haddad", state: "expected", hasMedicalAlert: true }],
  ...over,
});

test("a scan checks in to the earliest session still open", () => {
  const later = session({ eventId: "evt_2", startsAt: "2026-10-16T18:00:00Z" });
  const r = locateArrival([later, session()], "ath_1");
  assert.deepEqual(r, {
    kind: "check_in",
    eventId: "evt_1",
    athleteId: "ath_1",
    name: "Adam Haddad",
    medical: true,
  });
});

test("already in, not today, cancelled and no-permission sessions", () => {
  const inside = session({
    arrivals: [{ athleteId: "ath_1", name: "Adam H", state: "checked_in", hasMedicalAlert: false }],
  });
  assert.deepEqual(locateArrival([inside], "ath_1"), { kind: "already", name: "Adam H" });
  assert.deepEqual(locateArrival([session()], "ath_other"), { kind: "none" });
  assert.deepEqual(locateArrival([session({ cancelled: true })], "ath_1"), { kind: "none" });
  assert.deepEqual(locateArrival([session({ canCheckIn: false })], "ath_1"), { kind: "none" });
});

test("only a first name faces the queue", () => {
  assert.equal(firstName("  Adam   Haddad "), "Adam");
  assert.equal(firstName(""), "");
});
