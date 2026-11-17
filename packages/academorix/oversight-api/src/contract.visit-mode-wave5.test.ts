import { describe, expect, it } from "vitest";

import { timeOutlierOf, timeRatioOf } from "./checklist";
import { AUTHORITIES, ON_SITE, failure, key, make } from "./inspection-spine-test-kit";
import { VISIT_TIME_OUTLIERS } from "./index";

/*
 * Wave 5 of the inspection spine (visit mode, time accounting, "+ Add" and incidents, web): a pause or a resume made
 * on the phone carries the device's time, the visit says where it stands and why it is paused, the supervisor's
 * timeline holds the handshake, the amendments and the incidents (a worry about a child only as a fact and a time), a
 * worry takes no detail, and the office reads the time on site against the packs. Written against `OversightApi`
 * and run for both sample authorities.
 */

describe("the time against the pack", () => {
  it("is a ratio of the usual time, an outlier only well under or well over it", () => {
    expect(timeRatioOf(0, 45)).toBeNull();
    expect(timeRatioOf(2700, 45)).toBe(1);
    expect(timeRatioOf(1350, 45)).toBe(0.5);
    expect(timeOutlierOf(null)).toBeUndefined();
    expect(timeOutlierOf(VISIT_TIME_OUTLIERS.short)).toBeUndefined();
    expect(timeOutlierOf(VISIT_TIME_OUTLIERS.short - 0.01)).toBe("short");
    expect(timeOutlierOf(VISIT_TIME_OUTLIERS.long)).toBeUndefined();
    expect(timeOutlierOf(VISIT_TIME_OUTLIERS.long + 0.01)).toBe("long");
  });
});

describe.each(AUTHORITIES)("visit mode on the phone (%s)", (authorityId) => {
  it("counts a pause from the device's own time, and says where the visit stands and why", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const before = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(before).toMatchObject({ mode: "active", paused: false });
    const tenMinutesAgo = new Date(t.clock.at - 600_000).toISOString();
    await t.api.pauseVisit({
      inspectionId: ON_SITE,
      reason: "break",
      at: tenMinutesAgo,
      idempotencyKey: key(),
    });
    const paused = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(paused).toMatchObject({ mode: "paused", paused: true, pauseReason: "break" });
    expect(paused.since).toBe(tenMinutesAgo);
    await t.api.resumeVisit({ inspectionId: ON_SITE, at: t.iso(), idempotencyKey: key() });
    const after = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(after.mode).toBe("active");
    expect(after.onSiteSeconds).toBe(before.onSiteSeconds - 600);
  });

  it("takes a press ahead of the server's clock at the moment it arrives, refuses one more than a day old, and clamps one that comes before the pause it follows", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    // A phone that runs an hour fast: not refused (a refusal would hold up the close), taken as of now.
    const future = await t.api.pauseVisit({
      inspectionId: ON_SITE,
      reason: "other",
      at: new Date(t.clock.at + 3_600_000).toISOString(),
      idempotencyKey: key(),
    });
    expect(future.mode).toBe("paused");
    expect(Date.parse(future.since!)).toBeLessThanOrEqual(t.clock.at);
    await t.api.resumeVisit({ inspectionId: ON_SITE, idempotencyKey: key() });
    const old = await failure(() =>
      t.api.pauseVisit({
        inspectionId: ON_SITE,
        reason: "other",
        at: new Date(t.clock.at - 2 * 86_400_000).toISOString(),
        idempotencyKey: key(),
      }),
    );
    expect(old.code).toBe("invalid_argument");
    await t.api.pauseVisit({
      inspectionId: ON_SITE,
      reason: "office_call",
      at: new Date(t.clock.at - 60_000).toISOString(),
      idempotencyKey: key(),
    });
    await t.api.resumeVisit({
      inspectionId: ON_SITE,
      at: new Date(t.clock.at - 600_000).toISOString(),
      idempotencyKey: key(),
    });
    const time = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(time.mode).toBe("active");
  });
});

describe.each(AUTHORITIES)("incidents and the supervisor's timeline (%s)", (authorityId) => {
  it("takes a worry about a child as a fact and a time only, and refuses any detail", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const worry = await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "child_safety_worry",
      at: t.iso(),
      statutoryReportMade: true,
      idempotencyKey: key(),
    });
    expect(worry.statutoryReport).toMatchObject({ recorded: true });
    for (const detail of [
      { involved: ["athlete"] },
      { actionTaken: ["first_aid_given"] },
      { where: "pitch" },
      { groupKey: "u10" },
    ] as const) {
      const refused = await failure(() =>
        t.api.reportIncident({
          inspectionId: ON_SITE,
          kind: "child_safety_worry",
          at: t.iso(),
          ...detail,
          idempotencyKey: key(),
        } as never),
      );
      expect(refused.reason).toBe("detail_not_accepted");
    }
    const injuryWithoutPlace = await failure(() =>
      t.api.reportIncident({
        inspectionId: ON_SITE,
        kind: "injury",
        actionTaken: ["first_aid_given"],
        involved: ["coach"],
        at: t.iso(),
        idempotencyKey: key(),
      } as never),
    );
    expect(injuryWithoutPlace.code).toBe("invalid_argument");
  });

  it("shows the supervisor the handshake, the amendments and the incidents, a worry as a fact and a time", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "immediate_danger",
      actionTaken: ["activity_stopped", "area_cleared"],
      involved: ["staff"],
      at: t.iso(),
      where: "pool",
      note: "The pool cover was off.",
      idempotencyKey: key(),
    });
    await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "child_safety_worry",
      at: t.iso(),
      statutoryReportMade: false,
      idempotencyKey: key(),
    });
    const denied = await failure(() => t.api.getVisitTimeline({ inspectionId: ON_SITE }));
    expect(denied.code).toBe("permission_denied");
    await t.official("head_of_licensing");
    const timeline = await t.api.getVisitTimeline({ inspectionId: ON_SITE });
    expect(timeline.handshake).toEqual({ start: "not_started", close: "not_started" });
    expect(timeline.amendments).toEqual([]);
    expect(timeline.incidents).toHaveLength(2);
    const danger = timeline.incidents.find((i) => i.kind === "immediate_danger")!;
    expect(danger).toMatchObject({ where: "pool", measure: { state: "waiting_duty_officer" } });
    const worry = timeline.incidents.find((i) => i.kind === "child_safety_worry")!;
    expect(worry).toMatchObject({
      statutoryReport: { recorded: false },
      actionTaken: [],
      involved: [],
    });
    expect(worry.where).toBeUndefined();
    expect(worry.note).toBeUndefined();
    // The measure is on the office's inbox, waiting for the duty officer.
    const inbox = await t.api.listVisitExceptions({ kind: "incident_measure", state: "open" });
    expect(inbox.items.length).toBeGreaterThan(0);
  });
});

describe.each(AUTHORITIES)("time accounting for the office (%s)", (authorityId) => {
  it("lists the visits against the usual time of their pack, by cursor, and counts them by inspector", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const first = await t.api.listVisitTimes({ limit: 2 });
    expect(first.items.length).toBeGreaterThan(0);
    for (const row of first.items) {
      expect(row.packMinutes).toBeGreaterThanOrEqual(15);
      expect(row.onSiteSeconds).toBeGreaterThanOrEqual(0);
      expect(row.ratio === null || row.ratio > 0).toBe(true);
      expect(row.outlier === undefined || ["short", "long"].includes(row.outlier)).toBe(true);
    }
    // Every row of every page is the whole list, and the inspectors' figures add up to it.
    const rows = [...first.items];
    let cursor = first.nextCursor;
    while (cursor) {
      const next = await t.api.listVisitTimes({ limit: 2, cursor });
      rows.push(...next.items);
      cursor = next.nextCursor;
    }
    expect(rows).toHaveLength(first.total ?? rows.length);
    const people = await t.api.getInspectorTimes();
    expect(people.visits).toBe(rows.length);
    expect(people.inspectors.reduce((n, r) => n + r.visits, 0)).toBe(rows.length);
    expect(people.outliers).toBe(rows.filter((r) => r.outlier).length);
    expect(people.retentionMonths).toBe(12);
    const outliers = await t.api.listVisitTimes({ outlier: "short" });
    expect(outliers.items.every((r) => r.outlier === "short")).toBe(true);
    const bad = await failure(() => t.api.listVisitTimes({ from: "soon" }));
    expect(bad.code).toBe("invalid_argument");
  });

  it("is the office's: an inspector is refused, and no row carries a position or a name of a child", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    expect((await failure(() => t.api.listVisitTimes())).code).toBe("permission_denied");
    expect((await failure(() => t.api.getInspectorTimes())).code).toBe("permission_denied");
    await t.official("head_of_licensing");
    const page = await t.api.listVisitTimes();
    expect(JSON.stringify(page)).not.toMatch(
      /"(place|position|lat|lng|latitude|longitude|childName)"/i,
    );
  });
});
