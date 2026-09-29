import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const as = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};

describe("analytics overview", () => {
  it("gives the owner every KPI with its previous period, 12 weeks and 6 months", async () => {
    const c = await as("reem@elite.academy");
    const o = await c.analyticsOverview();
    expect(o.can.finance).toBe(true);
    expect(o.kpis.activeAthletes.value).toBeGreaterThan(0);
    expect(o.kpis.activeAthletes.previous).not.toBeNull();
    expect(o.kpis.attendanceRate.value).toBeGreaterThan(0);
    expect(o.kpis.collectedThisMonth).not.toBeNull();
    expect(o.kpis.overdue).not.toBeNull();
    expect(o.attendanceWeekly).toHaveLength(12);
    expect(o.revenueMonthly).toHaveLength(6);
    expect(o.branches.length).toBe(c.world.branches.length);
  });

  it("agrees with the attendance report over the same 30 days", async () => {
    const c = await as("reem@elite.academy");
    const o = await c.analyticsOverview();
    const r = await c.attendanceAnalytics({
      period: "custom",
      from: "2026-08-25",
      to: "2026-09-23",
      groupBy: "team",
    });
    expect(o.kpis.attendanceRate.value).toBeCloseTo(r.summary.rate ?? 0, 5);
  });

  it("scopes to one branch and drops the comparison", async () => {
    const c = await as("reem@elite.academy");
    const branch = c.world.branches[0]!;
    const all = await c.analyticsOverview();
    const one = await c.analyticsOverview({ branchScopeId: branch.scopeId });
    expect(one.scopeLabel).toBe(branch.name);
    expect(one.branches).toHaveLength(0);
    expect(one.kpis.activeAthletes.value).toBe(
      all.branches.find((b) => b.branchScopeId === branch.scopeId)!.activeAthletes,
    );
  });

  it("hides money from a branch manager and refuses the desk and coaches", async () => {
    const bm = await as("yara@elite.academy");
    const o = await bm.analyticsOverview();
    expect(o.can.finance).toBe(false);
    expect(o.kpis.collectedThisMonth).toBeNull();
    expect(o.revenueMonthly).toBeNull();
    expect(o.branches.every((b) => b.collectedMinor === null)).toBe(true);
    expect(await code(bm.financeStats())).toBe("permission_denied");
    expect(await code((await as("hessa@elite.academy")).analyticsOverview())).toBe(
      "permission_denied",
    );
    expect(await code((await as("daniel@elite.academy")).analyticsOverview())).toBe(
      "permission_denied",
    );
  });

  it("answers not_found for a branch that doesn't exist", async () => {
    const c = await as("reem@elite.academy");
    expect(await code(c.analyticsOverview({ branchScopeId: "scp_nope" }))).toBe("not_found");
  });
});

describe("attendance stats", () => {
  it("keeps a coach inside their own teams", async () => {
    const c = await as("daniel@elite.academy");
    const s = await c.attendanceStats();
    const staff = c.world.staff.find((x) => x.userId === "usr_daniel")!;
    const mine = new Set(
      c.world.assignments
        .filter((a) => a.staffId === staff.id && a.endedOn === null)
        .map((a) => a.teamId as string),
    );
    expect(s.teams.length).toBeGreaterThan(0);
    expect(s.teams.every((t) => mine.has(t.teamId))).toBe(true);
    const other = c.world.teams.find((t) => !mine.has(t.id))!;
    expect(await code(c.attendanceStats({ teamId: other.id }))).toBe("not_found");
  });
});

describe("finance and enrollment stats", () => {
  it("gives finance the ageing buckets, the monthly series and on-time payment", async () => {
    const c = await as("farah@elite.academy");
    const f = await c.financeStats();
    expect(f.ageing.map((b) => b.id)).toEqual(["0_30", "31_60", "61_90", "90_plus"]);
    expect(f.monthly).toHaveLength(6);
    expect(f.overdue.value).toBe(f.ageing.reduce((a, b) => a + b.amountMinor, 0));
  });

  it("derives the funnel from the CRM", async () => {
    const c = await as("reem@elite.academy");
    const e = await c.enrollmentStats();
    expect(e.funnel.steps.length).toBeGreaterThan(1);
    expect(e.newLeads.value).not.toBeNull();
  });
});

describe("front desk today", () => {
  it("counts today's sessions and arrivals for the desk", async () => {
    const c = await as("hessa@elite.academy");
    const d = await c.frontDeskToday();
    const board = await c.receptionBoard();
    expect(d.sessions).toBe(board.sessions.length);
    expect(d.expected).toBe(board.totals.expected);
  });
});
