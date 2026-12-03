import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { idem } from "#lib/testing";
import { runExportJob } from "../../../../platform/files/src/__tests__/export-testing";
import { code, reportsWorld, type ReportsWorld } from "./test-world";

/*
 * Ported from the retired fixture adapter's reports tests: the catalog and its permissions,
 * attendance analytics (rates, risk, breakdowns), finance-restricted reports, CSV export,
 * saved reports, schedules (recipient checks) and the digest cron — over read models fed by
 * the owners' event payloads.
 */

let w: ReportsWorld;
beforeAll(async () => {
  w = await reportsWorld("rptt");
});

const f4w = { period: "12w" };

describe("catalog + permissions", () => {
  it("finance reports are locked for a branch manager; families and coaches can't open reports", async () => {
    const c = await reports.reportCatalog({ authData: w.branchManager });
    expect(c.reports.find((r) => r.key === "revenue")).toMatchObject({ available: false });
    expect(c.can.finance).toBe(false);
    // a branch manager's options are their branch's teams only
    expect(c.options.teams.map((t) => t.id).sort()).toEqual([w.u10.id, w.u12.id].sort());
    const owner = await reports.reportCatalog({ authData: w.owner });
    expect(owner.options.teams).toHaveLength(3);
    expect(owner.currency).toBe("AED");
    expect(await code(reports.reportCatalog({ authData: w.guardian }))).toBe("permission_denied");
    expect(await code(reports.reportCatalog({ authData: w.coach }))).toBe("permission_denied");
    expect(
      await code(
        reports.runReport({ key: "revenue", filters: f4w }, { authData: w.branchManager }),
      ),
    ).toBe("permission_denied");
  });
});

describe("attendance analytics", () => {
  it("rates, breakdown, trend and explainable risk", async () => {
    const a = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "team" },
      { authData: w.owner },
    );
    expect(a.summary.sessions).toBe(24);
    expect(a.summary.rate).not.toBeNull();
    expect(a.groups).toHaveLength(3);
    // lowest rate first: U10 has the drop-out
    expect(a.groups[0]!.label).toBe("U10 Boys");
    expect(a.risk.map((r) => r.athlete.id)).toContain(w.u10.athletes[0]);
    expect(a.risk[0]!.reasons.length).toBeGreaterThan(0);
    expect(a.summary.noShows).toBeGreaterThan(0);
    expect(a.table.columns[0]!.label).toBe("Team");
    expect(
      await code(
        reports.attendanceAnalytics({ period: "12w", groupBy: "planet" }, { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
  });

  it("a branch manager's figures cover their branch only", async () => {
    const a = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "branch" },
      { authData: w.branchManager },
    );
    expect(a.groups.map((g) => g.label)).toEqual(["Downtown"]);
    expect(
      await code(
        reports.attendanceAnalytics(
          { period: "12w", groupBy: "team", teamId: w.marina.id },
          { authData: w.branchManager },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("one athlete's attendance: streaks, sessions, risk", async () => {
    const x = await reports.athleteAttendance(
      { athleteId: w.u10.athletes[0]!, period: "12w" },
      { authData: w.owner },
    );
    expect(x.streaks.missedInARow).toBe(4);
    expect(x.sessions).toHaveLength(8);
    expect(x.risk).not.toBeNull();
    expect(
      await code(
        reports.athleteAttendance(
          { athleteId: w.marina.athletes[0]!, period: "12w" },
          { authData: w.branchManager },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("the other reports", () => {
  it("revenue: invoiced vs collected, from the invoice events", async () => {
    const r = await reports.runReport(
      { key: "revenue", filters: { period: "month" } },
      { authData: w.finance },
    );
    expect(r.data.key).toBe("revenue");
    if (r.data.key !== "revenue") return;
    expect(r.data.invoiced.amountMinor).toBe(65000);
    expect(r.data.collected.amountMinor).toBe(45000);
    expect(r.highlights[0]!.label).toBe("Invoiced");
  });

  it("arrears ageing by payer, with not-yet-due kept apart", async () => {
    const r = await reports.runReport({ key: "arrears", filters: f4w }, { authData: w.owner });
    if (r.data.key !== "arrears") throw new Error("wrong report");
    expect(r.data.ageing.totalMinor).toBe(40000);
    expect(r.data.ageing.notYetDueMinor).toBe(20000);
    expect(r.data.ageing.buckets.find((b) => b.id === "31_60")!.amountMinor).toBe(30000);
    expect(r.data.ageing.buckets.find((b) => b.id === "61_90")!.amountMinor).toBe(10000);
    expect(r.data.payers[0]).toMatchObject({ payerName: "Mona Payer", invoices: 2 });
    // branch-filtered: Marina's invoice drops out
    const b = await reports.runReport(
      { key: "arrears", filters: { ...f4w, branchScopeId: w.branch1.id } },
      { authData: w.owner },
    );
    if (b.data.key !== "arrears") throw new Error("wrong report");
    expect(b.data.ageing.totalMinor).toBe(30000);
  });

  it("retention, coach utilisation, occupancy and the funnel", async () => {
    const ret = await reports.runReport({ key: "retention", filters: f4w }, { authData: w.owner });
    if (ret.data.key !== "retention") throw new Error("wrong report");
    expect(ret.data.retainedOverRange).toBe(1);
    const coach = await reports.runReport(
      { key: "coach_utilisation", filters: f4w },
      { authData: w.owner },
    );
    if (coach.data.key !== "coach_utilisation") throw new Error("wrong report");
    expect(coach.data.rows).toHaveLength(3);
    expect(coach.data.rows.every((r) => r.delivered === 8)).toBe(true);
    const occ = await reports.runReport(
      { key: "venue_occupancy", filters: f4w },
      { authData: w.owner },
    );
    if (occ.data.key !== "venue_occupancy") throw new Error("wrong report");
    expect(occ.data.rows[0]!.venue).toBe("Sports Park · Pitch 1");
    const fn = await reports.runReport(
      { key: "enrollment_funnel", filters: f4w },
      { authData: w.owner },
    );
    if (fn.data.key !== "enrollment_funnel") throw new Error("wrong report");
    expect(fn.data.funnel.steps[0]!.reached).toBe(5);
    expect(fn.data.funnel.lost).toBe(1);
  });

  it("owner snapshot: money tiles only with reports.finance", async () => {
    const o = await reports.ownerSnapshot({ authData: w.owner });
    expect(o.collections?.collectedThisMonth.amountMinor).toBe(45000);
    expect(o.arrears?.total.amountMinor).toBe(40000);
    expect(o.capacity.fullSquads).toBe(1);
    const bm = await reports.ownerSnapshot({ authData: w.branchManager });
    expect(bm.collections).toBeNull();
    expect(bm.arrears).toBeNull();
  });
});

describe("CSV export", () => {
  it("needs reports.export; RFC 4180 with money in major units", async () => {
    // Row 20.14: the request answers a job; its worker builds the file for the starter.
    const queued = await reports.exportReport(
      { idempotencyKey: idem(), key: "arrears", filters: f4w },
      { authData: w.finance },
    );
    const x = await runExportJob(w.finance, queued.jobId, () =>
      reports.runReportsJob({ jobId: queued.jobId }, { authData: w.finance }),
    );
    if (!x) throw new Error("the export job made no file");
    expect(x.filename).toMatch(/^arrears-.*\.csv$/);
    expect(x.content.split("\r\n")[0]).toContain("Amount due (AED)");
    expect(x.content).toContain("400.00");
    // once per key: the same Idempotency-Key replays the same job
    const k = idem();
    const a = await reports.exportReport(
      { idempotencyKey: k, key: "arrears", filters: f4w },
      { authData: w.finance },
    );
    const b = await reports.exportReport(
      { idempotencyKey: k, key: "arrears", filters: f4w },
      { authData: w.finance },
    );
    expect(b).toEqual(a);
    expect(
      await code(
        reports.exportReport(
          { idempotencyKey: idem(), key: "attendance", filters: f4w },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("saved + scheduled reports", () => {
  let savedId: string;
  let financeSaved: string;
  it("save, list (own or shared), finance reports hidden from non-finance", async () => {
    savedId = (
      await reports.saveReport(
        {
          idempotencyKey: idem(),
          name: "Weekly attendance",
          key: "attendance",
          filters: { period: "4w" },
          groupBy: "team",
          shared: true,
        },
        { authData: w.owner },
      )
    ).id;
    financeSaved = (
      await reports.saveReport(
        {
          idempotencyKey: idem(),
          name: "Arrears",
          key: "arrears",
          filters: { period: "4w" },
          shared: true,
        },
        { authData: w.owner },
      )
    ).id;
    const bm = await reports.savedReports({ authData: w.branchManager });
    expect(bm.reports.map((r) => r.id)).toEqual([savedId]);
    expect(
      await code(
        reports.saveReport(
          { idempotencyKey: idem(), name: " ", key: "attendance", filters: f4w, shared: false },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("recipients must be able to open the report (checked in iam)", async () => {
    const r = await reports.reportRecipients({ authData: w.owner });
    const ids = r.recipients.map((x) => x.userId);
    expect(ids).toContain(w.branchManager.userID);
    expect(ids).not.toContain(w.payerUserId);
    const sched = (over: Record<string, unknown>) =>
      reports.saveReportSchedule(
        {
          idempotencyKey: idem(),
          savedReportId: financeSaved,
          cadence: "weekly",
          weekday: 1,
          dayOfMonth: 1,
          hour: 7,
          recipientUserIds: [w.owner.userID],
          attachCsv: false,
          active: true,
          ...over,
        },
        { authData: w.owner },
      );
    expect(await code(sched({ recipientUserIds: [w.branchManager.userID] }))).toBe(
      "invalid_argument",
    );
    expect(await code(sched({ recipientUserIds: [] }))).toBe("invalid_argument");
    const s = await sched({
      recipientUserIds: [w.owner.userID, w.finance.userID],
      attachCsv: true,
    });
    expect(s.summary).toBe("Every Monday at 07:00");
    expect(s.nextRunAt).not.toBeNull();
  });

  it("digest preview + the cron: per-recipient, CSV only for exporters, re-checked at send", async () => {
    const s = await reports.saveReportSchedule(
      {
        idempotencyKey: idem(),
        savedReportId: savedId,
        cadence: "monthly",
        weekday: 0,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: [w.owner.userID, w.branchManager.userID],
        attachCsv: false,
        active: true,
      },
      { authData: w.owner },
    );
    const d = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.branchManager.userID },
      { authData: w.owner },
    );
    expect(d.delivery).toBe("waiting_on_provider");
    expect(d.csv).toBeNull();
    // the branch manager's digest covers their branch only
    expect(d.preview.rows.map((r) => r[0])).not.toContain("U10 Marina");
    const run = await reports.runDueDigestsAt({
      at: new Date(Date.parse(s.nextRunAt!) + 60_000).toISOString(),
    });
    expect(run.queued).toBeGreaterThanOrEqual(2);
    const after = (await reports.reportSchedules({ authData: w.owner })).schedules.find(
      (x) => x.id === s.id,
    )!;
    expect(after.lastOutcome).toMatch(/^Queued 2 digests/);
    expect(Date.parse(after.nextRunAt!)).toBeGreaterThan(Date.parse(s.nextRunAt!));
  });

  it("ACA-3963: a preview runs over the CALLER's grants, never a wider recipient's", async () => {
    const s = await reports.saveReportSchedule(
      {
        idempotencyKey: idem(),
        savedReportId: savedId,
        cadence: "weekly",
        weekday: 1,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: [w.owner.userID, w.branchManager.userID],
        attachCsv: true,
        active: true,
      },
      { authData: w.owner },
    );
    // the owner's own digest covers the whole academy (Marina included) …
    const own = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.owner.userID },
      { authData: w.owner },
    );
    expect(own.preview.rows.map((r) => r[0])).toContain("U10 Marina");
    expect(own.csv?.csv).toContain("U10 Marina");
    // … but the branch manager previewing the owner's digest sees only their own branch
    const narrowed = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.owner.userID },
      { authData: w.branchManager },
    );
    expect(narrowed.preview.rows.map((r) => r[0])).not.toContain("U10 Marina");
    expect(narrowed.totalRows).toBeLessThan(own.totalRows);
    expect(narrowed.csv?.csv ?? "").not.toContain("U10 Marina");
    // and their preview equals what they could run themself
    const mine = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.branchManager.userID },
      { authData: w.branchManager },
    );
    expect(narrowed.preview.rows).toEqual(mine.preview.rows);
    expect(narrowed.totalRows).toBe(mine.totalRows);
    // the label names only the branch-only member's own branch, never the root or Marina
    expect(own.scopeLabel).toMatch(/^All branches/);
    for (const label of [narrowed.scopeLabel, mine.scopeLabel]) {
      expect(label).toContain("Downtown");
      expect(label).not.toContain("All branches");
      expect(label).not.toContain("Marina");
    }
    // a member without reports.view can't preview at all
    expect(
      await code(
        reports.previewReportDigest(
          { scheduleId: s.id, recipientUserId: w.owner.userID },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("removing a saved report takes its schedules with it", async () => {
    expect(
      await code(
        reports.removeSavedReport(
          { idempotencyKey: idem(), id: savedId },
          { authData: w.branchManager },
        ),
      ),
    ).toBe("permission_denied");
    await reports.removeSavedReport({ idempotencyKey: idem(), id: savedId }, { authData: w.owner });
    const left = (await reports.reportSchedules({ authData: w.owner })).schedules;
    expect(left.every((x) => x.savedReportId !== savedId)).toBe(true);
  });
});
