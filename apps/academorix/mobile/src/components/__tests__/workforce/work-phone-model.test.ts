import type { WorkforceDevice } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  canSetUpHere,
  canStopHere,
  formatFingerprint,
  isWorkPhoneHere,
  ownPhones,
  ownPhonesQuery,
  phoneLabelProblem,
  workPhoneState,
  workPhoneStatusKey,
  workPhoneWordKey,
} from "../../app-error-screen/workforce/work-phone-model";

const device = (over: Partial<WorkforceDevice> = {}): WorkforceDevice => ({
  id: "wdv_1",
  staffId: "usr_1",
  label: "Lina's iPhone",
  platform: "ios",
  fingerprint: "0123456789abcdef",
  status: "active",
  requestedAt: "2026-11-20T08:00:00.000Z",
  decidedBy: "usr_9",
  decidedAt: "2026-11-20T09:00:00.000Z",
  decisionNote: null,
  canDecide: false,
  canRevoke: true,
  ...over,
});

describe("workPhoneState", () => {
  it("is none with no phones", () => {
    expect(workPhoneState([], null)).toEqual({ kind: "none" });
    expect(workPhoneState([], "0123456789abcdef")).toEqual({ kind: "none" });
  });

  it("is this phone when the active phone's fingerprint matches this phone's key", () => {
    const s = workPhoneState([device()], "0123456789ABCDEF");
    expect(s).toMatchObject({ kind: "active", here: true });
    expect(isWorkPhoneHere(s)).toBe(true);
  });

  it("is another phone when this phone has no key or a different one", () => {
    expect(workPhoneState([device()], null)).toMatchObject({ kind: "active", here: false });
    const other = workPhoneState([device()], "ffffffffffffffff");
    expect(other).toMatchObject({ kind: "active", here: false });
    expect(isWorkPhoneHere(other)).toBe(false);
  });

  it("puts a waiting request first, here or elsewhere", () => {
    const list = [
      device({ id: "wdv_old", status: "active", fingerprint: "aaaaaaaaaaaaaaaa" }),
      device({
        id: "wdv_new",
        status: "requested",
        requestedAt: "2026-11-28T08:00:00.000Z",
        fingerprint: "bbbbbbbbbbbbbbbb",
      }),
    ];
    expect(workPhoneState(list, "bbbbbbbbbbbbbbbb")).toMatchObject({
      kind: "waiting",
      here: true,
      device: { id: "wdv_new" },
    });
    expect(workPhoneState(list, "aaaaaaaaaaaaaaaa")).toMatchObject({
      kind: "waiting",
      here: false,
    });
  });

  it("says rejected only when the newest phone was rejected", () => {
    const rejected = device({ status: "rejected", decisionNote: "Use your work phone" });
    expect(workPhoneState([rejected], null)).toMatchObject({ kind: "rejected" });
    const older = device({
      id: "wdv_2",
      status: "revoked",
      requestedAt: "2026-11-25T08:00:00.000Z",
    });
    expect(
      workPhoneState(
        [older, device({ status: "rejected", requestedAt: "2026-11-01T00:00:00Z" })],
        null,
      ),
    ).toEqual({ kind: "none" });
  });

  it("treats revoked and replaced phones as none", () => {
    expect(workPhoneState([device({ status: "revoked" })], null)).toEqual({ kind: "none" });
    expect(workPhoneState([device({ status: "replaced" })], null)).toEqual({ kind: "none" });
  });
});

describe("a manager's own phone", () => {
  // A branch manager holds workforce.view, so a list without a staff id carries colleagues' phones.
  const colleagueWaiting = device({
    id: "wdv_2",
    staffId: "usr_colleague",
    status: "requested",
    fingerprint: "aaaaaaaaaaaaaaaa",
    requestedAt: "2026-11-28T08:00:00.000Z",
  });
  const colleagueActive = device({
    id: "wdv_3",
    staffId: "usr_colleague",
    status: "active",
    fingerprint: "bbbbbbbbbbbbbbbb",
    requestedAt: "2026-11-27T08:00:00.000Z",
  });
  const mine = device({ id: "wdv_4", staffId: "usr_manager", fingerprint: "cccccccccccccccc" });

  it("asks the server for the manager's own phones only", () => {
    expect(ownPhonesQuery("usr_manager")).toEqual({ staffId: "usr_manager" });
  });

  it("never lets a colleague's request or phone stand for the manager's", () => {
    const list = [colleagueWaiting, colleagueActive, mine];
    const s = workPhoneState(ownPhones(list, "usr_manager"), "cccccccccccccccc");
    expect(s).toMatchObject({ kind: "active", here: true, device: { id: "wdv_4" } });
    expect(isWorkPhoneHere(s)).toBe(true);
  });

  it("offers set up to a manager with no phone of their own", () => {
    const s = workPhoneState(ownPhones([colleagueWaiting, colleagueActive], "usr_manager"), null);
    expect(s).toEqual({ kind: "none" });
    expect(canSetUpHere(s, true)).toBe(true);
  });
});

describe("what the screen offers", () => {
  it("offers set up when the phone can make the key and nothing waits", () => {
    expect(canSetUpHere({ kind: "none" }, true)).toBe(true);
    expect(canSetUpHere({ kind: "rejected", device: device({ status: "rejected" }) }, true)).toBe(
      true,
    );
    expect(canSetUpHere({ kind: "active", device: device(), here: false }, true)).toBe(true);
  });

  it("never offers set up on a phone that can't make the key, while waiting, or on this phone", () => {
    expect(canSetUpHere({ kind: "none" }, false)).toBe(false);
    expect(
      canSetUpHere({ kind: "waiting", device: device({ status: "requested" }), here: true }, true),
    ).toBe(false);
    expect(canSetUpHere({ kind: "active", device: device(), here: true }, true)).toBe(false);
  });

  it("offers stop only on this phone and only when the server says it may be ended", () => {
    expect(canStopHere({ kind: "active", device: device(), here: true })).toBe(true);
    expect(canStopHere({ kind: "active", device: device({ canRevoke: false }), here: true })).toBe(
      false,
    );
    expect(canStopHere({ kind: "active", device: device(), here: false })).toBe(false);
    expect(canStopHere({ kind: "none" })).toBe(false);
  });
});

describe("words", () => {
  it("names every state", () => {
    expect(workPhoneStatusKey({ kind: "none" })).toBe("mobile.workforce.phone.status.none");
    expect(workPhoneStatusKey({ kind: "active", device: device(), here: true })).toBe(
      "mobile.workforce.phone.status.activeHere",
    );
    expect(workPhoneStatusKey({ kind: "active", device: device(), here: false })).toBe(
      "mobile.workforce.phone.status.activeElsewhere",
    );
    expect(
      workPhoneStatusKey({ kind: "waiting", device: device({ status: "requested" }), here: false }),
    ).toBe("mobile.workforce.phone.status.waitingElsewhere");
    expect(workPhoneWordKey({ kind: "active", device: device(), here: true })).toBe(
      "mobile.workforce.phone.word.thisPhone",
    );
    expect(workPhoneWordKey({ kind: "rejected", device: device({ status: "rejected" }) })).toBe(
      "mobile.workforce.phone.word.rejected",
    );
  });

  it("groups the fingerprint in fours", () => {
    expect(formatFingerprint("0123456789ABCDEF")).toBe("0123 4567 89ab cdef");
  });

  it("checks the phone's name", () => {
    expect(phoneLabelProblem("  ")).toBe("empty");
    expect(phoneLabelProblem("x".repeat(61))).toBe("long");
    expect(phoneLabelProblem("bad\u0007name")).toBe("invalid");
    expect(phoneLabelProblem(" Lina's iPhone ")).toBeNull();
    expect(phoneLabelProblem("x".repeat(60))).toBeNull();
  });
});
