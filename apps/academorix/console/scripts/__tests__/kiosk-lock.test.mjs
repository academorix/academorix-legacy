#!/usr/bin/env node
/*
 * Backlog 3D.7 (ADR 0036): the check-in station's PIN lock. A PIN is hashed with a salt and never
 * stored; five wrong tries lock the station for five minutes, and the tenth ends the session.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  changePin,
  clearStationEntry,
  clearStationOpen,
  clearStationSignOutNote,
  FORGOT_PIN_AFTER_FAILURES,
  forgotPinOffered,
  hasStationSignOutNote,
  isStationOpenFor,
  markStationOpen,
  markStationSignOut,
  cooldownMs,
  clearPin,
  ENTRY_TTL_MS,
  freshStationEntry,
  judgeOpening,
  isWeakPin,
  markStationEntry,
  MAX_FAILURES,
  pinStorageKey,
  readPin,
  saveIdleMinutes,
  savePin,
  verifyPin,
} from "../../src/functions/kiosk-lock.function.ts";

const memory = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    dump: () => [...m.values()].join("\n"),
  };
};
// Few iterations: the tests are about the lock's rules, not the cost of the hash.
const ITER = 1000;
const KEY = pinStorageKey("usr_1", "ten_1");
// What a station mounting on this device decides, with no tab marker (a first mount): sign out?
const lockRecordMissing = (storage, key, now) => judgeOpening(storage, null, key, now).orphaned;
const hasFreshStationEntry = (storage, now) => freshStationEntry(storage, KEY, now) !== null;

test("the key is per member and academy", () => {
  assert.notEqual(pinStorageKey("usr_1", "ten_1"), pinStorageKey("usr_2", "ten_1"));
  assert.notEqual(pinStorageKey("usr_1", "ten_1"), pinStorageKey("usr_1", "ten_2"));
});

test("weak PINs are refused: repeats and runs", async () => {
  for (const weak of ["1111", "0000", "1234", "4321", "56789", "98765"])
    assert.equal(isWeakPin(weak), true, weak);
  for (const ok of ["1357", "2580", "4829", "1212", "12345679"])
    assert.equal(isWeakPin(ok), false, ok);
  const s = memory();
  await assert.rejects(savePin(s, KEY, "1111", 2, ITER), /weak_pin/);
  await assert.rejects(savePin(s, KEY, "12", 2, ITER), /weak_pin/);
  assert.equal(readPin(s, KEY), null);
});

test("the PIN is stored as a salted hash, never as itself", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 5, ITER);
  assert.equal(s.dump().includes("4829"), false);
  const r = readPin(s, KEY);
  // Only the verifier, the idle timeout and the miss counter: not even the PIN's length.
  assert.deepEqual(Object.keys(r).toSorted(), [
    "failures",
    "hash",
    "idleMinutes",
    "iterations",
    "lockedUntil",
    "salt",
    "v",
  ]);
  assert.equal(r.idleMinutes, 5);
  assert.equal(r.failures, 0);
  // Two devices (or two PIN changes) never share a hash.
  const other = memory();
  await savePin(other, KEY, "4829", 5, ITER);
  assert.notEqual(readPin(other, KEY).hash, r.hash);
});

test("the right PIN unlocks and clears earlier misses; a wrong one counts", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const wrong = await verifyPin(s, KEY, "0000", 1000);
  assert.deepEqual(wrong, {
    ok: false,
    reason: "wrong",
    failures: 1,
    retryAt: null,
    signOut: false,
  });
  assert.deepEqual(await verifyPin(s, KEY, "4829", 2000), { ok: true });
  assert.equal(readPin(s, KEY).failures, 0);
});

test("the fifth miss starts a cooldown, and no PIN is looked at while it lasts", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const now = 1_000_000;
  for (let i = 1; i <= 4; i++) {
    const r = await verifyPin(s, KEY, "0000", now);
    assert.equal(r.retryAt, null, `miss ${i}`);
  }
  const fifth = await verifyPin(s, KEY, "0000", now);
  assert.equal(fifth.retryAt, now + 5 * 60_000);
  // Even the right PIN is not looked at until the wait is over.
  assert.deepEqual(await verifyPin(s, KEY, "4829", now + 10_000), {
    ok: false,
    reason: "cooldown",
    retryAt: now + 5 * 60_000,
  });
  assert.deepEqual(await verifyPin(s, KEY, "4829", now + 5 * 60_000 + 1), { ok: true });
});

test("five misses lock the station for five minutes", () => {
  assert.equal(cooldownMs(1), 0);
  assert.equal(cooldownMs(4), 0);
  assert.equal(cooldownMs(5), 5 * 60_000);
  assert.equal(cooldownMs(9), 5 * 60_000);
});

test("P6: the last miss asks to sign out but leaves the record for the sign-out to clear", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  let now = 0;
  let last;
  for (let i = 0; i < MAX_FAILURES; i++) {
    now += 20 * 60_000; // past any cooldown
    last = await verifyPin(s, KEY, "0000", now);
  }
  assert.equal(last.signOut, true);
  // Still there (a failed server sign-out must not leave the station without its PIN) ...
  assert.equal(readPin(s, KEY).failures, MAX_FAILURES);
  // ... and it hands out no more tries (S2): not even the right PIN is checked, however long we
  // wait; it only says "sign out".
  for (const later of [now + 1, now + 6 * 60_000, now + 24 * 3_600_000]) {
    const again = await verifyPin(s, KEY, "4829", later);
    assert.equal(again.ok, false);
    assert.equal(again.signOut, true);
  }
  // A reload (a fresh mount) sees the same: the station signs out, no PIN pad.
  assert.equal(lockRecordMissing(s, KEY, now + 1), true);
  assert.equal(readPin(s, KEY).failures, MAX_FAILURES);
  // The sign-out (endStationSession) is what clears it.
  clearPin(s, KEY);
  assert.deepEqual(await verifyPin(s, KEY, "4829", now + 1), { ok: false, reason: "none" });
});

test("the idle timeout changes without touching the PIN; clearing forgets everything", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const before = readPin(s, KEY);
  const after = saveIdleMinutes(s, KEY, 10);
  assert.equal(after.idleMinutes, 10);
  assert.equal(after.hash, before.hash);
  clearPin(s, KEY);
  assert.equal(readPin(s, KEY), null);
  assert.equal(saveIdleMinutes(s, KEY, 5), null);
});

test("a damaged record is no record", () => {
  const s = memory();
  s.setItem(KEY, "{not json");
  assert.equal(readPin(s, KEY), null);
  s.setItem(KEY, JSON.stringify({ v: 1, salt: "x" }));
  assert.equal(readPin(s, KEY), null);
});

// --- review H1: a new PIN needs the old one --------------------------------------------------------

test("H1: a new PIN needs the current PIN; a wrong one changes nothing and counts as a miss", async () => {
  const s = memory();
  const first = await savePin(s, KEY, "4829", 5, ITER);
  const refused = await changePin(s, KEY, "0000", "7351", 1000, ITER);
  assert.deepEqual(refused, {
    ok: false,
    reason: "wrong",
    failures: 1,
    retryAt: null,
    signOut: false,
  });
  // The stored PIN is still the first one, and the miss is on its counter.
  assert.equal(readPin(s, KEY).hash, first.hash);
  assert.equal(readPin(s, KEY).failures, 1);
  assert.deepEqual(await verifyPin(s, KEY, "4829", 2000), { ok: true });
});

test("H1: with the current PIN the new one replaces it, keeping the idle timeout", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 5, ITER);
  const r = await changePin(s, KEY, "4829", "7351", 1000, ITER);
  assert.equal(r.ok, true);
  assert.equal(r.record.idleMinutes, 5);
  assert.deepEqual(await verifyPin(s, KEY, "7351", 2000), { ok: true });
  assert.equal((await verifyPin(s, KEY, "4829", 3000)).ok, false);
  // A weak new PIN is still refused, even with the right old one.
  await assert.rejects(changePin(s, KEY, "7351", "1111", 4000, ITER), /weak_pin/);
});

test("H1: changing the PIN is refused while the station is cooling down, and with no PIN at all", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const now = 1_000_000;
  for (let i = 0; i < 5; i++) await verifyPin(s, KEY, "0000", now);
  const r = await changePin(s, KEY, "4829", "7351", now + 1000, ITER);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "cooldown");
  assert.deepEqual(await changePin(memory(), KEY, "4829", "7351", now, ITER), {
    ok: false,
    reason: "none",
  });
});

// --- review L2: a missing lock record signs out -------------------------------------------------

test("L2: no PIN record and nobody opened the station on purpose means sign out", async () => {
  const s = memory();
  const now = 5_000_000;
  // Site data cleared, or a typed address: no record, no note.
  assert.equal(lockRecordMissing(s, KEY, now), true);
  // Pressing "Check-in station" in the console leaves a note: the first PIN may be set.
  markStationEntry(s, KEY, now - 1000);
  assert.equal(lockRecordMissing(s, KEY, now), false);
  // The note is short-lived, and is spent when the PIN is saved.
  const marked = now - 1000;
  assert.equal(hasFreshStationEntry(s, marked + ENTRY_TTL_MS), true);
  assert.equal(hasFreshStationEntry(s, marked + ENTRY_TTL_MS + 1), false);
  clearStationEntry(s);
  assert.equal(lockRecordMissing(s, KEY, now), true);
  // With a PIN on the device the station is simply locked, never signed out.
  await savePin(s, KEY, "4829", 2, ITER);
  assert.equal(lockRecordMissing(s, KEY, now), false);
  clearPin(s, KEY);
  assert.equal(lockRecordMissing(s, KEY, now), true);
});

test("L2: a note from the future, or an unreadable one, is no note", () => {
  const s = memory();
  markStationEntry(s, KEY, 9_000_000);
  assert.equal(hasFreshStationEntry(s, 1_000_000), false);
  s.setItem("academorix.kiosk.entry.v1", "soon");
  assert.equal(hasFreshStationEntry(s, 1_000_000), false);
});

// --- review N3: the "station open" flag ----------------------------------------------------------

test("N3 + P2: the open flag names the member and academy, and is cleared only on purpose", () => {
  const s = memory();
  const mine = pinStorageKey("usr_1", "ten_1");
  assert.equal(isStationOpenFor(s, mine), false);
  markStationOpen(s, mine);
  assert.equal(isStationOpenFor(s, mine), true);
  // P2: another member, or the same member in another academy, is not held at this station.
  assert.equal(isStationOpenFor(s, pinStorageKey("usr_2", "ten_1")), false);
  assert.equal(isStationOpenFor(s, pinStorageKey("usr_1", "ten_2")), false);
  // Clearing the PIN (a lock reset) does not clear it: only the exit paths call clearStationOpen.
  clearPin(s, KEY);
  assert.equal(isStationOpenFor(s, mine), true);
  clearStationOpen(s);
  assert.equal(isStationOpenFor(s, mine), false);
});

// --- review P1 ------------------------------------------------------------------------------------

test("P1: 'Forgot the PIN' is offered only once five wrong tries started the cooldown", async () => {
  assert.equal(FORGOT_PIN_AFTER_FAILURES, 5);
  for (const n of [0, 1, 4]) assert.equal(forgotPinOffered(n, 0, 1000), false, String(n));
  for (const n of [5, 6, 9]) assert.equal(forgotPinOffered(n, 0, 1000), true, String(n));
  // R2: and not while the first cooldown is still counting down; the moment it ends, it is offered.
  assert.equal(forgotPinOffered(5, 1_300_000, 1_000_000), false);
  assert.equal(forgotPinOffered(5, 1_300_000, 1_299_999), false);
  assert.equal(forgotPinOffered(5, 1_300_000, 1_300_000), true);
  // The count is the record's own, so it survives a reload: five misses leave failures = 5.
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const before = readPin(s, KEY);
  assert.equal(forgotPinOffered(before.failures, before.lockedUntil, 1_000_000), false);
  for (let i = 0; i < 5; i++) await verifyPin(s, KEY, "0000", 1_000_000);
  const after = readPin(s, KEY);
  // Five misses start the cooldown: not offered during it, offered once it has run out.
  assert.equal(forgotPinOffered(after.failures, after.lockedUntil, 1_000_001), false);
  assert.equal(forgotPinOffered(after.failures, after.lockedUntil, after.lockedUntil), true);
});

test("P1: a station sign-out note stays until it is cleared", () => {
  const s = memory();
  assert.equal(hasStationSignOutNote(s), false);
  markStationSignOut(s);
  assert.equal(hasStationSignOutNote(s), true);
  clearStationSignOutNote(s);
  assert.equal(hasStationSignOutNote(s), false);
});

// --- review S3: the miss is counted before the hash ----------------------------------------------

test("S3: parallel wrong tries (two tabs) are each counted, not all tested against the same count", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  const now = 1_000_000;
  // Five at the same moment: before the fix each read failures 0 and wrote 1.
  const results = await Promise.all(
    Array.from({ length: 5 }, () => verifyPin(s, KEY, "0000", now)),
  );
  assert.equal(
    results.every((r) => r.ok === false),
    true,
  );
  assert.equal(readPin(s, KEY).failures, 5);
  // The fifth in parallel has started the cooldown: the next try is not even looked at.
  assert.equal((await verifyPin(s, KEY, "4829", now + 1000)).reason, "cooldown");
});

test("S3: a right PIN clears the miss it was counted as", async () => {
  const s = memory();
  await savePin(s, KEY, "4829", 2, ITER);
  await verifyPin(s, KEY, "0000", 1000);
  assert.equal(readPin(s, KEY).failures, 1);
  assert.deepEqual(await verifyPin(s, KEY, "4829", 2000), { ok: true });
  assert.deepEqual([readPin(s, KEY).failures, readPin(s, KEY).lockedUntil], [0, 0]);
});
