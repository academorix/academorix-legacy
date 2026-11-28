import { describe, expect, it } from "vitest";

import { timeOutlierOf, timeRatioOf } from "./checklist";
import { AUTHORITIES, NEXT, ON_SITE, failure, key, make } from "./inspection-spine-test-kit";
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

describe.each(AUTHORITIES)("how old a press made offline may be (%s)", (authorityId) => {
  it("is a day by default, and the authority's setting when it is lowered", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    expect(rules.pressWindowHours).toBe(24);
    await t.api.saveVisitRules({
      revision: rules.revision,
      pressWindowHours: 6,
      idempotencyKey: key(),
    });
    await t.official("inspector");
    const old = await failure(() =>
      t.api.pauseVisit({
        inspectionId: ON_SITE,
        reason: "other",
        at: new Date(t.clock.at - 7 * 3_600_000).toISOString(),
        idempotencyKey: key(),
      }),
    );
    expect(old.code).toBe("invalid_argument");
    const fresh = await t.api.pauseVisit({
      inspectionId: ON_SITE,
      reason: "other",
      at: new Date(t.clock.at - 5 * 3_600_000).toISOString(),
      idempotencyKey: key(),
    });
    expect(fresh.mode).toBe("paused");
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
        }),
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
      }),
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

describe.each(AUTHORITIES)(
  "a worry about a child reaches the safeguarding lead (%s)",
  (authorityId) => {
    const worries = async (t: ReturnType<typeof make>) =>
      (await t.api.listAlerts({ limit: 100 })).items.filter(
        (a) => a.signal === "safeguarding_alert",
      );

    it("raises one safeguarding alert, holding a count and nothing of the child, and only that role learns the academy", async () => {
      const t = make(authorityId);
      await t.official("safeguarding_lead");
      const before = await worries(t);
      await t.official("inspector");
      const input = {
        inspectionId: ON_SITE,
        kind: "child_safety_worry" as const,
        at: t.iso(),
        statutoryReportMade: true,
        idempotencyKey: key(),
      };
      await t.api.reportIncident(input);
      // The same press again is the same worry: no second alert.
      await t.api.reportIncident(input);

      await t.official("safeguarding_lead");
      const after = await worries(t);
      expect(after).toHaveLength(before.length + 1);
      const raised = after.find((a) => !before.some((b) => b.id === a.id))!;
      expect(raised.level).toBe("serious");
      expect(raised.params).toEqual({ count: 1 });
      expect(raised.academy).not.toBeNull();
      expect(raised.assignedTo).not.toBeNull();
      expect(JSON.stringify(raised)).not.toMatch(/statutory|worry|child_safety/i);
      // The list must render: every row's time parses (a raised alert once carried a UTC instant with the
      // authority's offset appended, which is no date at all).
      for (const row of (await t.api.listAlerts({ limit: 100 })).items)
        expect(Number.isNaN(Date.parse(row.since)), `${row.id} since ${row.since}`).toBe(false);
      expect(Date.parse(raised.since)).toBeGreaterThanOrEqual(
        Math.max(...before.map((b) => Date.parse(b.since))),
      );

      // Anyone else who sees the list is not told which academy.
      await t.official("chairman");
      const seen = (await worries(t)).filter((a) => a.id === raised.id);
      expect(seen.map((a) => a.academy)).toEqual(seen.map(() => null));
    });
  },
);

describe.each(AUTHORITIES)(
  "the duty officer is alerted by a record, never by a word (%s)",
  (authorityId) => {
    const incident = (
      kind: "immediate_danger" | "threat_to_inspector" | "injury",
      t: ReturnType<typeof make>,
    ) => ({
      inspectionId: ON_SITE,
      kind,
      actionTaken: ["activity_stopped" as const],
      involved: ["staff" as const],
      where: "pool" as const,
      at: t.iso(),
      idempotencyKey: key(),
    });
    const open = async (t: ReturnType<typeof make>) => {
      await t.official("head_of_licensing");
      return (await t.api.listVisitExceptions({ state: "open", limit: 100 })).items;
    };

    it("an immediate danger and a threat each leave an open record in the supervisors' inbox, and say so", async () => {
      const t = make(authorityId);
      const before = (await open(t)).length;
      await t.official("inspector");
      const danger = await t.api.reportIncident(incident("immediate_danger", t));
      const threat = await t.api.reportIncident(incident("threat_to_inspector", t));
      expect(danger.dutyOfficerAlerted).toBe(true);
      expect(threat.dutyOfficerAlerted).toBe(true);
      const items = await open(t);
      expect(items).toHaveLength(before + 2);
      const kinds = items.map((e) => e.kind);
      expect(kinds).toContain("incident_measure");
      expect(kinds).toContain("help_requested");
    });

    it("an injury alerts nobody: it says so and leaves no record", async () => {
      const t = make(authorityId);
      const before = (await open(t)).length;
      await t.official("inspector");
      const injury = await t.api.reportIncident(incident("injury", t));
      expect(injury.dutyOfficerAlerted).toBe(false);
      expect(await open(t)).toHaveLength(before);
    });
  },
);

describe.each(AUTHORITIES)(
  "an immediate danger is a row of the alerts domain for the duty officer (%s)",
  (authorityId) => {
    const dangers = async (t: ReturnType<typeof make>) =>
      (await t.api.listAlerts({ limit: 100 })).items.filter((a) => a.signal === "immediate_danger");
    const report = (t: ReturnType<typeof make>) => ({
      inspectionId: ON_SITE,
      kind: "immediate_danger" as const,
      actionTaken: ["activity_stopped" as const],
      involved: ["staff" as const],
      where: "pool" as const,
      at: t.iso(),
      idempotencyKey: key(),
    });

    it("raises one pinned, serious alert with the academy and a count, given to the duty officer, beside the measure", async () => {
      const t = make(authorityId);
      await t.official("head_of_licensing");
      const before = await dangers(t);
      await t.official("inspector");
      const input = report(t);
      const answer = await t.api.reportIncident(input);
      expect(answer.dutyOfficerAlerted).toBe(true);
      // The same press again is the same report: no second alert.
      await t.api.reportIncident(input);

      await t.official("head_of_licensing");
      const after = await dangers(t);
      expect(after).toHaveLength(before.length + 1);
      const raised = after.find((a) => !before.some((b) => b.id === a.id))!;
      expect(raised).toMatchObject({ level: "serious", pinned: true, restricted: false });
      expect(raised.params).toEqual({ count: 1 });
      expect(raised.academy).not.toBeNull();
      expect(raised.assignedTo).not.toBeNull();
      expect(Number.isNaN(Date.parse(raised.since))).toBe(false);
      // Never where it happened or what was done.
      expect(JSON.stringify(raised)).not.toMatch(/pool|activity_stopped/i);
      // The measure still waits in the exceptions inbox.
      const open = (await t.api.listVisitExceptions({ state: "open", limit: 100 })).items;
      expect(open.map((e) => e.kind)).toContain("incident_measure");
      // The rule counts it as the list does.
      const rule = (await t.api.getAlertRules()).rules.find(
        (r) => r.signal === "immediate_danger",
      )!;
      expect(rule).toMatchObject({ cadence: "live", levels: ["serious"] });
      expect(rule.open).toBe(after.length);
    });

    it("a threat to the inspector or an injury raises no such alert", async () => {
      const t = make(authorityId);
      await t.official("head_of_licensing");
      const before = await dangers(t);
      await t.official("inspector");
      await t.api.reportIncident({
        ...report(t),
        kind: "threat_to_inspector",
        idempotencyKey: key(),
      });
      await t.api.reportIncident({ ...report(t), kind: "injury", idempotencyKey: key() });
      await t.official("head_of_licensing");
      expect(await dangers(t)).toHaveLength(before.length);
    });
  },
);

describe.each(AUTHORITIES)(
  "urgent incidents are never lost to the visit's state (%s)",
  (authorityId) => {
    it("a worry, a danger and a threat are taken on a visit that has not started; an injury is not", async () => {
      const t = make(authorityId);
      await t.official("inspector", 1);
      const base = {
        inspectionId: NEXT,
        actionTaken: ["activity_stopped" as const],
        involved: ["staff" as const],
        where: "pool" as const,
        at: t.iso(),
      };
      const worry = await t.api.reportIncident({
        inspectionId: NEXT,
        kind: "child_safety_worry",
        at: t.iso(),
        statutoryReportMade: true,
        idempotencyKey: key(),
      });
      const danger = await t.api.reportIncident({
        ...base,
        kind: "immediate_danger",
        idempotencyKey: key(),
      });
      const threat = await t.api.reportIncident({
        ...base,
        kind: "threat_to_inspector",
        idempotencyKey: key(),
      });
      expect([worry.kind, danger.kind, threat.kind]).toEqual([
        "child_safety_worry",
        "immediate_danger",
        "threat_to_inspector",
      ]);
      expect(danger.dutyOfficerAlerted).toBe(true);
      const injury = await failure(() =>
        t.api.reportIncident({ ...base, kind: "injury", idempotencyKey: key() }),
      );
      expect(injury.reason).toBe("not_started");
    });
  },
);

describe.each(AUTHORITIES)("deciding what an inspector raised (%s)", (authorityId) => {
  it("a reviewer who is not the visit's inspector can acknowledge a help request", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "threat_to_inspector",
      actionTaken: ["activity_stopped"],
      involved: ["staff"],
      where: "pool",
      at: t.iso(),
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const open = (await t.api.listVisitExceptions({ state: "open", limit: 100 })).items;
    const help = open.find((e) => e.kind === "help_requested")!;
    expect(help.canDecide).toBe(true);
    const decided = await t.api.decideVisitException({
      exceptionId: help.id,
      decision: "acknowledge",
      idempotencyKey: key(),
    });
    expect(decided.state).toBe("decided");
  });
});
