import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = () => createFixtureClient({ latencyMs: 0, now: NOW });
const as = async (email: string) => {
  const c = client();
  await c.signIn({ email });
  return c;
};

describe("attendance analytics", () => {
  it("derives the rate from confirmed registers, matching the overview's definition", async () => {
    const c = await as("reem@elite.academy");
    const a = await c.attendanceAnalytics({ period: "12w", groupBy: "team" });
    let attended = 0;
    let countable = 0;
    for (const sheet of c.world.attendance.values())
      for (const m of sheet.marks) {
        if (sheet.state !== "confirmed" || m.status === "excused") continue;
        countable++;
        if (m.status === "present" || m.status === "late") attended++;
      }
    expect(a.summary.rate).toBeCloseTo(attended / countable, 5);
    expect(a.groups.length).toBe(
      new Set(
        c.world.teams
          .filter((t) =>
            [...c.world.attendance.keys()].some(
              (id) => c.world.events.find((e) => e.id === id)?.teamId === t.id,
            ),
          )
          .map((t) => t.id),
      ).size,
    );
    expect(a.table.rows.length).toBe(a.groups.length);
    expect(a.trend.length).toBeGreaterThanOrEqual(12);
  });

  it("filters by branch and breaks down by coach", async () => {
    const c = await as("reem@elite.academy");
    const branch = c.world.teams.find((t) => t.id === "tea_swim")!.branchScopeId;
    const a = await c.attendanceAnalytics({
      period: "12w",
      groupBy: "coach",
      branchScopeId: branch,
    });
    const teams = new Set(c.world.teams.filter((t) => t.branchScopeId === branch).map((t) => t.id));
    const coaches = new Set(
      c.world.assignments
        .filter((x) => teams.has(x.teamId) && x.endedOn === null)
        .map((x) => x.staffId),
    );
    expect(new Set(a.groups.map((g) => g.key))).toEqual(coaches);
  });

  it("drills down to one athlete with streaks and sessions", async () => {
    const c = await as("reem@elite.academy");
    const d = await c.athleteAttendance("ath_adam", { period: "12w" });
    expect(d.athlete.name).toMatch(/Adam/);
    expect(d.sessions.length).toBe(d.summary.marks);
    expect(d.streaks.longest).toBeGreaterThanOrEqual(d.streaks.current);
    expect(await code(c.athleteAttendance("ath_nobody" as never, { period: "4w" }))).toBe(
      "not_found",
    );
  });

  it("explains drop-out risk for an athlete who stopped coming", async () => {
    const c = await as("reem@elite.academy");
    // Adam misses every U10 register of the last four weeks.
    for (const e of c.world.events) {
      const sheet = c.world.attendance.get(e.id);
      if (
        !sheet ||
        e.teamId !== "tea_u10" ||
        Date.parse(e.startsAt) < NOW.getTime() - 27 * 86_400_000
      )
        continue;
      c.world.attendance.set(e.id, {
        ...sheet,
        marks: sheet.marks.map((m) =>
          m.athleteId === "ath_adam" ? { ...m, status: "absent" } : m,
        ),
      });
    }
    const a = await c.attendanceAnalytics({ period: "4w", groupBy: "athlete" });
    const adam = a.risk.find((r) => r.athlete.id === "ath_adam")!;
    expect(adam.level).toBe("high");
    expect(adam.reasons.map((r) => r.text).join(" | ")).toMatch(
      /Attendance fell \d+% in 4 weeks|Missed the last \d+ sessions/,
    );
  });

  it("is for report roles only", async () => {
    expect(
      await code(
        (await as("hessa@elite.academy")).attendanceAnalytics({ period: "4w", groupBy: "team" }),
      ),
    ).toBe("permission_denied");
    expect(await code((await as("omar@elite.academy")).ownerSnapshot())).toBe("permission_denied");
  });
});

describe("reports", () => {
  it("revenue: invoiced vs collected from the ledger", async () => {
    const c = await as("reem@elite.academy");
    const r = await c.runReport({ key: "revenue", filters: { period: "6m" } });
    if (r.data.key !== "revenue") throw new Error("wrong report");
    expect(r.data.months.length).toBeGreaterThanOrEqual(6);
    expect(r.data.invoiced.amountMinor).toBeGreaterThan(0);
    expect(r.data.collected.amountMinor).toBeGreaterThan(0);
    expect(r.data.pnlHref).toBe("/finance/overview");
    expect(r.table.columns.map((x) => x.kind)).toEqual(["text", "money", "money", "percent"]);
  });

  it("arrears ageing buckets every overdue invoice", async () => {
    const c = await as("reem@elite.academy");
    const r = await c.runReport({ key: "arrears", filters: { period: "month" } });
    if (r.data.key !== "arrears") throw new Error("wrong report");
    const overdue = c.world.invoices.filter(
      (i) =>
        ["issued", "partially_paid", "overdue"].includes(i.status) &&
        i.amountDue.amountMinor > 0 &&
        i.dueOn < "2026-09-23",
    );
    expect(r.data.ageing.lines.length).toBe(overdue.length);
    expect(r.data.ageing.totalMinor).toBe(overdue.reduce((n, i) => n + i.amountDue.amountMinor, 0));
    expect(r.data.payers.reduce((n, p) => n + p.amountDue.amountMinor, 0)).toBe(
      r.data.ageing.totalMinor,
    );
  });

  it("finance reports are for owner / admin / finance; a branch manager gets the rest", async () => {
    const bm = await as("yara@elite.academy");
    expect(await code(bm.runReport({ key: "arrears", filters: { period: "month" } }))).toBe(
      "permission_denied",
    );
    expect(await code(bm.runReport({ key: "coach_utilisation", filters: { period: "4w" } }))).toBe(
      "ok",
    );
    const cat = await bm.reportCatalog();
    expect(cat.reports.find((r) => r.key === "revenue")).toMatchObject({ available: false });
    expect(cat.can).toMatchObject({ finance: false, export: true });
    const snap = await bm.ownerSnapshot();
    expect(snap.collections).toBeNull();
    expect(snap.arrears).toBeNull();
    expect(snap.attendance.rate30d).not.toBeNull();

    const fin = await as("farah@elite.academy");
    expect(await code(fin.runReport({ key: "revenue", filters: { period: "quarter" } }))).toBe(
      "ok",
    );
    expect((await fin.ownerSnapshot()).arrears).not.toBeNull();
  });

  it("coach utilisation, occupancy, retention and the funnel run over real records", async () => {
    const c = await as("reem@elite.academy");
    const coach = await c.runReport({ key: "coach_utilisation", filters: { period: "4w" } });
    if (coach.data.key !== "coach_utilisation") throw new Error("wrong report");
    expect(coach.data.rows.find((r) => r.coachId === "stf_omar")!.delivered).toBeGreaterThan(0);
    const occ = await c.runReport({ key: "venue_occupancy", filters: { period: "4w" } });
    if (occ.data.key !== "venue_occupancy") throw new Error("wrong report");
    expect(
      occ.data.rows.every((r) => r.occupancy === null || (r.occupancy > 0 && r.occupancy <= 1.5)),
    ).toBe(true);
    const ret = await c.runReport({ key: "retention", filters: { period: "6m" } });
    if (ret.data.key !== "retention") throw new Error("wrong report");
    expect(ret.data.churn.length).toBe(ret.data.months.length);
    const fun = await c.runReport({ key: "enrollment_funnel", filters: { period: "ytd" } });
    if (fun.data.key !== "enrollment_funnel") throw new Error("wrong report");
    expect(fun.data.funnel.steps[0]!.reached).toBeGreaterThanOrEqual(
      fun.data.funnel.steps[5]!.reached,
    );
  });

  it("exports CSV once per key, audited; the desk can't export", async () => {
    const c = await as("reem@elite.academy");
    const k = key();
    const a = await c.exportReport({
      idempotencyKey: k,
      key: "attendance",
      filters: { period: "4w" },
      groupBy: "branch",
    });
    const b = await c.exportReport({
      idempotencyKey: k,
      key: "attendance",
      filters: { period: "4w" },
      groupBy: "branch",
    });
    expect(a).toEqual(b);
    expect(a.filename).toMatch(/^attendance-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(a.csv.split("\r\n")[0]).toBe(
      "Branch,Sessions,Attendance (%),Late,Absent,Excused,No-shows,RSVP kept (%),Walk-ins",
    );
    const log = await c.auditLog({ action: "report.exported" } as never);
    expect(JSON.stringify(log)).toContain("report.exported");
  });
});

describe("saved + scheduled reports", () => {
  it("saves a report and schedules it to people who can open it", async () => {
    const c = await as("reem@elite.academy");
    const s = await c.saveReport({
      idempotencyKey: key(),
      name: "Swim squad",
      key: "attendance",
      filters: { period: "4w" },
      groupBy: "athlete",
      shared: false,
    });
    expect((await c.savedReports()).some((x) => x.id === s.id && x.mine)).toBe(true);
    const sched = await c.saveReportSchedule({
      idempotencyKey: key(),
      savedReportId: s.id,
      cadence: "weekly",
      weekday: 0,
      dayOfMonth: 1,
      hour: 7,
      recipientUserIds: ["usr_reem", "usr_yara"],
      attachCsv: false,
      active: true,
    });
    expect(sched.summary).toBe("Every Sunday at 07:00");
    expect(sched.nextRunAt).not.toBeNull();
    const digest = await c.previewReportDigest({
      scheduleId: sched.id,
      recipientUserId: "usr_yara",
    });
    expect(digest.delivery).toBe("waiting_on_provider");
    expect(digest.preview.rows.length).toBeLessThanOrEqual(5);
    expect(digest.reportUrl).toContain("/reports/attendance");
  });

  it("refuses recipients who can't open the report", async () => {
    const c = await as("reem@elite.academy");
    const input = {
      savedReportId: "srp_arrears" as const,
      cadence: "monthly" as const,
      weekday: 1,
      dayOfMonth: 1,
      hour: 8,
      attachCsv: false,
      active: true,
    };
    expect(
      await code(
        c.saveReportSchedule({ ...input, idempotencyKey: key(), recipientUserIds: ["usr_yara"] }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.saveReportSchedule({ ...input, idempotencyKey: key(), recipientUserIds: ["usr_farah"] }),
      ),
    ).toBe("ok");
  });

  it("hides finance saved reports from a branch manager; only the owner removes one", async () => {
    const bm = await as("yara@elite.academy");
    const list = await bm.savedReports();
    expect(list.some((x) => x.key === "arrears")).toBe(false);
    expect(
      await code(bm.removeSavedReport({ idempotencyKey: key(), id: "srp_weekly_attendance" })),
    ).toBe("permission_denied");
  });
});
