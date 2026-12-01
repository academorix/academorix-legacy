import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ENTRY_TTL_MS,
  MAX_FAILURES,
  clearStationOpening,
  hasStationOpening,
  judgeOpening,
  markStationEntry,
  markStationOpen,
  pinStorageKey,
  savePin,
  settleOpening,
  type LockStorage,
  type OpeningVerdict,
} from "../kiosk-lock.function";
import { endStationSession } from "../kiosk-signout.function";

/*
 * ACA-2239. The console's gate unmounts the station while the session reloads and mounts it again:
 * the remount must find the same verdict ("opened on purpose") instead of signing the member out.
 *
 * These drive the exact calls `KioskView` makes at each point of its life (`judgeOpening` in its
 * state initialiser, `settleOpening` in its mount effect, `clearStationOpening` when a PIN is saved
 * or the station is left, `endStationSession` on sign-out) against two real storages. The console's
 * test setup is `node --test` with no DOM, so the view itself is not rendered here: the Playwright
 * spec apps/academorix/journeys/src/__tests__/console/check-in-station.test.ts covers the rendered flow.
 */

function memory(): LockStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

const T0 = 1_800_000_000_000;
const OWNER = pinStorageKey("usr_front_desk", "ten_oryx");

/** One mount of the station: the verdict it reads first, and the effect that settles it. */
function mountStation(device: LockStorage, tab: LockStorage | null, now: number): OpeningVerdict {
  const verdict = judgeOpening(device, tab, OWNER, now);
  settleOpening(device, tab, OWNER, verdict);
  return verdict;
}

describe("a station remounted during its own opening", () => {
  it("shows the PIN set-up on the remount, not the sign-out", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0); // the press on /front-desk

    const first = mountStation(device, tab, T0 + 500);
    assert.equal(first.orphaned, false, "first mount: PIN set-up");

    // The gate unmounts the page (session reloading) and mounts it again: no note, no PIN.
    const second = mountStation(device, tab, T0 + 1_500);
    assert.equal(second.orphaned, false, "remount: still the PIN set-up");

    // A StrictMode double effect and several more remounts change nothing either.
    settleOpening(device, tab, OWNER, second);
    assert.equal(mountStation(device, tab, T0 + 3_000).orphaned, false);
  });

  it("is signed out once the PIN has been saved and the record is cleared (the next opening needs a press)", async () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    mountStation(device, tab, T0 + 500);

    // The PIN is saved: the view spends the marker.
    await savePin(device, OWNER, "2580", 2, 1_000);
    clearStationOpening(tab);
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), false);

    // The record now decides; take it away (sign-out elsewhere, site data) and nothing lets it stand.
    device.removeItem(OWNER);
    assert.equal(mountStation(device, tab, T0 + 2_000).orphaned, true);
  });

  it("is signed out after the station is left, in a new tab or the same one", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    mountStation(device, tab, T0 + 500);

    // `leave` (first-run Cancel): the marker is spent.
    clearStationOpening(tab);
    assert.equal(mountStation(device, tab, T0 + 1_000).orphaned, true, "typed address, same tab");

    // A new tab has its own, empty sessionStorage and the note was spent on the first mount.
    assert.equal(mountStation(device, memory(), T0 + 1_000).orphaned, true, "a new tab");
  });

  it("is signed out after a station sign-out, which also spends the marker", async () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    mountStation(device, tab, T0 + 500);

    const ended = await endStationSession({
      serverSignOut: async () => undefined,
      localSignOut: async () => undefined,
      releaseWindow: async () => undefined,
      storage: device,
      tabStorage: tab,
      pinKey: OWNER,
    });
    assert.equal(ended, "ended");
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), false);
    assert.equal(mountStation(device, tab, T0 + 1_000).orphaned, true);
  });

  it("keeps the marker when the server could not sign the member out", async () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    mountStation(device, tab, T0 + 500);

    const ended = await endStationSession({
      serverSignOut: async () => {
        throw new Error("offline");
      },
      localSignOut: async () => undefined,
      releaseWindow: async () => undefined,
      storage: device,
      tabStorage: tab,
      pinKey: OWNER,
    });
    assert.equal(ended, "failed");
    assert.equal(hasStationOpening(tab, OWNER, T0 + 1_000), true, "the session is still live");
  });

  it("never lets a remount past ENTRY_TTL_MS stand", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    assert.equal(mountStation(device, tab, T0 + 500).orphaned, false);
    assert.equal(mountStation(device, tab, T0 + ENTRY_TTL_MS).orphaned, false);
    assert.equal(mountStation(device, tab, T0 + ENTRY_TTL_MS + 1).orphaned, true);
  });
});

describe("a station that was not opened by a press still signs out", () => {
  it("on a first mount with no note (typed address, cleared site data)", () => {
    assert.equal(mountStation(memory(), memory(), T0).orphaned, true);
  });

  it("on a remount that follows such a mount", () => {
    const device = memory();
    const tab = memory();
    assert.equal(mountStation(device, tab, T0).orphaned, true);
    assert.equal(mountStation(device, tab, T0 + 100).orphaned, true);
  });

  it("on a first mount with only an expired note", () => {
    const device = memory();
    markStationEntry(device, OWNER, T0);
    assert.equal(mountStation(device, memory(), T0 + ENTRY_TTL_MS + 1).orphaned, true);
  });

  it("for another member who signs in on the browser after the press", () => {
    const device = memory();
    const tab = memory();
    markStationEntry(device, OWNER, T0);
    mountStation(device, tab, T0 + 500); // the member who pressed

    const other = pinStorageKey("usr_someone_else", "ten_oryx");
    assert.equal(judgeOpening(device, tab, other, T0 + 1_000).orphaned, true, "marker in the tab");

    const fresh = memory();
    markStationEntry(fresh, OWNER, T0);
    assert.equal(judgeOpening(fresh, memory(), other, T0 + 1_000).orphaned, true, "note on device");
  });

  it("with a record of ten misses, even when the press and a remount say otherwise", async () => {
    const device = memory();
    const tab = memory();
    const record = await savePin(device, OWNER, "2580", 2, 1_000);
    device.setItem(OWNER, JSON.stringify({ ...record, failures: MAX_FAILURES }));
    markStationEntry(device, OWNER, T0);
    assert.equal(mountStation(device, tab, T0 + 500).orphaned, true, "first mount");
    assert.equal(mountStation(device, tab, T0 + 600).orphaned, true, "remount");
  });

  it("is not made to stand by the station-open flag alone", () => {
    const device = memory();
    markStationOpen(device, OWNER);
    assert.equal(mountStation(device, memory(), T0).orphaned, true);
  });
});
