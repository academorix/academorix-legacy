import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { RptLeadRow, RptMarkRow, RptPersonRow, RptTeamRow } from "./entities";
import { getOrm } from "./orm";
import { onLeadChanged, onScopeChanged, onStaffChanged, onTeamChanged } from "./subscriptions";
import { applyAttendanceSubmitted } from "./internal";

describe("reports ← people.lead-changed / attendance marks", () => {
  it("keeps the funnel from lead-changed and the detailed register from attendance-submitted marks", async () => {
    const tenantId = newPublicId("tenant");
    const leadId = newPublicId("lead");
    const lead = {
      version: 1 as const,
      dedupeKey: "l1",
      tenantId,
      leadId,
      stage: "trial_booked",
      source: "website",
      sportKey: "football",
      branchScopeId: null,
      trialBooked: true,
      registered: false,
      lostReason: null,
      createdAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    };
    await onLeadChanged(lead);
    await onLeadChanged({ ...lead, dedupeKey: "l2", stage: "won", registered: true });
    const eventId = newPublicId("event");
    const [late, excused] = [newPublicId("athlete"), newPublicId("athlete")];
    const orm = await getOrm();
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      applyAttendanceSubmitted(em, {
        version: 1,
        dedupeKey: "a1",
        tenantId,
        eventId,
        teamId: newPublicId("team"),
        scopePath: "root",
        state: "confirmed",
        counts: { present: 0, late: 1, absent: 0, excused: 1 },
        absentAthleteIds: [],
        occurredAt: new Date().toISOString(),
        marks: [
          { athleteId: late, status: "late", rsvp: "confirmed", minutesLate: 5 },
          { athleteId: excused, status: "excused", rsvp: "declined", minutesLate: null },
        ],
      }),
    );
    const out = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
      lead: await em.findOne(RptLeadRow, { leadId: leadId as never }),
      marks: await em.find(RptMarkRow, { eventId: eventId as never }),
    }));
    expect(out.lead).toMatchObject({ stage: "won", registered: true, trialBooked: true });
    expect(out.marks.map((m) => [m.status, m.rsvp, m.confirmed]).sort()).toEqual([
      ["excused", "declined", true],
      ["late", "confirmed", true],
    ]);
  });
});

describe("reports ← tenancy (teams, staff, scope moves)", () => {
  const world = () => {
    const tenantId = newPublicId("tenant");
    return {
      tenantId,
      base: { version: 1 as const, tenantId, occurredAt: new Date().toISOString() },
      inTenant: async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
        withTenant(await getOrm(), { tenantID: tenantId }, fn),
    };
  };
  const snapshot = (teamId: string, over: Record<string, unknown> = {}) => ({
    teamId,
    scopeId: newPublicId("scope"),
    scopePath: "acad.north.u10",
    branch: { scopeId: newPublicId("scope"), path: "acad.north", name: "Downtown" },
    name: "U10 Boys",
    sportKey: "football",
    ageGroup: "U10",
    level: "Development",
    capacity: 20,
    status: "active",
    season: null,
    ageRule: null,
    registrationWindow: null,
    plan: null,
    coaches: [
      { staffId: "stf_1", userId: null, name: "Sam", title: "Head coach", role: "head_coach" },
    ],
    ...over,
  });
  it("team-changed upserts the team read model with its coaches; an unknown version is ignored", async () => {
    const { base, inTenant } = world();
    const teamId = newPublicId("team");
    const msg = (name: string) => ({
      ...base,
      dedupeKey: `team:${teamId}:${name}`,
      kind: "updated" as const,
      revision: 1,
      team: snapshot(teamId, { name }) as never,
    });
    await onTeamChanged(msg("U10 Boys"));
    await onTeamChanged(msg("U10 Boys")); // redelivery
    await onTeamChanged(msg("U10 Girls"));
    await onTeamChanged({ ...msg("ignored"), version: 2 as 1 });
    const rows = await inTenant((em) => em.find(RptTeamRow, {}, { filters: { scope: false } }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "U10 Girls",
      branchName: "Downtown",
      capacity: 20,
      coaches: [{ id: "stf_1", name: "Sam", title: "Head coach" }],
    });
  });

  it("staff-changed keeps name + work e-mail for schedule recipients; staff without a login or e-mail are skipped", async () => {
    const { base, inTenant } = world();
    const userId = newPublicId("user");
    const staff = (over: { userId?: string | null; email?: string | null; name?: string }) => ({
      ...base,
      dedupeKey: `staff:${over.name}`,
      kind: "saved" as const,
      revision: 1,
      staff: {
        staffId: newPublicId("staff"),
        userId: over.userId === undefined ? userId : over.userId,
        name: over.name ?? "Sam",
        title: "Coach",
        email: over.email === undefined ? "sam@example.com" : over.email,
        office: false,
        teamIds: [],
        status: "active",
      },
    });
    await onStaffChanged(staff({}));
    await onStaffChanged(staff({ name: "Samir" }));
    await onStaffChanged(staff({ userId: null }));
    await onStaffChanged(staff({ email: null, userId: newPublicId("user") }));
    expect(await inTenant((em) => em.find(RptPersonRow, {}))).toMatchObject([
      { userId, name: "Samir", email: "sam@example.com" },
    ]);
  });

  it("a moved scope rewrites the team paths under it and nothing else", async () => {
    const { base, inTenant } = world();
    const moved = newPublicId("team");
    const stays = newPublicId("team");
    for (const [id, path] of [
      [moved, "acad.north.u10"],
      [stays, "acad.south.u12"],
    ] as const)
      await onTeamChanged({
        ...base,
        dedupeKey: `team:${id}`,
        kind: "created",
        revision: 1,
        team: snapshot(id, { scopePath: path }) as never,
      });
    const scope = (over: Record<string, unknown>) => ({
      ...base,
      scopeId: newPublicId("scope"),
      kind: "moved" as const,
      type: "branch",
      path: "acad.east",
      oldPath: "acad.north",
      ...over,
    });
    const path = async (id: string) =>
      (
        await inTenant((em) =>
          em.findOneOrFail(RptTeamRow, { id: id as never }, { filters: { scope: false } }),
        )
      ).scopePath;
    await onScopeChanged(scope({ kind: "renamed" }));
    await onScopeChanged(scope({ oldPath: null }));
    expect(await path(moved)).toBe("acad.north.u10");
    await onScopeChanged(scope({}));
    expect(await path(moved)).toBe("acad.east.u10");
    expect(await path(stays)).toBe("acad.south.u12");
  });
});
