import { describe, expect, it } from "vitest";

import {
  checkInMark,
  inCheckinWindow,
  nextCredentialStatus,
  normaliseUid,
  uidHash,
} from "../credential-rules.function";

describe("credential lifecycle", () => {
  it("issued → active → lost → revoked → replaced", () => {
    expect(nextCredentialStatus("issued", "activate")).toBe("active");
    expect(nextCredentialStatus("active", "reportLost")).toBe("lost");
    expect(nextCredentialStatus("lost", "revoke")).toBe("revoked");
    expect(nextCredentialStatus("revoked", "replace")).toBe("replaced");
  });

  it("repeating a move is a no-op", () => {
    expect(nextCredentialStatus("active", "activate")).toBe("same");
    expect(nextCredentialStatus("revoked", "revoke")).toBe("same");
  });

  it("refuses moves out of order", () => {
    expect(nextCredentialStatus("lost", "activate")).toBeNull();
    expect(nextCredentialStatus("replaced", "activate")).toBeNull();
    expect(nextCredentialStatus("issued", "replace")).toBeNull();
    expect(nextCredentialStatus("replaced", "revoke")).toBeNull();
  });
});

describe("uid", () => {
  it("normalises separators and case to one key", () => {
    expect(normaliseUid("04:a2:3b:1c")).toBe("04A23B1C");
    expect(uidHash(normaliseUid("04-A2-3B-1C")!)).toBe(uidHash(normaliseUid("04a23b1c")!));
  });

  it("rejects junk", () => {
    expect(normaliseUid("ab")).toBeNull();
    expect(normaliseUid("04A2;DROP")).toBeNull();
  });
});

describe("check-in window", () => {
  const s = {
    startsAt: "2026-10-17T16:00:00Z",
    endsAt: "2026-10-17T17:00:00Z",
    status: "scheduled",
  };
  it("opens 30 minutes before the start and closes at the end", () => {
    expect(inCheckinWindow(s, Date.parse("2026-10-17T15:29:00Z"))).toBe(false);
    expect(inCheckinWindow(s, Date.parse("2026-10-17T15:30:00Z"))).toBe(true);
    expect(inCheckinWindow(s, Date.parse("2026-10-17T16:59:00Z"))).toBe(true);
    expect(inCheckinWindow(s, Date.parse("2026-10-17T17:00:00Z"))).toBe(false);
  });
  it("never for a cancelled session", () => {
    expect(inCheckinWindow({ ...s, status: "cancelled" }, Date.parse("2026-10-17T16:10:00Z"))).toBe(
      false,
    );
  });
});

describe("check-in mark", () => {
  const start = "2026-10-17T16:00:00Z";
  it("is present until lateAfterMinutes have passed, then late with the minutes", () => {
    expect(checkInMark(start, Date.parse("2026-10-17T15:45:00Z"), 10)).toEqual({
      status: "present",
    });
    expect(checkInMark(start, Date.parse("2026-10-17T16:10:00Z"), 10)).toEqual({
      status: "present",
    });
    expect(checkInMark(start, Date.parse("2026-10-17T16:11:00Z"), 10)).toEqual({
      status: "late",
      minutesLate: 11,
    });
    expect(checkInMark(start, Date.parse("2026-10-17T16:01:00Z"), 0)).toEqual({
      status: "late",
      minutesLate: 1,
    });
  });
});
