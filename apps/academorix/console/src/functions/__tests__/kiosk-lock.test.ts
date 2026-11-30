import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ENTRY_TTL_MS,
  MAX_FAILURES,
  clearStationEntry,
  clearStationOpening,
  freshStationEntry,
  hasStationOpening,
  judgeOpening,
  keepStationOpening,
  markStationEntry,
  pinStorageKey,
  readPin,
  savePin,
  settleOpening,
  stationOwner,
  type LockStorage,
} from "../kiosk-lock.function";

/*
 * The station's "opened on purpose" verdict (reviews L2, S2, N6; ACA-2239). Two storages, like the
 * browser: `device` is localStorage (the press leaves its note here), `tab` is sessionStorage (the
 * verdict is kept here so a remount of the same opening is not signed out).
 */

function memory(): LockStorage & { dump(): Record<string, string> } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

const T0 = 1_800_000_000_000;
const OWNER = pinStorageKey("usr_front_desk", "ten_oryx");
const OTHER_MEMBER = pinStorageKey("usr_someone_else", "ten_oryx");
const OTHER_ACADEMY = pinStorageKey("usr_front_desk", "ten_other");

describe("the opening note", () => {
  it("answers the press time for the member and academy that pressed", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    assert.equal(freshStationEntry(device, OWNER, T0 + 1_000), T0);
  });

  it("is not another member's, nor the same member's in another academy", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    assert.equal(freshStationEntry(device, OTHER_MEMBER, T0 + 1_000), null);
    assert.equal(freshStationEntry(device, OTHER_ACADEMY, T0 + 1_000), null);
  });

  it("lasts ENTRY_TTL_MS and not a millisecond more", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    assert.equal(freshStationEntry(device, OWNER, T0 + ENTRY_TTL_MS), T0);
    assert.equal(freshStationEntry(device, OWNER, T0 + ENTRY_TTL_MS + 1), null);
  });

  it("is refused from the future and when unreadable (a legacy bare timestamp, junk)", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0 + 60_000);
    assert.equal(freshStationEntry(device, OWNER, T0), null);
    device.setItem("academorix.kiosk.entry.v1", String(T0));
    assert.equal(freshStationEntry(device, OWNER, T0 + 1_000), null);
    device.setItem("academorix.kiosk.entry.v1", "{not json");
    assert.equal(freshStationEntry(device, OWNER, T0 + 1_000), null);
  });

  it("is spent by clearStationEntry", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    clearStationEntry(device);
    assert.equal(freshStationEntry(device, OWNER, T0 + 1_000), null);
  });
});

describe("the tab's opening marker", () => {
  it("is kept for its owner and carries the original press time", () => {
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    assert.equal(hasStationOpening(tab, OWNER, T0 + 5_000), true);
  });

  it("never outlives ENTRY_TTL_MS from the press", () => {
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    assert.equal(hasStationOpening(tab, OWNER, T0 + ENTRY_TTL_MS), true);
    assert.equal(hasStationOpening(tab, OWNER, T0 + ENTRY_TTL_MS + 1), false);
  });

  it("does not belong to another member or academy", () => {
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    assert.equal(hasStationOpening(tab, OTHER_MEMBER, T0 + 1_000), false);
    assert.equal(hasStationOpening(tab, OTHER_ACADEMY, T0 + 1_000), false);
  });

  it("is spent by clearStationOpening", () => {
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    clearStationOpening(tab);
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), false);
  });

  it("reads nothing from unreadable content", () => {
    const tab = memory();
    tab.setItem("academorix.kiosk.opening.v1", "1");
    assert.equal(hasStationOpening(tab, OWNER, T0), false);
  });
});

describe("judgeOpening + settleOpening", () => {
  it("lets a station stand on the member's own fresh note, spends it and keeps the verdict", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    const verdict = judgeOpening(device, tab, OWNER, T0 + 2_000);
    assert.deepEqual(verdict, { orphaned: false, pressedAt: T0 });
    settleOpening(device, tab, OWNER, verdict);
    assert.equal(freshStationEntry(device, OWNER, T0 + 2_000), null, "the note is spent (N6)");
    assert.equal(hasStationOpening(tab, OWNER, T0 + 2_000), true);
  });

  it("keeps the verdict when the browser refuses tab storage (the note still decides once)", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    const verdict = judgeOpening(device, null, OWNER, T0 + 1_000);
    assert.equal(verdict.orphaned, false);
    settleOpening(device, null, OWNER, verdict);
    assert.equal(judgeOpening(device, null, OWNER, T0 + 2_000).orphaned, true);
  });

  it("signs out a station with no PIN, no note and no marker (typed address, site data cleared)", () => {
    const verdict = judgeOpening(memory(), memory(), OWNER, T0);
    assert.equal(verdict.orphaned, true);
  });

  it("signs out when only another member's note is on the device", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OTHER_MEMBER, T0);
    assert.equal(judgeOpening(device, tab, OWNER, T0 + 1_000).orphaned, true);
  });

  it("signs out when only another member's marker is in the tab", () => {
    const tab = memory();
    keepStationOpening(tab, OTHER_MEMBER, T0);
    assert.equal(judgeOpening(memory(), tab, OWNER, T0 + 1_000).orphaned, true);
  });

  it("drops an expired or foreign marker when it signs out", () => {
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    const verdict = judgeOpening(memory(), tab, OWNER, T0 + ENTRY_TTL_MS + 1);
    assert.equal(verdict.orphaned, true);
    settleOpening(memory(), tab, OWNER, verdict);
    assert.deepEqual(tab.dump(), {});
  });

  it("lets a record decide alone: a live PIN record never needs a note or marker", async () => {
    const device = memory();
    await savePin(device, OWNER, "2580", 2, 1_000);
    assert.equal(judgeOpening(device, memory(), OWNER, T0).orphaned, false);
  });

  it("signs out a record with ten misses even with a fresh note and a marker (S2)", async () => {
    const device = memory();
    const tab = memory();
    const record = await savePin(device, OWNER, "2580", 2, 1_000);
    device.setItem(OWNER, JSON.stringify({ ...record, failures: MAX_FAILURES }));
    markStationEntry(device, OWNER, T0);
    keepStationOpening(tab, OWNER, T0);
    const verdict = judgeOpening(device, tab, OWNER, T0 + 1_000);
    assert.equal(verdict.orphaned, true);
    settleOpening(device, tab, OWNER, verdict);
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), false, "no marker survives it");
    assert.equal(freshStationEntry(device, OWNER, T0 + 1_000), null);
  });

  it("a record with nine misses is not exhausted", async () => {
    const device = memory();
    const record = await savePin(device, OWNER, "2580", 2, 1_000);
    device.setItem(OWNER, JSON.stringify({ ...record, failures: MAX_FAILURES - 1 }));
    assert.equal(judgeOpening(device, memory(), OWNER, T0).orphaned, false);
    assert.notEqual(readPin(device, OWNER), null);
  });

  it("spends a stale marker once a PIN record exists", async () => {
    const device = memory();
    const tab = memory();
    keepStationOpening(tab, OWNER, T0);
    await savePin(device, OWNER, "2580", 2, 1_000);
    settleOpening(device, tab, OWNER, judgeOpening(device, tab, OWNER, T0 + 1_000));
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), false);
  });
});

describe("stationOwner", () => {
  it("is the member's and the academy's PIN key", () => {
    assert.equal(
      stationOwner({ user: { id: "usr_front_desk" }, activeTenantId: "ten_oryx" }),
      OWNER,
    );
  });

  it("is null with no member or no active academy", () => {
    assert.equal(stationOwner(null), null);
    assert.equal(stationOwner({ user: { id: "usr_front_desk" }, activeTenantId: null }), null);
  });
});
