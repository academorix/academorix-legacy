import { NotAvailableError } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { logGate, readFailure, recordAccess, reviewShare, staleSince } from "../state-model";

const base = { data: undefined, isError: false, error: null, fetchStatus: "fetching" };

describe("readFailure", () => {
  it("is quiet while the read is loading online, and once there is data", () => {
    expect(readFailure(base, true)).toBe(false);
    expect(readFailure({ ...base, data: [], isError: true, error: new Error("x") }, true)).toBe(
      false,
    );
  });

  it("is a failure when the read failed or is paused offline", () => {
    expect(readFailure({ ...base, isError: true, error: new Error("x") }, true)).toBe(true);
    expect(readFailure({ ...base, fetchStatus: "paused" }, true)).toBe(true);
    expect(readFailure(base, false)).toBe(true);
  });

  it("is quiet for a module that is switched off", () => {
    const off = new NotAvailableError("Skills");
    expect(readFailure({ ...base, isError: true, error: off }, true)).toBe(false);
  });
});

describe("logGate", () => {
  it("is ready with the server log, gated with nothing queued, partial with taps queued", () => {
    expect(logGate(true, 0)).toBe("ready");
    expect(logGate(true, 3)).toBe("ready");
    expect(logGate(false, 0)).toBe("gate");
    expect(logGate(false, 2)).toBe("partial");
  });

  it("opens an empty pad offline with nothing queued (offline-first), still waits online", () => {
    expect(logGate(false, 0, false)).toBe("offline");
    expect(logGate(false, 0, true)).toBe("gate");
    expect(logGate(false, 2, false)).toBe("partial");
    expect(logGate(true, 0, false)).toBe("ready");
  });
});

describe("staleSince", () => {
  const ok = {
    data: { a: 1 },
    isRefetchError: false,
    fetchStatus: "idle",
    dataUpdatedAt: 1000,
    online: true,
  };

  it("is null for a fresh answer, or no answer yet", () => {
    expect(staleSince(ok)).toBeNull();
    expect(staleSince({ ...ok, data: undefined, isRefetchError: true })).toBeNull();
  });

  it("returns the time of the last answer after a failed or paused refresh", () => {
    expect(staleSince({ ...ok, isRefetchError: true })).toBe(1000);
    expect(staleSince({ ...ok, online: false })).toBe(1000);
    expect(staleSince({ ...ok, fetchStatus: "paused" })).toBe(1000);
  });
});

describe("recordAccess", () => {
  it("lets a new session be recorded at once", () => {
    expect(recordAccess({ sessionId: null, canRecord: undefined, fetching: true })).toBe("yes");
  });

  it("follows the server's flag once it is here", () => {
    expect(recordAccess({ sessionId: "s", canRecord: false, fetching: false })).toBe("no");
    expect(recordAccess({ sessionId: "s", canRecord: true, fetching: false })).toBe("yes");
  });

  it("waits while the flag is being read, and stays open offline", () => {
    expect(recordAccess({ sessionId: "s", canRecord: undefined, fetching: true })).toBe("checking");
    expect(recordAccess({ sessionId: "s", canRecord: undefined, fetching: false })).toBe("yes");
  });
});

describe("reviewShare", () => {
  it("is ready with a token", () => {
    expect(reviewShare({ token: "t", hasData: true, isError: false })).toBe("ready");
  });

  it("is checking while the review loads and failed when it did not", () => {
    expect(reviewShare({ token: null, hasData: false, isError: false })).toBe("checking");
    expect(reviewShare({ token: null, hasData: false, isError: true })).toBe("failed");
  });

  it("is none when the server answered without a token", () => {
    expect(reviewShare({ token: null, hasData: true, isError: false })).toBe("none");
  });
});
