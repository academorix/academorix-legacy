import { describe, expect, it } from "vitest";

import {
  isSessionMinutes,
  onlySessionExpired,
  OPS_SESSIONS_FLAG,
  SESSION_LOG_HEADER,
  sessionEndsAt,
  sessionState,
  sessionsCsv,
} from "../support-sessions";

/*
 * Support sessions from Ops (ACA-2638): the lengths an operator may pick, a session never outlives
 * its grant, the table's Active / Ended / Expired, one session's own expiry, and the exported log.
 */

const now = new Date("2026-11-30T12:00:00.000Z");
const at = (min: number) => new Date(now.getTime() + min * 60_000);

describe("isSessionMinutes", () => {
  it("allows 30 minutes, 1 hour and 4 hours only", () => {
    expect([30, 60, 240].every(isSessionMinutes)).toBe(true);
    for (const n of [0, 15, 45, 120, 1440, -30, 30.5, "30", null, undefined])
      expect(isSessionMinutes(n)).toBe(false);
  });
});

describe("sessionEndsAt", () => {
  it("ends after the picked length while the grant runs longer", () => {
    expect(sessionEndsAt(now, 60, at(24 * 60)).toISOString()).toBe(at(60).toISOString());
  });
  it("never ends after the grant", () => {
    expect(sessionEndsAt(now, 240, at(42)).toISOString()).toBe(at(42).toISOString());
  });
});

describe("sessionState", () => {
  it("an open session before its end is active", () => {
    expect(sessionState({ status: "active", expiresAt: at(5), endReason: null }, now)).toBe(
      "active",
    );
  });
  it("an open session past its end reads as expired", () => {
    expect(sessionState({ status: "active", expiresAt: at(0), endReason: null }, now)).toBe(
      "expired",
    );
  });
  it("time ending a session is expired; anything else is ended", () => {
    expect(sessionState({ status: "ended", expiresAt: at(-5), endReason: "expired" }, now)).toBe(
      "expired",
    );
    for (const endReason of ["exit", "revoked", "operator_removed", null])
      expect(sessionState({ status: "ended", expiresAt: at(30), endReason }, now)).toBe("ended");
  });
});

describe("onlySessionExpired", () => {
  it("closes only this session when its own time ran out under a live grant", () => {
    expect(onlySessionExpired(at(-1), true, now)).toBe(true);
    expect(onlySessionExpired(at(0), true, now)).toBe(true);
  });
  it("leaves the grant's path to end every session when the grant itself is over", () => {
    expect(onlySessionExpired(at(-1), false, now)).toBe(false);
  });
  it("is false while the session still runs", () => {
    expect(onlySessionExpired(at(1), true, now)).toBe(false);
  });
});

describe("sessionsCsv", () => {
  it("writes the header and one CRLF line per session", () => {
    const csv = sessionsCsv([
      {
        academy: "Elite Sports Academy",
        operator: "Lina",
        member: "Khalid",
        reason: "Invoice shows the wrong branch",
        startedAt: "2026-11-30T11:18:00.000Z",
        endsAt: "2026-11-30T12:18:00.000Z",
        state: "active",
        pages: 3,
      },
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(SESSION_LOG_HEADER.join(","));
    expect(lines[1]).toBe(
      "Elite Sports Academy,Lina,Khalid,Invoice shows the wrong branch,2026-11-30T11:18:00.000Z,2026-11-30T12:18:00.000Z,active,3",
    );
    expect(lines[2]).toBe("");
  });
  it("neutralises formulas and quotes commas and quotes", () => {
    const csv = sessionsCsv([
      {
        academy: '=HYPERLINK("x")',
        operator: "+1",
        member: "Ali, Sara",
        reason: '@reason "quoted"',
        startedAt: "s",
        endsAt: "e",
        state: "ended",
        pages: 0,
      },
    ]);
    const row = csv.split("\r\n")[1];
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row).toContain("'+1");
    expect(row).toContain('"Ali, Sara"');
    expect(row).toContain(`"'@reason ""quoted"""`);
  });
  it("an empty log is the header only", () => {
    expect(sessionsCsv([])).toBe(`${SESSION_LOG_HEADER.join(",")}\r\n`);
  });
});

describe("OPS_SESSIONS_FLAG", () => {
  it("is the support.opsSessions platform flag", () => {
    expect(OPS_SESSIONS_FLAG).toBe("support.opsSessions");
  });
});
