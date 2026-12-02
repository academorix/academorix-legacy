import type { WorkforceClockEvent } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  CLOCK_FLAG_KEY,
  CLOCK_REFUSAL_KEY,
  clockPlainKey,
  clockPurpose,
  clockRefusalOf,
  clockStatusKey,
  latestOwnClockEvent,
  nextClockKind,
  ownLatestClockQuery,
  offerWithoutCheck,
  shownClockFlags,
} from "../../app-error-screen/workforce/clock-model";

const event = (over: Partial<WorkforceClockEvent> = {}): WorkforceClockEvent => ({
  id: "wce_1",
  staffId: "usr_1",
  shiftId: null,
  kind: "in",
  method: "own_phone",
  at: "2026-11-29T08:01:00.000Z",
  phoneSeenAt: null,
  recordedOffline: false,
  atVenue: null,
  distanceM: null,
  flags: [],
  reason: null,
  enteredBy: null,
  proof: null,
  createdAt: "2026-11-29T08:01:00.000Z",
  ...over,
});

describe("the next press", () => {
  it("is in with no event or after an out, out after an in", () => {
    expect(nextClockKind(null)).toBe("in");
    expect(nextClockKind(undefined)).toBe("in");
    expect(nextClockKind(event({ kind: "out" }))).toBe("in");
    expect(nextClockKind(event({ kind: "in" }))).toBe("out");
  });

  it("asks the presence proof for the matching purpose", () => {
    expect(clockPurpose("in")).toBe("clock_in");
    expect(clockPurpose("out")).toBe("clock_out");
  });

  it("names the press without the check by whether the check sits beside it", () => {
    expect(clockPlainKey("in", true)).toBe("mobile.workforce.clock.withoutCheck.in");
    expect(clockPlainKey("out", true)).toBe("mobile.workforce.clock.withoutCheck.out");
    expect(clockPlainKey("in", false)).toBe("mobile.workforce.clock.plain.in");
    expect(clockPlainKey("out", false)).toBe("mobile.workforce.clock.plain.out");
  });

  it("stops offering the press without the check once the server requires it", () => {
    expect(offerWithoutCheck(false)).toBe(true);
    expect(offerWithoutCheck(true)).toBe(false);
  });
});

describe("a manager's own clock", () => {
  // A branch manager holds workforce.view: without a staff id the newest event may be a colleague's.
  it("asks the server for the manager's own latest event only", () => {
    expect(ownLatestClockQuery("usr_manager")).toEqual({ staffId: "usr_manager", limit: 1 });
  });

  it("never takes a colleague's clock-in for the manager's", () => {
    const colleagueIn = event({ id: "wce_2", staffId: "usr_colleague", kind: "in" });
    const last = latestOwnClockEvent([colleagueIn], "usr_manager");
    expect(last).toBeNull();
    expect(nextClockKind(last)).toBe("in");
    expect(clockStatusKey(last)).toBe("mobile.workforce.clock.status.never");
  });

  it("follows the manager's own latest event", () => {
    const colleagueIn = event({ id: "wce_2", staffId: "usr_colleague", kind: "in" });
    const mineOut = event({ id: "wce_3", staffId: "usr_manager", kind: "out" });
    expect(latestOwnClockEvent([colleagueIn, mineOut], "usr_manager")?.id).toBe("wce_3");
    expect(nextClockKind(latestOwnClockEvent([colleagueIn, mineOut], "usr_manager"))).toBe("in");
  });
});

describe("refusals", () => {
  it("maps the server's codes the person can act on", () => {
    expect(clockRefusalOf("workforce_presence_proof_required")).toBe("proof_required");
    expect(clockRefusalOf("workforce_presence_proof_invalid")).toBe("proof_invalid");
    expect(clockRefusalOf("workforce_location_required")).toBe("location_required");
    expect(clockRefusalOf("workforce_not_at_venue")).toBe("not_at_venue");
    expect(clockRefusalOf("workforce_assignment_not_yours")).toBe("not_your_shift");
    expect(clockRefusalOf("workforce_shift_cancelled")).toBe("shift_cancelled");
    expect(clockRefusalOf("workforce_clock_time_invalid")).toBe("time_invalid");
    expect(clockRefusalOf("workforce_module_off")).toBe("module_off");
  });

  it("leaves every other answer to the server's own message", () => {
    expect(clockRefusalOf(undefined)).toBeNull();
    expect(clockRefusalOf(null)).toBeNull();
    expect(clockRefusalOf("aborted")).toBeNull();
    expect(clockRefusalOf("missing_permission")).toBeNull();
  });

  it("has words for every refusal and every flag", () => {
    for (const key of Object.values(CLOCK_REFUSAL_KEY))
      expect(key.startsWith("mobile.workforce.clock.refusal.")).toBe(true);
    for (const key of Object.values(CLOCK_FLAG_KEY))
      expect(key.startsWith("mobile.workforce.clock.flag.")).toBe(true);
  });
});

describe("the latest event", () => {
  it("shows the flags worth a word, in a fixed order", () => {
    expect(shownClockFlags(["weak_location", "late", "duplicate_in", "offline"])).toEqual([
      "late",
      "offline",
      "weak_location",
    ]);
    expect(shownClockFlags([])).toEqual([]);
  });

  it("says in since, out since, or never", () => {
    expect(clockStatusKey(null)).toBe("mobile.workforce.clock.status.never");
    expect(clockStatusKey(event({ kind: "in" }))).toBe("mobile.workforce.clock.status.inSince");
    expect(clockStatusKey(event({ kind: "out" }))).toBe("mobile.workforce.clock.status.outSince");
  });
});
