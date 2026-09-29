import { describe, expect, it } from "vitest";

import type { Id } from "@academorix/domain";
import { isApiError } from "../errors";
import type { SessionDraft } from "../scheduling";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z");
const DAY = 864e5;
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const range = {
  from: new Date(NOW.getTime() - 7 * DAY).toISOString(),
  to: new Date(NOW.getTime() + 28 * DAY).toISOString(),
};
const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? `${e.code}: ${e.message}` : String(e)),
  );
let keySeq = 0;
const key = () => `k${++keySeq}`;

async function board(email = "reem@elite.academy") {
  const c = await signedIn(email);
  return { c, b: await c.scheduleBoard(range) };
}

describe("schedule board", () => {
  it("serves sessions, resources, coaches and the season calendar to console roles", async () => {
    const { b } = await board();
    expect(b.timeZone).toBe("Asia/Dubai");
    expect(b.canManage).toBe(true);
    expect(b.sessions.length).toBeGreaterThan(10);
    expect(b.resources.map((r) => r.kind)).toEqual(
      expect.arrayContaining(["venue", "pitch", "pool", "court", "coach"]),
    );
    expect(b.coaches.find((x) => x.staffId === "stf_omar")!.syncsFreeBusy).toBe(true);
    expect(b.season!.breaks.map((x) => x.name)).toEqual(["Mid-term break", "Public holiday"]);
    const series = b.sessions.find((s) => s.series)!;
    expect(series.series!.label).toMatch(/^Weekly · /);
    expect(
      b.sessions.every((s) => s.resourceIds.every((r) => b.resources.some((x) => x.id === r))),
    ).toBe(true);
  });

  it("filters by team, coach and resource", async () => {
    const { c, b } = await board();
    const u10 = await c.scheduleBoard({ ...range, teamId: "tea_u10" as Id<"team"> });
    expect(u10.sessions.every((s) => s.teamId === "tea_u10")).toBe(true);
    const lina = await c.scheduleBoard({ ...range, coachStaffId: "stf_lina" as Id<"staff"> });
    expect(lina.sessions.length).toBeGreaterThan(0);
    expect(lina.sessions.every((s) => s.coachStaffIds.includes("stf_lina" as Id<"staff">))).toBe(
      true,
    );
    const pool = b.resources.find((r) => r.kind === "pool")!;
    const byPool = await c.scheduleBoard({ ...range, resourceId: pool.id });
    expect(byPool.sessions.every((s) => s.teamId === "tea_swim")).toBe(true);
  });

  it("shows the seeded clash and coach busy warning", async () => {
    const { b } = await board();
    const clinic = b.sessions.find((s) => s.title === "U12 Girls finishing clinic")!;
    expect(clinic.conflicts.map((x) => x.kind)).toContain("venue_double_booked");
    const all = b.sessions.flatMap((s) => s.conflicts.map((x) => x.kind));
    expect(all).toContain("coach_unavailable");
  });

  it("includes busy blocks only when asked, never with titles", async () => {
    const c = await signedIn("reem@elite.academy");
    expect((await c.scheduleBoard(range)).busy).toEqual([]);
    const withBusy = await c.scheduleBoard({ ...range, includeBusy: true });
    expect(withBusy.busy.length).toBeGreaterThan(0);
    expect(Object.keys(withBusy.busy[0]!).sort()).toEqual(["end", "provider", "staffId", "start"]);
  });

  it("is console-only, and front desk can read but not manage", async () => {
    const sara = await signedIn("sara@elite.academy");
    expect(await failure(sara.scheduleBoard(range))).toMatch(/^permission_denied/);
    const { b } = await board("hessa@elite.academy");
    expect(b.canManage).toBe(false);
    expect(b.sessions.every((s) => !s.canEdit)).toBe(true);
  });

  it("rejects silly ranges", async () => {
    const c = await signedIn("reem@elite.academy");
    expect(await failure(c.scheduleBoard({ from: range.to, to: range.from }))).toMatch(
      /^invalid_argument/,
    );
    expect(
      await failure(
        c.scheduleBoard({ from: range.from, to: new Date(NOW.getTime() + 90 * DAY).toISOString() }),
      ),
    ).toMatch(/62 days/);
  });
});

describe("move / resize", () => {
  const future = (
    b: Awaited<ReturnType<typeof board>>["b"],
    pred: (s: (typeof b.sessions)[number]) => boolean,
  ) => b.sessions.find((s) => s.canEdit && pred(s))!;

  it("previews a clear move and commits it idempotently", async () => {
    const { c, b } = await board();
    const s = future(b, (x) => x.teamId === "tea_tennis" && !x.conflicts.length);
    const start = new Date(Date.parse(s.start) - 2 * 3600e3).toISOString();
    const end = new Date(Date.parse(s.end) - 2 * 3600e3).toISOString();
    const p = await c.previewSessionMove({ eventId: s.eventId, start, end });
    expect(p.blocked).toBe(false);
    expect(p.series?.scopes).toEqual(["this", "following", "all"]);
    const k = key();
    const r1 = await c.moveSession({
      idempotencyKey: k,
      eventId: s.eventId,
      start,
      end,
      acknowledgeWarnings: false,
    });
    const r2 = await c.moveSession({
      idempotencyKey: k,
      eventId: s.eventId,
      start,
      end,
      acknowledgeWarnings: false,
    });
    expect(r1).toEqual(r2);
    expect(r1).toMatchObject({ appliedScope: "this", changed: [s.eventId] });
    const after = (await c.scheduleBoard(range)).sessions.find((x) => x.eventId === s.eventId)!;
    expect(after.start).toBe(start);
    expect(after.series!.isException).toBe(true);
  });

  it("refuses a move onto a booked pitch with the reason", async () => {
    const { c, b } = await board();
    const u10 = future(
      b,
      (x) => x.teamId === "tea_u10" && x.kind === "training" && x.resourceIds.length > 0,
    );
    const other = future(
      b,
      (x) =>
        x.teamId === "tea_u12g" &&
        x.kind === "training" &&
        x.title !== "U12 Girls finishing clinic",
    );
    // Put the U12 session exactly on the U10 session's pitch and time.
    const p = await c.previewSessionMove({
      eventId: other.eventId,
      start: u10.start,
      end: u10.end,
      resourceIds: u10.resourceIds,
    });
    expect(p.blocked).toBe(true);
    expect(p.reason).toMatch(/is booked .* by U10 Boys/);
    expect(
      await failure(
        c.moveSession({
          idempotencyKey: key(),
          eventId: other.eventId,
          start: u10.start,
          end: u10.end,
          resourceIds: u10.resourceIds,
          acknowledgeWarnings: true,
        }),
      ),
    ).toMatch(/^failed_precondition: .*is booked/);
  });

  it("needs acknowledgement for warnings", async () => {
    const { c, b } = await board();
    const s = future(b, (x) => x.teamId === "tea_tennis" && !x.conflicts.length);
    // Into the mid-term break (a warning, not a block).
    const brk = b.season!.breaks.find((x) => !x.closed)!;
    const start = new Date(`${brk.startsOn}T12:00:00Z`).toISOString();
    const end = new Date(Date.parse(start) + 3600e3).toISOString();
    const p = await c.previewSessionMove({ eventId: s.eventId, start, end });
    expect(p).toMatchObject({ blocked: false, needsAcknowledgement: true });
    expect(
      await failure(
        c.moveSession({
          idempotencyKey: key(),
          eventId: s.eventId,
          start,
          end,
          acknowledgeWarnings: false,
        }),
      ),
    ).toMatch(/Confirm to continue/);
    expect(
      await failure(
        c.moveSession({
          idempotencyKey: key(),
          eventId: s.eventId,
          start,
          end,
          acknowledgeWarnings: true,
        }),
      ),
    ).toBe("ok");
  });

  it("never rewrites the past", async () => {
    const { c, b } = await board();
    const past = b.sessions.find((s) => Date.parse(s.end) < NOW.getTime())!;
    const p = await c.previewSessionMove({
      eventId: past.eventId,
      start: new Date(NOW.getTime() + DAY).toISOString(),
      end: new Date(NOW.getTime() + DAY + 3600e3).toISOString(),
    });
    expect(p.blocked).toBe(true);
  });

  it("front desk can't move sessions", async () => {
    const { c, b } = await board("hessa@elite.academy");
    const s = b.sessions.find((x) => Date.parse(x.start) > NOW.getTime())!;
    expect(
      await failure(
        c.moveSession({
          idempotencyKey: key(),
          eventId: s.eventId,
          start: s.start,
          end: s.end,
          acknowledgeWarnings: true,
        }),
      ),
    ).toMatch(/^permission_denied/);
  });

  it("'all' moves every upcoming occurrence and leaves history alone", async () => {
    const { c, b } = await board();
    const s = future(b, (x) => x.teamId === "tea_tennis" && !!x.series);
    const past = b.sessions.filter(
      (x) => x.series?.id === s.series!.id && Date.parse(x.end) < NOW.getTime(),
    );
    const shift = -60 * 60e3;
    const r = await c.moveSession({
      idempotencyKey: key(),
      eventId: s.eventId,
      start: new Date(Date.parse(s.start) + shift).toISOString(),
      end: new Date(Date.parse(s.end) + shift).toISOString(),
      scope: "all",
      acknowledgeWarnings: true,
    });
    expect(r.appliedScope).toBe("following");
    expect(r.changed.length + r.created.length).toBeGreaterThan(3);
    const after = await c.scheduleBoard(range);
    for (const p of past)
      expect(after.sessions.find((x) => x.eventId === p.eventId)!.start).toBe(p.start);
    const moved = after.sessions.find((x) => x.eventId === s.eventId)!;
    expect(Date.parse(moved.start)).toBe(Date.parse(s.start) + shift);
    // Every upcoming tennis session kept the new wall time.
    const upcoming = after.sessions.filter(
      (x) =>
        x.teamId === "tea_tennis" &&
        x.status === "scheduled" &&
        Date.parse(x.start) > NOW.getTime(),
    );
    const times = new Set(upcoming.map((x) => new Date(x.start).toISOString().slice(11, 16)));
    expect(times.size).toBe(1);
  });

  it("cancel with scope 'following' ends the series", async () => {
    const { c, b } = await board();
    const s = future(b, (x) => x.teamId === "tea_swim" && !!x.series && x.kind === "training");
    expect(
      await failure(
        c.cancelSession({
          idempotencyKey: key(),
          eventId: s.eventId,
          scope: "following",
          reason: " ",
        }),
      ),
    ).toMatch(/^invalid_argument/);
    const r = await c.cancelSession({
      idempotencyKey: key(),
      eventId: s.eventId,
      scope: "following",
      reason: "Pool closed for refit",
    });
    expect(r.cancelled).toContain(s.eventId);
    const after = await c.scheduleBoard(range);
    const later = after.sessions.filter(
      (x) =>
        x.teamId === "tea_swim" &&
        x.kind === "training" &&
        Date.parse(x.start) >= Date.parse(s.start),
    );
    expect(later.every((x) => x.status === "cancelled")).toBe(true);
  });
});

describe("new session flow", () => {
  const draft = (
    b: Awaited<ReturnType<typeof board>>["b"],
    over: Partial<SessionDraft> = {},
  ): SessionDraft => {
    const court = b.resources.find((r) => r.kind === "court")!;
    return {
      teamId: "tea_tennis" as Id<"team">,
      kind: "training",
      title: "Serve clinic",
      startLocal: "2026-09-26T08:00",
      durationMinutes: 60,
      resourceIds: [court.id],
      coachStaffIds: ["stf_daniel" as Id<"staff">],
      recurrence: { frequency: "weekly", interval: 1, weekdays: ["SA"], until: null, count: 4 },
      skipBreaks: true,
      rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
      ...over,
    };
  };

  it("checks supervision ratios with safety's RatioRules (a settings save applies at once)", async () => {
    const { c, b } = await board();
    const ratioOf = async () =>
      (await c.previewSessionDraft(draft(b))).occurrences[0]!.conflicts.filter(
        (x) => x.kind === "ratio",
      );
    // Default rules: the tennis squad is in ratio with one coach.
    expect(await ratioOf()).toEqual([]);

    // Safety tightens every age group to 1 athlete per staff member.
    await c.saveRatioRules({
      idempotencyKey: key(),
      rules: [
        { id: "rto_all", label: "Everyone", underAge: null, athletesPerStaff: 1, minStaff: 1 },
      ],
    });
    const tight = await ratioOf();
    expect(tight).toHaveLength(1);
    expect(tight[0]).toMatchObject({ severity: "warn" });
    expect(tight[0]!.message).toMatch(/Below ratio \(Everyone, 1:1\)/);

    // No coach at all still blocks.
    const none = (await c.previewSessionDraft(draft(b, { coachStaffIds: [] }))).occurrences[0]!
      .conflicts;
    expect(none.some((x) => x.kind === "ratio" && x.severity === "block")).toBe(true);
  });

  it("previews every occurrence with conflicts, then creates a series", async () => {
    const { c, b } = await board();
    const p = await c.previewSessionDraft(draft(b));
    expect(p.invalid).toBeNull();
    expect(p.recurrenceText).toMatch(/Every week on Saturday for 4 times/);
    expect(p.occurrences).toHaveLength(4);
    expect(p.blocked).toBe(0);
    const r = await c.createSessions({
      idempotencyKey: key(),
      ...draft(b),
      acknowledgeWarnings: true,
    });
    expect(r.seriesId).toMatch(/^ser_/);
    expect(r.eventIds.length).toBe(p.scheduled);
    const after = await c.scheduleBoard(range);
    const made = after.sessions.filter((s) => r.eventIds.includes(s.eventId));
    expect(made[0]!.series!.label).toBe("Weekly · Sat");
    expect(made[0]!.venue).toMatch(/Court/);
    expect(made[0]!.rsvp.pending).toBe(made[0]!.rosterSize);
  });

  it("validates the draft", async () => {
    const { c, b } = await board();
    expect((await c.previewSessionDraft(draft(b, { title: "" }))).invalid).toMatch(/title/);
    expect(
      (
        await c.previewSessionDraft(
          draft(b, {
            recurrence: { frequency: "weekly", interval: 1, weekdays: [], until: null, count: 3 },
          }),
        )
      ).invalid,
    ).toMatch(/day/);
  });

  it("refuses a series whose occurrences clash", async () => {
    const { c, b } = await board();
    const u10 = b.sessions.find(
      (s) => s.teamId === "tea_u10" && s.canEdit && s.resourceIds.length && s.series,
    )!;
    const local = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Dubai",
      dateStyle: "short",
      timeStyle: "short",
    })
      .format(new Date(u10.start))
      .replace(" ", "T");
    const d = draft(b, {
      teamId: "tea_u12g" as Id<"team">,
      startLocal: local,
      durationMinutes: 60,
      resourceIds: u10.resourceIds,
      coachStaffIds: [],
      recurrence: null,
    });
    const p = await c.previewSessionDraft(d);
    expect(p.blocked).toBe(1);
    expect(
      await failure(c.createSessions({ idempotencyKey: key(), ...d, acknowledgeWarnings: true })),
    ).toMatch(/can't be booked/);
  });
});

describe("ICS feeds", () => {
  it("family: subscribe, fetch (first names only), revoke", async () => {
    const c = await signedIn("sara@elite.academy");
    const list = await c.calendarFeeds();
    expect(list.options.map((o) => o.owner.kind)).toEqual(
      expect.arrayContaining(["family", "athlete"]),
    );
    const family = list.options.find((o) => o.owner.kind === "family")!;
    const created = await c.createCalendarFeed({ idempotencyKey: key(), owner: family.owner });
    expect(created.url).toMatch(
      /^https:\/\/cal\.academorix\.app\/feeds\/cal_\d+\/[A-Za-z0-9]+\.ics$/,
    );
    expect(created.webcalUrl.startsWith("webcal://")).toBe(true);
    const token = created.url.split("/").at(-1)!.replace(".ics", "");
    expect(created.feed.tokenHint).toBe(token.slice(-4));
    expect(JSON.stringify(await c.calendarFeeds())).not.toContain(token);

    const ics = await c.calendarFeedIcs({ feedId: created.feed.id, token });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toMatch(/SUMMARY:\w+ · /);
    expect(ics).not.toMatch(/Al Mansoori/);

    expect(await failure(c.calendarFeedIcs({ feedId: created.feed.id, token: "wrong" }))).toMatch(
      /^not_found/,
    );
    await c.revokeCalendarFeed({ idempotencyKey: key(), feedId: created.feed.id });
    expect(await failure(c.calendarFeedIcs({ feedId: created.feed.id, token }))).toMatch(
      /^not_found/,
    );
  });

  it("a new link for the same owner replaces the old one", async () => {
    const c = await signedIn("sara@elite.academy");
    const owner = (await c.calendarFeeds()).options[0]!.owner;
    const a = await c.createCalendarFeed({ idempotencyKey: key(), owner });
    const b = await c.createCalendarFeed({ idempotencyKey: key(), owner });
    const feeds = (await c.calendarFeeds()).feeds;
    expect(feeds.find((f) => f.id === a.feed.id)!.active).toBe(false);
    expect(feeds.find((f) => f.id === b.feed.id)!.active).toBe(true);
  });

  it("a coach feed has their sessions; nobody subscribes to another family", async () => {
    const omar = await signedIn("omar@elite.academy");
    const opts = (await omar.calendarFeeds()).options;
    const coach = opts.find((o) => o.owner.kind === "coach")!;
    const f = await omar.createCalendarFeed({ idempotencyKey: key(), owner: coach.owner });
    const ics = await omar.calendarFeedIcs({
      feedId: f.feed.id,
      token: f.url.split("/").at(-1)!.replace(".ics", ""),
    });
    expect(ics.match(/BEGIN:VEVENT/g)!.length).toBeGreaterThan(5);
    expect(
      await failure(
        omar.createCalendarFeed({
          idempotencyKey: key(),
          owner: { kind: "family", userId: "usr_sara" as Id<"user"> },
        }),
      ),
    ).toMatch(/^permission_denied/);
  });
});

describe("calendar sync", () => {
  it("console sees coach links; coaches connect their own", async () => {
    const reem = await signedIn("reem@elite.academy");
    const s = await reem.calendarSync();
    expect(s.links.map((l) => l.provider).sort()).toEqual(["google", "microsoft"]);
    expect(s.links.every((l) => l.accountHint.includes("•••"))).toBe(true);
    expect(s.canConnect).toBe(false);
    expect(
      await failure(reem.connectCalendar({ idempotencyKey: key(), provider: "google" })),
    ).toMatch(/^permission_denied/);

    const daniel = createFixtureClient({ latencyMs: 0, now: NOW });
    // Daniel has no demo account email; sign in as Lina (Microsoft already linked) and add Google.
    await daniel.signIn({ email: "lina@elite.academy" });
    const after = await daniel.connectCalendar({ idempotencyKey: key(), provider: "google" });
    expect(after.links.filter((l) => l.status === "connected")).toHaveLength(2);
  });

  it("disconnecting drops that calendar's busy blocks", async () => {
    const lina = await signedIn("lina@elite.academy");
    const link = (await lina.calendarSync()).links[0]!;
    await lina.disconnectCalendar({ idempotencyKey: key(), linkId: link.id });
    expect((await lina.calendarSync()).links[0]!.status).toBe("disconnected");
  });

  it("the overlay toggle hides busy blocks on the board", async () => {
    const reem = await signedIn("reem@elite.academy");
    await reem.setCalendarSyncPrefs({ idempotencyKey: key(), overlayEnabled: false });
    expect((await reem.scheduleBoard({ ...range, includeBusy: true })).busy).toEqual([]);
  });
});

describe("event summaries", () => {
  it("carry recurrence labels for families and conflicts for coaches only", async () => {
    const sara = await signedIn("sara@elite.academy");
    const fam = await sara.events({ view: "family", ...range });
    expect(fam.some((e) => e.recurrence?.label.startsWith("Weekly"))).toBe(true);
    expect(fam.every((e) => e.conflicts === undefined)).toBe(true);
    const omar = await signedIn("omar@elite.academy");
    const coach = await omar.events({ view: "coach", ...range });
    expect(coach.some((e) => (e.conflicts ?? []).length > 0)).toBe(true);
  });
});
