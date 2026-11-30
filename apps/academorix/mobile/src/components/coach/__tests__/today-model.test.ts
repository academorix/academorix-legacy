import { describe, expect, it } from "vitest";

import { queryView } from "@/src/components/ui/query-view";

import { coachTodayModel, hasStarted, pickNextUp } from "../today-model";

const NOW = new Date("2026-11-17T10:00:00.000Z");

const session = (
  id: string,
  startsAt: string,
  endsAt: string,
  over: { status?: "scheduled" | "cancelled"; sportKey?: string; branchName?: string } = {},
) => ({
  event: {
    id,
    status: over.status ?? ("scheduled" as const),
    startsAt,
    endsAt,
    sportKey: over.sportKey ?? "football",
  },
  branchName: over.branchName ?? "Marina",
});

const empty = { today: [], upcoming: [], attendanceDue: [], pendingRsvps: 0 };

describe("coach Today state (QueryState → queryView)", () => {
  const base = { data: undefined, isError: false, error: null, fetchStatus: "fetching" };
  it("loads, fails, goes offline and is ready", () => {
    expect(queryView(base, true)).toBe("loading");
    expect(queryView({ ...base, isError: true, error: new Error("x") }, true)).toBe("error");
    expect(queryView(base, false)).toBe("offline");
    expect(queryView({ ...base, data: empty }, true)).toBe("data");
  });
});

describe("pickNextUp", () => {
  const over = session("over", "2026-11-17T07:00:00Z", "2026-11-17T08:00:00Z");
  const live = session("live", "2026-11-17T09:30:00Z", "2026-11-17T10:30:00Z");
  const later = session("later", "2026-11-17T16:00:00Z", "2026-11-17T17:00:00Z");
  const tomorrow = session("tomorrow", "2026-11-18T16:00:00Z", "2026-11-18T17:00:00Z");

  it("takes the first session today not yet over, one under way included", () => {
    expect(pickNextUp([over, live, later], [tomorrow], NOW)?.event.id).toBe("live");
    expect(pickNextUp([over, later], [tomorrow], NOW)?.event.id).toBe("later");
  });

  it("falls back to the next scheduled upcoming session", () => {
    const cancelled = session("c", "2026-11-18T09:00:00Z", "2026-11-18T10:00:00Z", {
      status: "cancelled",
    });
    expect(pickNextUp([over], [cancelled, tomorrow], NOW)?.event.id).toBe("tomorrow");
  });

  it("is null when nothing is left", () => {
    expect(pickNextUp([over], [], NOW)).toBeNull();
    expect(pickNextUp([], [], NOW)).toBeNull();
  });
});

describe("hasStarted", () => {
  it("is true from the start time on", () => {
    expect(hasStarted("2026-11-17T10:00:00Z", NOW)).toBe(true);
    expect(hasStarted("2026-11-17T10:00:01Z", NOW)).toBe(false);
  });
});

describe("coachTodayModel: nothing scheduled", () => {
  const m = coachTodayModel(empty, NOW, null);
  it("shows the empty state, no poster action, zero counts and no list blocks", () => {
    expect(m.next).toBeNull();
    expect(m.top).toBe("empty");
    expect(m.posterAction).toBe(false);
    expect(m.shownId).toBeNull();
    expect(m.branch).toBeNull();
    expect(m.glowProgramme).toBeUndefined();
    expect(m.stats).toEqual({ sessions: 0, replies: 0, registers: 0 });
    expect(m.showAttendanceDue).toBe(false);
    expect(m.showUpcoming).toBe(false);
    expect(m.todayEmpty).toBe("nothingScheduled");
    expect(m.todayTitle).toBe("today");
  });

  it("takes the tone pool programme from the first upcoming session", () => {
    const up = session("u", "2026-11-18T09:00:00Z", "2026-11-18T10:00:00Z", {
      status: "cancelled",
      sportKey: "padel",
    });
    expect(coachTodayModel({ ...empty, upcoming: [up] }, NOW, null).glowProgramme).toBe("padel");
  });
});

describe("coachTodayModel: ready", () => {
  const live = session("live", "2026-11-17T09:00:00Z", "2026-11-17T11:00:00Z", {
    branchName: "JBR",
  });
  const later = session("later", "2026-11-17T16:00:00Z", "2026-11-17T17:00:00Z");
  const tomorrow = session("tomorrow", "2026-11-18T16:00:00Z", "2026-11-18T17:00:00Z");
  const due = session("due", "2026-11-16T16:00:00Z", "2026-11-16T17:00:00Z");
  const d = {
    today: [live, later],
    upcoming: [later, tomorrow],
    attendanceDue: [due],
    pendingRsvps: 4,
  };

  it("shows the poster for the next session and counts the tiles", () => {
    const m = coachTodayModel(d, NOW, null);
    expect(m.top).toBe("poster");
    expect(m.next?.event.id).toBe("live");
    expect(m.branch).toBe("JBR");
    expect(m.stats).toEqual({ sessions: 2, replies: 4, registers: 1 });
    expect(m.showAttendanceDue).toBe(true);
    expect(m.showUpcoming).toBe(true);
  });

  it("leaves the next session out of the later-today and next-7-days lists", () => {
    const m = coachTodayModel(d, NOW, null);
    expect(m.restToday.map((s) => s.event.id)).toEqual(["later"]);
    expect(m.upcomingRows.map((s) => s.event.id)).toEqual(["later", "tomorrow"]);
    expect(m.todayTitle).toBe("laterToday");
    expect(m.todayEmpty).toBeNull();
  });

  it("says nothing else is on today when the next session is the only one", () => {
    const m = coachTodayModel({ ...d, today: [live] }, NOW, null);
    expect(m.todayEmpty).toBe("nothingElse");
  });

  it("titles the list Today when the next session is tomorrow's", () => {
    const over = session("over", "2026-11-17T07:00:00Z", "2026-11-17T08:00:00Z");
    const m = coachTodayModel({ ...d, today: [over], upcoming: [tomorrow] }, NOW, null);
    expect(m.next?.event.id).toBe("tomorrow");
    expect(m.todayTitle).toBe("today");
    // today's finished session still lists under "Today"; only an empty rest shows a sentence
    expect(m.restToday.map((s) => s.event.id)).toEqual(["over"]);
    expect(m.todayEmpty).toBeNull();
  });

  it("shows the picked session in the detail pane, else the next one", () => {
    expect(coachTodayModel(d, NOW, "tomorrow").shownId).toBe("tomorrow");
    expect(coachTodayModel(d, NOW, null).shownId).toBe("live");
  });
});

describe("coachTodayModel: the poster's one accent action", () => {
  const at = (startsAt: string) => session("s", startsAt, "2026-11-17T14:00:00Z");
  const model = (startsAt: string) =>
    coachTodayModel({ ...empty, today: [at(startsAt)] }, NOW, null);

  it("is not offered before the register opens (30 minutes before the start)", () => {
    expect(model("2026-11-17T10:31:00Z").posterAction).toBe(false);
  });

  it("is offered from 30 minutes before, and once the session has started", () => {
    expect(model("2026-11-17T10:30:00Z").posterAction).toBe(true);
    expect(model("2026-11-17T09:00:00Z").posterAction).toBe(true);
  });
});
