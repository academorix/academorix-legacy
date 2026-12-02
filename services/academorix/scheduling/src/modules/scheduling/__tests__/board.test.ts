import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import { authAs, grant, idem } from "#lib/testing";
import { FEED_GONE, renderFeedIcs } from "../actions/feeds.action";
import { gate } from "../functions/gate.function";
import {
  at,
  dayFromNow,
  oneOff,
  opsWorld,
  TZ,
  weekdayOf,
  type OpsWorld,
} from "../../../__tests__/test-world";
import type { SessionDraftWire } from "../functions/wire.function";

/*
 * The console schedule against the real handlers (ported from the retired fixture suite): the
 * board and its filters, busy overlay, move / resize / cancel with series scopes, the new-session
 * flow (preview, ratio rules, validation, clashes), event summaries and ICS feeds.
 */

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const x = e as { code?: string; message?: string };
    return `${x.code ?? "unknown"}: ${x.message ?? String(e)}`;
  }
};
const range = { from: at(-1, "00:00").toISOString(), to: at(45, "00:00").toISOString() };
const rsvp = { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };
const wall = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

describe("schedule board, move and cancel", () => {
  let w: OpsWorld;
  let u10Series: string[] = [];
  let u12Session = "";
  let u12Series: string[] = [];

  beforeAll(async () => {
    w = await opsWorld("board");
    const series = await scheduling.createSessions(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        kind: "training",
        title: "U10 training",
        startLocal: `${dayFromNow(2)}T17:00`,
        durationMinutes: 60,
        resourceIds: [w.resources.pitch1],
        coachStaffIds: [w.staff.head, w.staff.assistant],
        recurrence: {
          frequency: "weekly",
          interval: 1,
          weekdays: [weekdayOf(2)],
          until: null,
          count: 6,
        },
        skipBreaks: true,
        rsvp,
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    );
    u10Series = series.eventIds;
    u12Session = await oneOff(w, 3, "19:00", {
      teamId: w.u12.id,
      resourceIds: [w.resources.pitch2],
      coachStaffIds: [w.staff.u12],
    });
    u12Series = (
      await scheduling.createSessions(
        {
          idempotencyKey: idem(),
          teamId: w.u12.id,
          kind: "training",
          title: "U12 mornings",
          startLocal: `${dayFromNow(4)}T08:00`,
          durationMinutes: 60,
          resourceIds: [w.resources.pitch2],
          coachStaffIds: [w.staff.u12],
          recurrence: {
            frequency: "weekly",
            interval: 1,
            weekdays: [weekdayOf(4)],
            until: null,
            count: 5,
          },
          skipBreaks: true,
          rsvp,
          acknowledgeWarnings: true,
        },
        { authData: w.owner },
      )
    ).eventIds;
    // The head coach's synced calendar says busy over the first U10 session.
    await scheduling.replaceBusyBlocks(
      {
        staffId: w.staff.head,
        provider: "google",
        from: at(0, "00:00").toISOString(),
        to: at(60, "00:00").toISOString(),
        blocks: [{ start: at(2, "16:30").toISOString(), end: at(2, "17:30").toISOString() }],
      },
      { authData: w.owner },
    );
  });

  it("serves sessions, resources, coaches and the season calendar to console roles", async () => {
    const b = await scheduling.scheduleBoard(range, { authData: w.owner });
    expect(b.timeZone).toBe(TZ);
    expect(b.canManage).toBe(true);
    expect(b.sessions.length).toBe(u10Series.length + 1 + u12Series.length);
    expect(b.resources.map((r) => r.kind)).toEqual(
      expect.arrayContaining(["venue", "pitch", "pool"]),
    );
    expect(b.season!.breaks.map((x) => x.name)).toEqual(["Public holiday"]);
    expect(b.coaches.find((x) => x.staffId === w.staff.head)!.syncsFreeBusy).toBe(true);
    const s = b.sessions.find((x) => x.eventId === u10Series[0])!;
    expect(s.series!.label).toMatch(/^Weekly · /);
    expect(
      b.sessions.every((x) => x.resourceIds.every((r) => b.resources.some((y) => y.id === r))),
    ).toBe(true);
  });

  it("filters by team, coach and resource", async () => {
    const as = { authData: w.owner };
    const u12 = await scheduling.scheduleBoard({ ...range, teamId: w.u12.id }, as);
    expect(u12.sessions.length).toBe(1 + u12Series.length);
    expect(u12.sessions.every((s) => s.teamId === w.u12.id)).toBe(true);
    const coach = await scheduling.scheduleBoard({ ...range, coachStaffId: w.staff.u12 }, as);
    expect(coach.sessions.length).toBeGreaterThan(0);
    expect(coach.sessions.every((s) => s.coachStaffIds.includes(w.staff.u12))).toBe(true);
    const pitch2 = await scheduling.scheduleBoard({ ...range, resourceId: w.resources.pitch2 }, as);
    expect(pitch2.sessions.every((s) => s.teamId === w.u12.id)).toBe(true);
    // A venue overlaps its pitches.
    const venue = await scheduling.scheduleBoard({ ...range, resourceId: w.resources.venue }, as);
    expect(venue.sessions).toHaveLength(u10Series.length + 1 + u12Series.length);
  });

  it("includes busy blocks only when asked, never with titles; busy shows as a coach warning", async () => {
    const as = { authData: w.owner };
    expect((await scheduling.scheduleBoard(range, as)).busy).toEqual([]);
    const b = await scheduling.scheduleBoard({ ...range, includeBusy: true }, as);
    expect(b.busy).toHaveLength(1);
    expect(Object.keys(b.busy[0]!).sort()).toEqual(["end", "provider", "staffId", "start"]);
    const first = b.sessions.find((s) => s.eventId === u10Series[0])!;
    expect(first.conflicts.map((c) => c.kind)).toContain("coach_unavailable");
  });

  it("is console-only, and front desk can read but not manage", async () => {
    expect(await failure(scheduling.scheduleBoard(range, { authData: w.guardian }))).toMatch(
      /^permission_denied/,
    );
    const b = await scheduling.scheduleBoard(range, { authData: w.frontDesk });
    expect(b.canManage).toBe(false);
    expect(b.sessions.length).toBeGreaterThan(0);
    expect(b.sessions.every((s) => !s.canEdit)).toBe(true);
  });

  it("rejects silly ranges", async () => {
    const as = { authData: w.owner };
    expect(await failure(scheduling.scheduleBoard({ from: range.to, to: range.from }, as))).toMatch(
      /^invalid_argument/,
    );
    expect(
      await failure(
        scheduling.scheduleBoard({ from: range.from, to: at(90, "00:00").toISOString() }, as),
      ),
    ).toMatch(/62 days/);
  });

  it("previews a clear move and commits it idempotently (an exception in the series)", async () => {
    const as = { authData: w.owner };
    const id = u10Series[1]!;
    const s = (await scheduling.scheduleBoard(range, as)).sessions.find((x) => x.eventId === id)!;
    const start = new Date(Date.parse(s.start) - 2 * 3600e3).toISOString();
    const end = new Date(Date.parse(s.end) - 2 * 3600e3).toISOString();
    const p = await scheduling.previewSessionMove({ eventId: id, start, end }, as);
    expect(p.blocked).toBe(false);
    expect(p.series?.scopes).toEqual(expect.arrayContaining(["this", "following"]));
    const req = { idempotencyKey: idem(), eventId: id, start, end, acknowledgeWarnings: false };
    const r1 = await scheduling.moveSession(req, as);
    const r2 = await scheduling.moveSession(req, as);
    expect(r2).toEqual(r1);
    expect(r1).toMatchObject({ appliedScope: "this", changed: [id] });
    const after = (await scheduling.scheduleBoard(range, as)).sessions.find(
      (x) => x.eventId === id,
    )!;
    expect(after.start).toBe(start);
    expect(after.series!.isException).toBe(true);
  });

  it("refuses a move onto a booked pitch with the reason", async () => {
    const as = { authData: w.owner };
    const b = await scheduling.scheduleBoard(range, as);
    const target = b.sessions.find((x) => x.eventId === u10Series[2])!;
    const p = await scheduling.previewSessionMove(
      {
        eventId: u12Session,
        start: target.start,
        end: target.end,
        resourceIds: target.resourceIds,
      },
      as,
    );
    expect(p.blocked).toBe(true);
    expect(p.reason).toMatch(/is booked/);
    expect(
      await failure(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: u12Session,
            start: target.start,
            end: target.end,
            resourceIds: target.resourceIds,
            acknowledgeWarnings: true,
          },
          as,
        ),
      ),
    ).toMatch(/^failed_precondition: .*is booked/);
  });

  it("needs acknowledgement for warnings (a move into an open term break)", async () => {
    const as = { authData: w.owner };
    const cal = await scheduling.scheduleCalendar(as);
    await scheduling.setScheduleCalendar(
      {
        idempotencyKey: idem(),
        timeZone: cal.timeZone,
        season: {
          seasonId: cal.season!.seasonId,
          name: cal.season!.name,
          startsOn: cal.season!.startsOn,
          endsOn: cal.season!.endsOn,
        },
        breaks: [
          ...cal.season!.breaks,
          {
            id: "brk_midterm",
            kind: "term_break",
            name: "Mid-term break",
            startsOn: dayFromNow(26),
            endsOn: dayFromNow(27),
            closed: false,
          },
        ],
      },
      as,
    );
    const start = at(26, "12:00").toISOString();
    const end = at(26, "13:00").toISOString();
    const p = await scheduling.previewSessionMove({ eventId: u12Session, start, end }, as);
    expect(p).toMatchObject({ blocked: false, needsAcknowledgement: true });
    const move = (ack: boolean) =>
      scheduling.moveSession(
        { idempotencyKey: idem(), eventId: u12Session, start, end, acknowledgeWarnings: ack },
        as,
      );
    expect(await failure(move(false))).toMatch(/confirm to continue/);
    expect(await failure(move(true))).toBe("ok");
  });

  it("front desk can't move sessions", async () => {
    const s = (await scheduling.scheduleBoard(range, { authData: w.owner })).sessions.find(
      (x) => x.eventId === u10Series[3],
    )!;
    expect(
      await failure(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: s.eventId,
            start: s.start,
            end: s.end,
            acknowledgeWarnings: true,
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toMatch(/^permission_denied/);
  });

  it("'all' moves every upcoming occurrence to the new wall time", async () => {
    const as = { authData: w.owner };
    const s = (await scheduling.scheduleBoard(range, as)).sessions.find(
      (x) => x.eventId === u12Series[0],
    )!;
    const shift = -60 * 60e3;
    const r = await scheduling.moveSession(
      {
        idempotencyKey: idem(),
        eventId: s.eventId,
        start: new Date(Date.parse(s.start) + shift).toISOString(),
        end: new Date(Date.parse(s.end) + shift).toISOString(),
        scope: "all",
        acknowledgeWarnings: true,
      },
      as,
    );
    expect(r.changed.length + r.created.length).toBeGreaterThanOrEqual(u12Series.length);
    const after = await scheduling.scheduleBoard({ ...range, teamId: w.u12.id }, as);
    const moved = after.sessions.find((x) => x.eventId === s.eventId)!;
    expect(Date.parse(moved.start)).toBe(Date.parse(s.start) + shift);
    const times = new Set(
      after.sessions.filter((x) => x.series && x.status === "scheduled").map((x) => wall(x.start)),
    );
    expect([...times]).toEqual(["07:00"]);
  });

  it("cancel with scope 'following' ends the series; a blank reason is refused", async () => {
    const as = { authData: w.owner };
    const board = await scheduling.scheduleBoard({ ...range, teamId: w.u12.id }, as);
    const series = board.sessions
      .filter((x) => x.series && x.status === "scheduled")
      .sort((x, y) => Date.parse(x.start) - Date.parse(y.start));
    const pivot = series[2]!;
    // One earlier occurrence is already cancelled on its own; the split must not report it again.
    const single = series[0]!;
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: single.eventId, scope: "this", reason: "Rain" },
      as,
    );
    expect(
      await failure(
        scheduling.cancelSession(
          { idempotencyKey: idem(), eventId: pivot.eventId, scope: "following", reason: " " },
          as,
        ),
      ),
    ).toMatch(/^invalid_argument/);
    const r = await scheduling.cancelSession(
      {
        idempotencyKey: idem(),
        eventId: pivot.eventId,
        scope: "following",
        reason: "Pitch closed for resurfacing",
      },
      as,
    );
    expect(r.cancelled).toContain(pivot.eventId);
    expect(r.cancelled).not.toContain(single.eventId);
    const after = await scheduling.scheduleBoard({ ...range, teamId: w.u12.id }, as);
    const later = after.sessions.filter(
      (x) => x.series && Date.parse(x.start) >= Date.parse(pivot.start),
    );
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((x) => x.status === "cancelled")).toBe(true);
    const earlier = after.sessions.filter(
      (x) =>
        x.series && Date.parse(x.start) < Date.parse(pivot.start) && x.eventId !== single.eventId,
    );
    expect(earlier.every((x) => x.status === "scheduled")).toBe(true);
  });

  it("event summaries: recurrence labels for families, conflicts for staff only", async () => {
    const fam = await scheduling.events({ ...range, view: "family" }, { authData: w.guardian });
    expect(fam.items.some((e) => e.recurrence?.label.startsWith("Weekly"))).toBe(true);
    expect(fam.items.every((e) => e.conflicts === undefined)).toBe(true);
    const coach = await scheduling.events(range, { authData: w.headCoach });
    expect(coach.items.some((e) => (e.conflicts ?? []).length > 0)).toBe(true);
  });
});

describe("new session flow", () => {
  let w: OpsWorld;
  const draft = (over: Partial<SessionDraftWire> = {}): SessionDraftWire => ({
    teamId: w.u10.id,
    kind: "training",
    title: "Finishing clinic",
    startLocal: `${dayFromNow(5)}T08:00`,
    durationMinutes: 60,
    resourceIds: [w.resources.pitch2],
    coachStaffIds: [w.staff.head],
    recurrence: {
      frequency: "weekly",
      interval: 1,
      weekdays: [weekdayOf(5)],
      until: null,
      count: 4,
    },
    skipBreaks: true,
    rsvp,
    ...over,
  });

  beforeAll(async () => {
    w = await opsWorld("draft");
  });

  it("previews every occurrence with conflicts, then creates a series", async () => {
    const as = { authData: w.owner };
    const p = await scheduling.previewSessionDraft(draft(), as);
    expect(p.invalid).toBeNull();
    expect(p.recurrenceText).toMatch(/for 4 times/);
    expect(p.occurrences).toHaveLength(4);
    expect(p.blocked).toBe(0);
    const r = await scheduling.createSessions(
      { idempotencyKey: idem(), ...draft(), acknowledgeWarnings: true },
      as,
    );
    expect(r.seriesId).toBeTruthy();
    expect(r.eventIds).toHaveLength(p.scheduled);
    const b = await scheduling.scheduleBoard(range, as);
    const made = b.sessions.filter((s) => r.eventIds.includes(s.eventId));
    expect(made).toHaveLength(r.eventIds.length);
    expect(made[0]!.series!.label).toMatch(/^Weekly · /);
    expect(made[0]!.venue).toMatch(/Pitch 2/);
    expect(made[0]!.rsvp.pending).toBe(made[0]!.rosterSize);
  });

  it("validates the draft", async () => {
    const as = { authData: w.owner };
    expect((await scheduling.previewSessionDraft(draft({ title: "" }), as)).invalid).toMatch(
      /title/i,
    );
    expect(
      (
        await scheduling.previewSessionDraft(
          draft({
            recurrence: { frequency: "weekly", interval: 1, weekdays: [], until: null, count: 3 },
          }),
          as,
        )
      ).invalid,
    ).toMatch(/day/i);
  });

  it("refuses a session that clashes with a booked pitch", async () => {
    const as = { authData: w.owner };
    const d = draft({
      teamId: w.u12.id,
      coachStaffIds: [w.staff.u12],
      recurrence: null,
    });
    const p = await scheduling.previewSessionDraft(d, as);
    expect(p.blocked).toBe(1);
    expect(
      await failure(
        scheduling.createSessions({ idempotencyKey: idem(), ...d, acknowledgeWarnings: true }, as),
      ),
    ).toMatch(/can't be booked/);
  });

  it("checks supervision ratios with the academy's rules (a rules sync applies at once)", async () => {
    const as = { authData: w.owner };
    const ratioOf = async (over: Partial<SessionDraftWire> = {}) =>
      (
        await scheduling.previewSessionDraft(
          draft({ startLocal: `${dayFromNow(6)}T12:00`, recurrence: null, ...over }),
          as,
        )
      ).occurrences[0]!.conflicts.filter((x) => x.kind === "ratio");
    // Default rules: six 9-year-olds with one coach are in ratio.
    expect(await ratioOf()).toEqual([]);
    await scheduling.syncRatioRules(
      {
        rules: [
          { id: "rto_all", label: "Everyone", underAge: null, athletesPerStaff: 1, minStaff: 1 },
        ],
      },
      as,
    );
    const tight = await ratioOf();
    expect(tight).toHaveLength(1);
    expect(tight[0]).toMatchObject({ severity: "warn" });
    expect(tight[0]!.message).toMatch(/Below ratio \(Everyone, 1:1\)/);
    const none = await ratioOf({ coachStaffIds: [] });
    expect(none.some((x) => x.severity === "block")).toBe(true);
  });

  it("vetting gate (row 2.56): a guest coach without a background check can't be put on a session until safety verifies it", async () => {
    const as = { authData: w.owner };
    const guest = newPublicId("staff");
    const d = draft({
      startLocal: `${dayFromNow(7)}T06:00`,
      resourceIds: [],
      coachStaffIds: [w.staff.head, guest],
      recurrence: null,
    });
    // The team's own coaches need no new check; the guest does.
    expect(
      await failure(
        scheduling.createSessions({ idempotencyKey: idem(), ...d, acknowledgeWarnings: true }, as),
      ),
    ).toMatch(/^failed_precondition: .*background check missing/);
    const made = await scheduling.createSessions(
      { idempotencyKey: idem(), ...d, coachStaffIds: [w.staff.head], acknowledgeWarnings: true },
      as,
    );
    const eventId = made.eventIds[0]!;
    const move = {
      eventId,
      start: at(7, "06:00").toISOString(),
      end: at(7, "07:00").toISOString(),
      coachStaffIds: [w.staff.head, guest],
      acknowledgeWarnings: true,
    };
    expect(await failure(scheduling.moveSession({ idempotencyKey: idem(), ...move }, as))).toMatch(
      /^failed_precondition: .*background check missing/,
    );
    await clearStaff([guest], as);
    const moved = await scheduling.moveSession({ idempotencyKey: idem(), ...move }, as);
    expect(moved.changed).toContain(eventId);
  });
});

/** The public feed's gate: the feed's own academy answers for `schedule` (ACA-2630). */
const scheduleGate = (tenantId: string) => gate.requireModuleForAcademy("schedule", tenantId);

describe("ICS feeds", () => {
  let w: OpsWorld;
  const tokenOf = (url: string) => url.split("/").at(-1)!.replace(".ics", "");

  beforeAll(async () => {
    w = await opsWorld("feeds");
    await oneOff(w, 2, "17:00");
    await oneOff(w, 4, "17:00");
  });

  it("family: subscribe, fetch (first names only), revoke", async () => {
    const as = { authData: w.guardian };
    const list = await scheduling.calendarFeeds(as);
    const family = list.options.find((o) => o.owner.kind === "family")!;
    expect(list.options.map((o) => o.owner.kind)).toEqual(
      expect.arrayContaining(["family", "athlete"]),
    );
    const created = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: family.owner },
      as,
    );
    expect(created.webcalUrl.startsWith("webcal://")).toBe(true);
    const token = tokenOf(created.url);
    expect(created.feed.tokenHint).toBe(token.slice(-4));
    expect(JSON.stringify(await scheduling.calendarFeeds(as))).not.toContain(token);

    const ics = await renderFeedIcs(created.feed.id, `${token}.ics`, scheduleGate);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics!.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("Adam");
    expect(ics).not.toContain("Haddad");
    expect(await renderFeedIcs(created.feed.id, "wrong.ics", scheduleGate)).toBeNull();

    await scheduling.revokeCalendarFeed({ id: created.feed.id }, as);
    // The right token on a revoked link: 410, so the calendar app stops polling (ACA-3064).
    expect(await renderFeedIcs(created.feed.id, `${token}.ics`, scheduleGate)).toBe(FEED_GONE);
  });

  it("a new link for the same owner replaces the old one", async () => {
    const as = { authData: w.guardian };
    const owner = (await scheduling.calendarFeeds(as)).options[0]!.owner;
    const a = await scheduling.createCalendarFeed({ idempotencyKey: idem(), owner }, as);
    const b = await scheduling.createCalendarFeed({ idempotencyKey: idem(), owner }, as);
    const feeds = (await scheduling.calendarFeeds(as)).feeds;
    expect(feeds.find((f) => f.id === a.feed.id)!.active).toBe(false);
    expect(feeds.find((f) => f.id === b.feed.id)!.active).toBe(true);
    expect(await renderFeedIcs(a.feed.id, `${tokenOf(a.url)}.ics`, scheduleGate)).toBe(FEED_GONE);
  });

  it("a team feed needs teams.view on that team: a branch elsewhere or a coach of another team is refused (CTO 28 Nov)", async () => {
    const teamOf = async (who: ReturnType<typeof authAs>, teamId: string) =>
      (await scheduling.calendarFeeds({ authData: who })).options.find(
        (o) => o.owner.kind === "team" && o.owner.teamId === teamId,
      );
    // The root owner subscribes to U12.
    const u12 = await teamOf(w.owner, w.u12.id);
    if (!u12) throw new Error("the root owner is offered U12");
    const created = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: u12.owner },
      { authData: w.owner },
    );
    expect(created.feed.owner).toEqual(u12.owner);
    // An owner of another branch, and U10's coach who is also a guardian at the academy's root,
    // are neither offered U12 nor able to subscribe to it.
    const elsewhere = authAs({
      tenantID: w.tenantId,
      grants: [grant("owner", `${w.rootPath}.branch_two`)],
    });
    const coachGuardian = authAs({
      tenantID: w.tenantId,
      grants: [grant("coach", w.u10.path), grant("guardian", w.rootPath)],
    });
    for (const who of [elsewhere, coachGuardian]) {
      expect(await teamOf(who, w.u12.id)).toBeUndefined();
      expect(
        await failure(
          scheduling.createCalendarFeed(
            { idempotencyKey: idem(), owner: u12.owner },
            { authData: who },
          ),
        ),
      ).toMatch(/^permission_denied/);
    }
    // The coach still subscribes to their own team.
    const u10 = await teamOf(coachGuardian, w.u10.id);
    if (!u10) throw new Error("the coach is offered their own team");
    expect(
      (
        await scheduling.createCalendarFeed(
          { idempotencyKey: idem(), owner: u10.owner },
          { authData: coachGuardian },
        )
      ).feed.owner,
    ).toEqual(u10.owner);
  });

  it("a coach feed has their sessions; nobody subscribes to another family", async () => {
    const as = { authData: w.headCoach };
    const coach = (await scheduling.calendarFeeds(as)).options.find(
      (o) => o.owner.kind === "coach",
    )!;
    const f = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: coach.owner },
      as,
    );
    const ics = await renderFeedIcs(f.feed.id, `${tokenOf(f.url)}.ics`, scheduleGate);
    expect(ics!.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(
      await failure(
        scheduling.createCalendarFeed(
          { idempotencyKey: idem(), owner: { kind: "family", userId: w.guardian.userID } },
          as,
        ),
      ),
    ).toMatch(/^permission_denied/);
  });
});
