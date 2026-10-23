import { describe, it, expect } from "vitest";
import {
  canAddToRoster,
  canPromoteTrialist,
  ROLE_TRANSITIONS,
  roleLabel,
  type Team,
} from "./teams";
import { validateJerseyNumber } from "./rosters";
import {
  canUseMakeUpCredit,
  validateBookingWindow,
  DEFAULT_BOOKING_RULES,
  type MakeUpCredit,
} from "./private-sessions";
import { validateResultInput, validateLineup } from "./matches";
import {
  computeAttendanceStats,
  getAttendanceAlert,
  ATTENDANCE_THRESHOLDS,
  type AttendanceRecord,
} from "./squad-attendance";
import type { Id } from "../ids";

describe("teams", () => {
  describe("canAddToRoster", () => {
    it("allows adding when under capacity", () => {
      const team = {
        capacity: {
          maxAthletes: 20,
          maxTrialists: 3,
        },
      } as Pick<Team, "capacity">;

      const result = canAddToRoster(team, 15, 2, "member");
      expect(result).toEqual({ ok: true });
    });

    it("blocks adding when at athlete capacity", () => {
      const team = {
        capacity: {
          maxAthletes: 20,
          maxTrialists: 3,
        },
      } as Pick<Team, "capacity">;

      const result = canAddToRoster(team, 20, 2, "member");
      expect(result).toEqual({ ok: false, reason: "Team is at capacity (20 athletes)" });
    });

    it("allows trialist when under trialist limit", () => {
      const team = {
        capacity: {
          maxAthletes: 20,
          maxTrialists: 3,
        },
      } as Pick<Team, "capacity">;

      const result = canAddToRoster(team, 15, 2, "trialist");
      expect(result).toEqual({ ok: true });
    });

    it("blocks trialist when at trialist limit", () => {
      const team = {
        capacity: {
          maxAthletes: 20,
          maxTrialists: 3,
        },
      } as Pick<Team, "capacity">;

      const result = canAddToRoster(team, 15, 3, "trialist");
      expect(result).toEqual({ ok: false, reason: "Team already has 3 trialists" });
    });

    it("allows unlimited athletes when capacity is null", () => {
      const team = {
        capacity: {
          maxAthletes: null,
          maxTrialists: null,
        },
      } as Pick<Team, "capacity">;

      const result = canAddToRoster(team, 999, 0, "member");
      expect(result).toEqual({ ok: true });
    });
  });

  describe("canPromoteTrialist", () => {
    it("allows promotion when under capacity", () => {
      const team = {
        capacity: { maxAthletes: 20 },
      } as Pick<Team, "capacity">;

      const result = canPromoteTrialist(team, 19);
      expect(result).toEqual({ ok: true });
    });

    it("blocks promotion when at capacity", () => {
      const team = {
        capacity: { maxAthletes: 20 },
      } as Pick<Team, "capacity">;

      const result = canPromoteTrialist(team, 20);
      expect(result).toEqual({ ok: false, reason: "Team is at capacity (20 athletes)" });
    });
  });

  describe("ROLE_TRANSITIONS", () => {
    it("allows captain to step down to member", () => {
      expect(ROLE_TRANSITIONS.captain).toContain("member");
    });

    it("allows member to become captain", () => {
      expect(ROLE_TRANSITIONS.member).toContain("captain");
    });

    it("prevents trialist from becoming captain directly", () => {
      expect(ROLE_TRANSITIONS.trialist).not.toContain("captain");
    });
  });

  describe("roleLabel", () => {
    it("returns human-readable labels", () => {
      expect(roleLabel("captain")).toBe("Captain");
      expect(roleLabel("vice_captain")).toBe("Vice-captain");
      expect(roleLabel("trialist")).toBe("Trialist");
      expect(roleLabel("member")).toBe("Member");
    });
  });
});

describe("rosters", () => {
  describe("validateJerseyNumber", () => {
    it("accepts valid jersey numbers", () => {
      const assigned = [1, 2, 3];
      const result = validateJerseyNumber("football", 10, assigned);
      expect(result).toEqual({ ok: true });
    });

    it("rejects duplicate jersey numbers", () => {
      const assigned = [1, 2, 3];
      const result = validateJerseyNumber("football", 2, assigned);
      expect(result).toEqual({ ok: false, reason: "Jersey number 2 is already assigned" });
    });

    it("rejects numbers outside 1-99 range", () => {
      const result = validateJerseyNumber("football", 100, []);
      expect(result).toEqual({ ok: false, reason: "Jersey number must be 1–99" });
    });

    it("accepts null for sports without numbers", () => {
      const result = validateJerseyNumber("swimming", null, []);
      expect(result).toEqual({ ok: true });
    });
  });
});

describe("private-sessions", () => {
  describe("canUseMakeUpCredit", () => {
    const athleteId = "ath_123" as Id<"athlete">;
    const now = "2024-01-15T10:00:00Z";

    it("allows using valid credit", () => {
      const credit = {
        athleteId,
        usedAt: null,
        expiresAt: "2024-03-15T00:00:00Z",
      } as Pick<MakeUpCredit, "athleteId" | "usedAt" | "expiresAt">;

      const result = canUseMakeUpCredit(credit, athleteId, now);
      expect(result).toEqual({ ok: true });
    });

    it("rejects already-used credit", () => {
      const credit = {
        athleteId,
        usedAt: "2024-01-10T10:00:00Z",
        expiresAt: "2024-03-15T00:00:00Z",
      } as Pick<MakeUpCredit, "athleteId" | "usedAt" | "expiresAt">;

      const result = canUseMakeUpCredit(credit, athleteId, now);
      expect(result).toEqual({ ok: false, reason: "Credit already used" });
    });

    it("rejects expired credit", () => {
      const credit = {
        athleteId,
        usedAt: null,
        expiresAt: "2024-01-01T00:00:00Z",
      } as Pick<MakeUpCredit, "athleteId" | "usedAt" | "expiresAt">;

      const result = canUseMakeUpCredit(credit, athleteId, now);
      expect(result).toEqual({ ok: false, reason: "Credit has expired" });
    });

    it("rejects credit for different athlete", () => {
      const credit = {
        athleteId: "ath_other" as Id<"athlete">,
        usedAt: null,
        expiresAt: "2024-03-15T00:00:00Z",
      } as Pick<MakeUpCredit, "athleteId" | "usedAt" | "expiresAt">;

      const result = canUseMakeUpCredit(credit, athleteId, now);
      expect(result).toEqual({ ok: false, reason: "Credit belongs to a different athlete" });
    });
  });

  describe("validateBookingWindow", () => {
    const now = "2024-01-15T10:00:00Z";

    it("accepts booking within advance window", () => {
      const startsAt = "2024-01-15T12:00:00Z"; // 2 hours ahead
      const result = validateBookingWindow(startsAt, now, DEFAULT_BOOKING_RULES);
      expect(result).toEqual({ ok: true });
    });

    it("rejects booking too soon", () => {
      const startsAt = "2024-01-15T10:30:00Z"; // 30 minutes ahead
      const result = validateBookingWindow(startsAt, now, DEFAULT_BOOKING_RULES);
      expect(result).toEqual({ ok: false, reason: "Book at least 60 minutes ahead" });
    });

    it("rejects booking too far ahead", () => {
      const startsAt = "2024-03-01T12:00:00Z"; // 45+ days ahead
      const result = validateBookingWindow(startsAt, now, DEFAULT_BOOKING_RULES);
      expect(result).toEqual({ ok: false, reason: "Book at most 720 hours ahead" });
    });
  });
});

describe("matches", () => {
  describe("validateResultInput", () => {
    it("accepts valid score input for football", () => {
      const result = validateResultInput("football", { kind: "score", home: 2, away: 1 });
      expect(result).toEqual({ ok: true });
    });

    it("rejects sets input for football", () => {
      const result = validateResultInput("football", {
        kind: "sets",
        sets: [{ home: 6, away: 4 }],
      });
      expect(result).toEqual({ ok: false, reason: "This sport uses score scoring" });
    });

    it("accepts valid sets input for tennis", () => {
      const result = validateResultInput("tennis", {
        kind: "sets",
        sets: [
          { home: 6, away: 4 },
          { home: 7, away: 5 },
        ],
      });
      expect(result).toEqual({ ok: true });
    });

    it("rejects score input for tennis", () => {
      const result = validateResultInput("tennis", { kind: "score", home: 2, away: 1 });
      expect(result).toEqual({ ok: false, reason: "This sport uses sets scoring" });
    });

    it("rejects manual entry for swimming", () => {
      const result = validateResultInput("swimming", { kind: "score", home: 0, away: 0 });
      expect(result).toEqual({ ok: false, reason: "This sport doesn't use score-based results" });
    });
  });

  describe("validateLineup", () => {
    const athlete1 = "ath_1" as Id<"athlete">;
    const athlete2 = "ath_2" as Id<"athlete">;
    const athlete3 = "ath_3" as Id<"athlete">;
    const roster = [athlete1, athlete2, athlete3];

    it("accepts valid lineup for generic sport", () => {
      const result = validateLineup("generic", [athlete1, athlete2], [athlete3], roster);
      expect(result).toEqual({ ok: true });
    });

    it("rejects lineup with duplicate athletes", () => {
      const result = validateLineup("generic", [athlete1, athlete1], [], roster);
      expect(result).toEqual({ ok: false, reasons: ["Athletes can't appear multiple times"] });
    });

    it("rejects lineup with athletes not on roster", () => {
      const other = "ath_other" as Id<"athlete">;
      const result = validateLineup("generic", [other], [], roster);
      expect(result).toEqual({
        ok: false,
        reasons: expect.arrayContaining([`Athlete ${other} is not on the roster`]),
      });
    });

    it("validates team size for football", () => {
      const result = validateLineup("football", [athlete1, athlete2], [], roster);
      expect(result).toEqual({
        ok: false,
        reasons: expect.arrayContaining(["Expected 11 starters, got 2"]),
      });
    });
  });
});

describe("squad-attendance", () => {
  describe("computeAttendanceStats", () => {
    const athleteId = "ath_123" as Id<"athlete">;
    const teamId = "tea_456" as Id<"team">;

    it("computes attendance statistics correctly", () => {
      const records: AttendanceRecord[] = [
        {
          eventId: "evt_1",
          athleteId,
          status: "present",
          arrivedAt: null,
          markedBy: null,
          markedAt: null,
        },
        {
          eventId: "evt_2",
          athleteId,
          status: "late",
          arrivedAt: null,
          markedBy: null,
          markedAt: null,
        },
        {
          eventId: "evt_3",
          athleteId,
          status: "absent",
          arrivedAt: null,
          markedBy: null,
          markedAt: null,
        },
        {
          eventId: "evt_4",
          athleteId,
          status: "excused",
          arrivedAt: null,
          markedBy: null,
          markedAt: null,
        },
      ];

      const stats = computeAttendanceStats(athleteId, teamId, "2024-01-01", "2024-01-31", records);

      expect(stats.sessionsScheduled).toBe(4);
      expect(stats.sessionsAttended).toBe(2);
      expect(stats.sessionsLate).toBe(1);
      expect(stats.sessionsAbsent).toBe(1);
      expect(stats.sessionsExcused).toBe(1);
      expect(stats.attendanceRate).toBe(0.5);
      expect(stats.punctualityRate).toBe(0.5);
    });

    it("returns zeros for empty records", () => {
      const stats = computeAttendanceStats(athleteId, teamId, "2024-01-01", "2024-01-31", []);

      expect(stats.sessionsScheduled).toBe(0);
      expect(stats.attendanceRate).toBe(0);
      expect(stats.punctualityRate).toBe(0);
    });
  });

  describe("getAttendanceAlert", () => {
    it("returns none for good attendance", () => {
      expect(getAttendanceAlert(0.9)).toBe("none");
    });

    it("returns warning for moderate attendance", () => {
      expect(getAttendanceAlert(0.75)).toBe("warning");
    });

    it("returns critical for poor attendance", () => {
      expect(getAttendanceAlert(0.5)).toBe("critical");
    });

    it("uses thresholds correctly", () => {
      expect(getAttendanceAlert(ATTENDANCE_THRESHOLDS.warning)).toBe("none");
      expect(getAttendanceAlert(ATTENDANCE_THRESHOLDS.warning - 0.01)).toBe("warning");
      expect(getAttendanceAlert(ATTENDANCE_THRESHOLDS.critical)).toBe("warning");
      expect(getAttendanceAlert(ATTENDANCE_THRESHOLDS.critical - 0.01)).toBe("critical");
    });
  });
});
