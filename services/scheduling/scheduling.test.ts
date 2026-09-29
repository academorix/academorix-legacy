import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { at, dayFromNow, oneOff, opsWorld, weekdayOf, type OpsWorld } from "./test-world";
import { renderFeedIcs } from "./feeds";
import { idem } from "../lib/testing";

/*
 * Ported from packages/api/src/fixtures/scheduling.test.ts (+ the rsvp cases of client.test.ts):
 * the board, move / resize with the conflict engine and ratio guard, the new-session flow,
 * RSVPs, ICS feeds and free/busy — against the real service.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("sch");
});

const board = (days: number) =>
  scheduling.scheduleBoard(
    { from: at(-1, "00:00").toISOString(), to: at(days, "00:00").toISOString() },
    { authData: w.owner },
  );

describe("schedule board", () => {
  it("serves sessions, resources, teams and the season to console roles", async () => {
    const id = await oneOff(w, 3);
    const b = await board(10);
    expect(b.timeZone).toBe("Asia/Dubai");
    expect(b.sessions.map((s) => s.eventId)).toContain(id);
    expect(b.resources.map((r) => r.id)).toContain(w.resources.pitch1);
    expect(b.teams.map((t) => t.id).sort()).toEqual([w.u10.id, w.u12.id].sort());
    expect(b.season?.name).toBe("2026/27");
    expect(b.canManage).toBe(true);
    const s = b.sessions.find((x) => x.eventId === id)!;
    expect(s.rosterSize).toBe(6);
    expect(s.rsvp.pending).toBe(6);
    expect(s.canEdit).toBe(true);
  });

  it("filters by team and resource", async () => {
    const other = await oneOff(w, 4, "09:00", {
      teamId: w.u12.id,
      resourceIds: [w.resources.pitch2],
      coachStaffIds: [w.staff.u12],
    });
    const q = { from: at(-1, "00:00").toISOString(), to: at(10, "00:00").toISOString() };
    const u12 = await scheduling.scheduleBoard({ ...q, teamId: w.u12.id }, { authData: w.owner });
    expect(u12.sessions.every((s) => s.teamId === w.u12.id)).toBe(true);
    expect(u12.sessions.map((s) => s.eventId)).toContain(other);
    const p2 = await scheduling.scheduleBoard(
      { ...q, resourceId: w.resources.pitch2 },
      { authData: w.owner },
    );
    expect(p2.sessions.map((s) => s.eventId)).toEqual([other]);
    // The venue overlaps every space under it.
    const venue = await scheduling.scheduleBoard(
      { ...q, resourceId: w.resources.venue },
      { authData: w.owner },
    );
    expect(venue.sessions.length).toBeGreaterThanOrEqual(2);
  });

  it("front desk reads the board but can't manage; families have no console", async () => {
    const b = await scheduling.scheduleBoard(
      { from: at(-1, "00:00").toISOString(), to: at(10, "00:00").toISOString() },
      { authData: w.frontDesk },
    );
    expect(b.canManage).toBe(false);
    expect(b.sessions.every((s) => !s.canEdit)).toBe(true);
    expect(
      await code(
        scheduling.scheduleBoard(
          { from: at(-1, "00:00").toISOString(), to: at(10, "00:00").toISOString() },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("rejects silly ranges", async () => {
    expect(
      await code(scheduling.scheduleBoard({ from: "nope", to: "x" }, { authData: w.owner })),
    ).toBe("invalid_argument");
    expect(
      await code(
        scheduling.scheduleBoard(
          { from: at(0, "00:00").toISOString(), to: at(90, "00:00").toISOString() },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("move / resize", () => {
  it("previews a clear move and commits it idempotently", async () => {
    const id = await oneOff(w, 5, "16:00");
    const start = at(5, "18:00").toISOString();
    const end = at(5, "19:30").toISOString();
    const p = await scheduling.previewSessionMove(
      { eventId: id, start, end },
      { authData: w.owner },
    );
    expect(p.blocked).toBe(false);
    expect(p.series).toBeNull();
    const key = idem();
    const r1 = await scheduling.moveSession(
      { idempotencyKey: key, eventId: id, start, end },
      { authData: w.owner },
    );
    const r2 = await scheduling.moveSession(
      { idempotencyKey: key, eventId: id, start, end },
      { authData: w.owner },
    );
    expect(r1).toEqual({ appliedScope: "this", changed: [id], created: [], cancelled: [] });
    expect(r2).toEqual(r1);
    const e = await scheduling.event({ id }, { authData: w.owner });
    expect(e.event.startsAt).toBe(start);
    expect(e.event.endsAt).toBe(end);
    expect(e.version).toBe(2);
  });

  it("refuses a move onto a booked pitch with the reason", async () => {
    const a = await oneOff(w, 6, "17:00", { teamId: w.u12.id, coachStaffIds: [w.staff.u12] });
    const b = await oneOff(w, 6, "19:00");
    const p = await scheduling.previewSessionMove(
      { eventId: b, start: at(6, "17:30").toISOString(), end: at(6, "18:30").toISOString() },
      { authData: w.owner },
    );
    expect(p.blocked).toBe(true);
    expect(p.conflicts[0]).toMatchObject({
      kind: "venue_double_booked",
      severity: "block",
      withSlotId: a,
    });
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: b,
            start: at(6, "17:30").toISOString(),
            end: at(6, "18:30").toISOString(),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    // Onto the other pitch it is fine.
    const ok = await scheduling.previewSessionMove(
      {
        eventId: b,
        start: at(6, "17:30").toISOString(),
        end: at(6, "18:30").toISOString(),
        resourceIds: [w.resources.pitch2],
      },
      { authData: w.owner },
    );
    expect(ok.blocked).toBe(false);
  });

  it("needs acknowledgement for warnings (a coach's synced calendar says busy)", async () => {
    const id = await oneOff(w, 7, "10:00");
    await scheduling.replaceBusyBlocks(
      {
        staffId: w.staff.head,
        provider: "google",
        from: at(7, "00:00").toISOString(),
        to: at(8, "00:00").toISOString(),
        blocks: [{ start: at(7, "11:30").toISOString(), end: at(7, "12:30").toISOString() }],
      },
      { authData: w.owner },
    );
    const start = at(7, "12:00").toISOString();
    const end = at(7, "13:00").toISOString();
    const p = await scheduling.previewSessionMove(
      { eventId: id, start, end },
      { authData: w.owner },
    );
    expect(p.blocked).toBe(false);
    expect(p.needsAcknowledgement).toBe(true);
    expect(p.conflicts.map((c) => c.kind)).toContain("coach_unavailable");
    expect(
      await code(
        scheduling.moveSession(
          { idempotencyKey: idem(), eventId: id, start, end },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const r = await scheduling.moveSession(
      { idempotencyKey: idem(), eventId: id, start, end, acknowledgeWarnings: true },
      { authData: w.owner },
    );
    expect(r.changed).toEqual([id]);
    const fb = await scheduling.freeBusy(
      {
        staffId: w.staff.head,
        from: at(7, "08:00").toISOString(),
        to: at(7, "16:00").toISOString(),
      },
      { authData: w.owner },
    );
    expect(fb.busy).toHaveLength(1); // the synced block and the moved session merge
    expect(fb.free.map((x) => x.start)).toContain(at(7, "08:00").toISOString());
  });

  it("never rewrites the past, and rejects a stale version", async () => {
    const id = await oneOff(w, 8, "08:00");
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: at(-2, "08:00").toISOString(),
            end: at(-2, "09:00").toISOString(),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: at(8, "09:00").toISOString(),
            end: at(8, "10:00").toISOString(),
            expectedVersion: 99,
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("aborted");
  });

  it("front desk can't move sessions", async () => {
    const id = await oneOff(w, 9, "08:00");
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: id,
            start: at(9, "09:00").toISOString(),
            end: at(9, "10:00").toISOString(),
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("series", () => {
  const weekly = (days: number, hhmm: string, weeks = 4) =>
    scheduling.createSessions(
      {
        idempotencyKey: idem(),
        teamId: w.u12.id,
        kind: "training",
        title: "U12 weekly",
        startLocal: `${dayFromNow(days)}T${hhmm}`,
        durationMinutes: 60,
        resourceIds: [w.resources.pool],
        coachStaffIds: [w.staff.u12],
        recurrence: {
          frequency: "weekly",
          interval: 1,
          weekdays: [weekdayOf(days)],
          until: null,
          count: weeks,
        },
        skipBreaks: false,
        rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    );

  it("'all' moves every upcoming occurrence", async () => {
    const s = await weekly(11, "06:00");
    expect(s.eventIds).toHaveLength(4);
    const first = s.eventIds[0]!;
    const r = await scheduling.moveSession(
      {
        idempotencyKey: idem(),
        eventId: first,
        start: at(11, "07:00").toISOString(),
        end: at(11, "08:00").toISOString(),
        scope: "all",
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    );
    expect(r.appliedScope).toBe("all");
    expect(r.changed.sort()).toEqual([...s.eventIds].sort());
    const e = await scheduling.event({ id: s.eventIds[3]! }, { authData: w.owner });
    expect(e.event.startsAt).toBe(at(11 + 21, "07:00").toISOString());
    expect(e.recurrence?.label).toMatch(/Weekly/);
  });

  it("cancel with scope 'following' ends the series", async () => {
    const s = await weekly(12, "05:00");
    const r = await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: s.eventIds[2]!, scope: "following", reason: "Pool works" },
      { authData: w.owner },
    );
    expect(r.cancelled.sort()).toEqual(s.eventIds.slice(2).sort());
    const kept = await scheduling.event({ id: s.eventIds[1]! }, { authData: w.owner });
    expect(kept.event.status).toBe("scheduled");
    const gone = await scheduling.event({ id: s.eventIds[3]! }, { authData: w.owner });
    expect(gone.event.status).toBe("cancelled");
    expect(gone.event.cancelReason).toBe("Pool works");
  });

  it("stays at wall time across the calendar (DST-safe expansion)", async () => {
    const s = await weekly(13, "04:30", 3);
    for (const [i, id] of s.eventIds.entries()) {
      const e = await scheduling.event({ id }, { authData: w.owner });
      expect(e.event.startsAt).toBe(at(13 + 7 * i, "04:30").toISOString());
    }
  });
});

describe("new session flow", () => {
  const draft = (over: Record<string, unknown> = {}) => ({
    teamId: w.u10.id,
    kind: "training" as const,
    title: "Finishing clinic",
    startLocal: `${dayFromNow(20)}T15:00`,
    durationMinutes: 60,
    resourceIds: [w.resources.pitch2],
    coachStaffIds: [w.staff.head],
    recurrence: null,
    skipBreaks: false,
    rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
    ...over,
  });

  it("checks supervision ratios with safety's rules (a sync applies at once)", async () => {
    const before = await scheduling.previewSessionDraft(draft(), { authData: w.owner });
    expect(before.occurrences[0]!.conflicts.filter((c) => c.kind === "ratio")).toEqual([]);
    await scheduling.syncRatioRules(
      {
        rules: [
          { id: "rto_u12", label: "Under 12", underAge: 12, athletesPerStaff: 2, minStaff: 1 },
          { id: "rto_open", label: "12+", underAge: null, athletesPerStaff: 16, minStaff: 1 },
        ],
      },
      { authData: w.owner },
    );
    const after = await scheduling.previewSessionDraft(draft(), { authData: w.owner });
    const ratio = after.occurrences[0]!.conflicts.find((c) => c.kind === "ratio");
    expect(ratio?.severity).toBe("warn");
    const none = await scheduling.previewSessionDraft(draft({ coachStaffIds: [] }), {
      authData: w.owner,
    });
    expect(none.occurrences[0]!.conflicts.find((c) => c.kind === "ratio")?.severity).toBe("block");
    await scheduling.syncRatioRules(
      {
        rules: [
          { id: "rto_u12", label: "Under 12", underAge: 12, athletesPerStaff: 10, minStaff: 1 },
          { id: "rto_open", label: "12+", underAge: null, athletesPerStaff: 16, minStaff: 1 },
        ],
      },
      { authData: w.owner },
    );
  });

  it("previews every occurrence with conflicts, then creates a series", async () => {
    const d = draft({
      startLocal: `${dayFromNow(33)}T15:00`,
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [weekdayOf(33)],
        until: null,
        count: 3,
      },
    });
    const p = await scheduling.previewSessionDraft(d, { authData: w.owner });
    expect(p.invalid).toBeNull();
    expect(p.recurrenceText).toMatch(/week/i);
    // Day 40 is the closed public holiday: that occurrence blocks.
    expect(p.blocked).toBe(1);
    const skip = await scheduling.previewSessionDraft(
      { ...d, skipBreaks: true },
      { authData: w.owner },
    );
    expect(skip.skipped).toBe(1);
    expect(skip.blocked).toBe(0);
    const r = await scheduling.createSessions(
      { ...d, skipBreaks: true, idempotencyKey: idem(), acknowledgeWarnings: true },
      { authData: w.owner },
    );
    expect(r.seriesId).toMatch(/^ser_/);
    expect(r.eventIds).toHaveLength(2);
    expect(r.skipped).toBe(1);
  });

  it("validates the draft", async () => {
    expect(
      (await scheduling.previewSessionDraft(draft({ title: " " }), { authData: w.owner })).invalid,
    ).toBe("A session needs a title");
    expect(
      (
        await scheduling.previewSessionDraft(draft({ startLocal: "tomorrow" }), {
          authData: w.owner,
        })
      ).invalid,
    ).toBe("Pick a start date and time");
    expect(
      await code(
        scheduling.createSessions(
          { ...draft({ title: "" }), idempotencyKey: idem() },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses a series whose occurrences clash", async () => {
    await oneOff(w, 50, "15:00", { resourceIds: [w.resources.pitch2] });
    const d = draft({
      teamId: w.u12.id,
      coachStaffIds: [w.staff.u12],
      startLocal: `${dayFromNow(43)}T15:00`,
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [weekdayOf(43)],
        until: null,
        count: 2,
      },
    });
    expect(
      await code(
        scheduling.createSessions(
          { ...d, idempotencyKey: idem(), acknowledgeWarnings: true },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("rsvp", () => {
  it("confirms, is idempotent on replay, and enforces transitions", async () => {
    const id = await oneOff(w, 14, "17:00");
    const adam = w.u10.athletes[0]!;
    const k1 = idem();
    const first = await scheduling.respondRsvp(
      { idempotencyKey: k1, id, athleteId: adam, status: "confirmed" },
      { authData: w.guardian },
    );
    expect(first.status).toBe("confirmed");
    const replay = await scheduling.respondRsvp(
      { idempotencyKey: k1, id, athleteId: adam, status: "confirmed" },
      { authData: w.guardian },
    );
    expect(replay).toEqual(first);
    expect(
      await code(
        scheduling.respondRsvp(
          { idempotencyKey: idem(), id, athleteId: adam, status: "cancelled" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        scheduling.respondRsvp(
          {
            idempotencyKey: idem(),
            id,
            athleteId: adam,
            status: "declined",
            expectedVersion: first.version - 1,
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("aborted");
    const cancelled = await scheduling.respondRsvp(
      {
        idempotencyKey: idem(),
        id,
        athleteId: adam,
        status: "cancelled",
        note: "Sick",
        expectedVersion: first.version,
      },
      { authData: w.guardian },
    );
    expect(cancelled.status).toBe("cancelled");
    const mine = await scheduling.event({ id }, { authData: w.guardian });
    expect(mine.rsvps.map((r) => r.athleteId)).toEqual([adam]);
    expect(mine.mine[0]?.athlete.firstName).toBe("Adam");
    expect(mine.conflicts).toBeUndefined();
  });

  it("cannot answer for someone else's child", async () => {
    const id = await oneOff(w, 15, "17:00");
    expect(
      await code(
        scheduling.respondRsvp(
          { idempotencyKey: idem(), id, athleteId: w.u10.athletes[1]!, status: "confirmed" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("chasing is throttled to once per 24h and limited to the team's coaches", async () => {
    const id = await oneOff(w, 16, "17:00");
    expect(
      await code(scheduling.chaseRsvps({ idempotencyKey: idem(), id }, { authData: w.frontDesk })),
    ).toBe("permission_denied");
    const r = await scheduling.chaseRsvps({ idempotencyKey: idem(), id }, { authData: w.coach });
    expect(r.chased).toBe(6);
    expect(
      await code(scheduling.chaseRsvps({ idempotencyKey: idem(), id }, { authData: w.coach })),
    ).toBe("resource_exhausted");
  });

  it("families see their children's teams; coaches only their team", async () => {
    const u12 = await oneOff(w, 17, "07:00", {
      teamId: w.u12.id,
      resourceIds: [w.resources.pitch2],
      coachStaffIds: [w.staff.u12],
    });
    const q = { from: at(0, "00:00").toISOString(), to: at(30, "00:00").toISOString() };
    const fam = await scheduling.events(q, { authData: w.guardian });
    expect(fam.items.length).toBeGreaterThan(0);
    expect(fam.items.every((s) => s.team.id === w.u10.id)).toBe(true);
    expect(fam.items.every((s) => s.conflicts === undefined)).toBe(true);
    const coach = await scheduling.events(q, { authData: w.coach });
    expect(coach.items.map((s) => s.event.id)).not.toContain(u12);
    expect(await code(scheduling.event({ id: u12 }, { authData: w.guardian }))).toBe("not_found");
    expect(await code(scheduling.event({ id: u12 }, { authData: w.coach }))).toBe("not_found");
  });

  it("filters by kind — the console's Matches page asks for match events only", async () => {
    const friendly = await oneOff(w, 19, "18:00", { kind: "match", minutes: 90 });
    const training = await oneOff(w, 19, "08:00");
    const q = { from: at(0, "00:00").toISOString(), to: at(30, "00:00").toISOString() };
    const matches = await scheduling.events({ ...q, kind: "match" }, { authData: w.owner });
    const ids = matches.items.map((s) => s.event.id);
    expect(ids).toContain(friendly);
    expect(ids).not.toContain(training);
    expect(matches.items.every((s) => s.event.kind === "match")).toBe(true);
    const all = await scheduling.events(q, { authData: w.owner });
    expect(all.items.map((s) => s.event.id)).toContain(training);
    expect(await code(scheduling.events({ ...q, kind: "gala" }, { authData: w.owner }))).toBe(
      "invalid_argument",
    );
  });
});

describe("ICS feeds", () => {
  const tokenOf = (url: string) => url.split("/").at(-1)!.replace(".ics", "");
  it("family: subscribe, only first names, one active link per owner, revoke", async () => {
    await oneOff(w, 18, "17:00");
    const list = await scheduling.calendarFeeds({ authData: w.guardian });
    expect(list.options.map((o) => o.owner.kind).sort()).toEqual(["athlete", "family"]);
    const created = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: { kind: "family", userId: w.guardian.userID } },
      { authData: w.guardian },
    );
    expect(created.url).toMatch(
      /^https:\/\/cal\.academorix\.app\/feeds\/cal_[0-9a-z]+\/[A-Za-z0-9_-]+\.ics$/,
    );
    expect(created.webcalUrl).toMatch(/^webcal:\/\//);
    expect(created.feed.tokenHint).toBe(tokenOf(created.url).slice(-4));
    const ics = await renderFeedIcs(created.feed.id, `${tokenOf(created.url)}.ics`);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("Adam · U10 Boys");
    expect(ics).not.toContain("Haddad");
    expect(await renderFeedIcs(created.feed.id, "wrong-token.ics")).toBeNull();
    const again = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: { kind: "family", userId: w.guardian.userID } },
      { authData: w.guardian },
    );
    const after = await scheduling.calendarFeeds({ authData: w.guardian });
    expect(after.feeds.find((f) => f.id === created.feed.id)?.active).toBe(false);
    expect(after.options.find((o) => o.owner.kind === "family")?.feedId).toBe(again.feed.id);
    const revoked = await scheduling.revokeCalendarFeed(
      { id: again.feed.id },
      { authData: w.guardian },
    );
    expect(revoked.active).toBe(false);
    expect(
      (await scheduling.revokeCalendarFeed({ id: again.feed.id }, { authData: w.guardian }))
        .revokedAt,
    ).toBe(revoked.revokedAt);
    // Replaced and revoked links answer the same "not found".
    expect(await renderFeedIcs(created.feed.id, `${tokenOf(created.url)}.ics`)).toBeNull();
    expect(await renderFeedIcs(again.feed.id, `${tokenOf(again.url)}.ics`)).toBeNull();
  });

  it("nobody subscribes to another family or another team", async () => {
    expect(
      await code(
        scheduling.createCalendarFeed(
          { idempotencyKey: idem(), owner: { kind: "family", userId: w.otherGuardian.userID } },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        scheduling.createCalendarFeed(
          { idempotencyKey: idem(), owner: { kind: "team", teamId: w.u12.id } },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    const own = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: { kind: "team", teamId: w.u10.id } },
      { authData: w.coach },
    );
    expect(own.feed.label).toBeTruthy();
    expect(
      await code(scheduling.revokeCalendarFeed({ id: own.feed.id }, { authData: w.guardian })),
    ).toBe("not_found");
  });
});
