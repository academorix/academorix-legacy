import {
  REPORT_EXPORT_GUARD_FLAG,
  REPORT_ROW_LIMIT,
  REPORT_VIEW_PAGE_RATE,
  REPORT_VIEW_PAGE_SIZE,
} from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, identity, reports } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { overrideRateLimitClock } from "#lib/rate-limit";
import { idem, outcomeOf, refusalCode } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  flagEnvForTest,
  flagStoreUnreachableForTest,
} from "../../../../platform/config/src/modules/flags/services/store.service";
import { runExportJob } from "../../../../platform/files/src/__tests__/export-testing";
import {
  exportGuardOn,
  stopPastRowLimit,
} from "../modules/reports/functions/export-guard-flag.function";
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

/*
 * ACA-3228: `encore test` reads flags as development, where `reports.exportGuard` is on. An export
 * whose rows name people (arrears here) needs a reason and a passkey or app code proved in the last
 * 10 minutes; `fresh` is the member right after such a proof.
 */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "passkey",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});
const why = { kind: "family_letters" as const };

/** Runs `fn` with `reports.exportGuard` read as off; every other flag reads as it does. */
async function withGuardOff<T>(fn: () => Promise<T>): Promise<T> {
  const real = config.platformCapabilityFlag.bind(config);
  const flag = vi.spyOn(config, "platformCapabilityFlag");
  flag.mockImplementation(async (p) =>
    p.key === REPORT_EXPORT_GUARD_FLAG ? { on: false, source: "store" } : real(p),
  );
  try {
    return await fn();
  } finally {
    flag.mockRestore();
  }
}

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
    // Arrears name payers: a reason and a fresh passkey (ACA-3228).
    const fin = fresh(w.finance);
    const queued = await reports.exportReport(
      { idempotencyKey: idem(), key: "arrears", filters: f4w, reason: why },
      { authData: fin },
    );
    const x = await runExportJob(fin, queued.jobId, () =>
      reports.runReportsJob({ jobId: queued.jobId }, { authData: fin }),
    );
    if (!x) throw new Error("the export job made no file");
    expect(x.filename).toMatch(/^arrears-.*\.csv$/);
    expect(x.content.split("\r\n")[0]).toContain("Amount due (AED)");
    expect(x.content).toContain("400.00");
    // once per key: the same Idempotency-Key replays the same job
    const k = idem();
    const a = await reports.exportReport(
      { idempotencyKey: k, key: "arrears", filters: f4w, reason: why },
      { authData: fin },
    );
    const b = await reports.exportReport(
      { idempotencyKey: k, key: "arrears", filters: f4w, reason: why },
      { authData: fin },
    );
    expect(b).toEqual(a);
    // Finish that job: while it runs, the same report and filters for the same member answer
    // job_already_running, and `encore test` delivers no Pub/Sub to run it on its own.
    const replayed = await runExportJob(fin, a.jobId, () =>
      reports.runReportsJob({ jobId: a.jobId }, { authData: fin }),
    );
    expect(replayed).not.toBeNull();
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

/*
 * ACA-4005 (CTO 3 Dec): `reports.exportGuard` is an access gate, guarded by default in every
 * environment. With no stored row (this world stores none) the catalogue default of each
 * environment applies, and an unreadable flag store applies the guard too (read here through the
 * service's own `exportGuardOn`, so the case does not depend on other gates' answers while the
 * store is unreadable); a stored global OFF (`withGuardOff` stands in for it) is the only way to
 * lift it.
 */
describe("ACA-4005: the export guard is on by default in every environment", () => {
  const unasked = (a: AuthData, period: string) =>
    reports.exportReport(
      { idempotencyKey: idem(), key: "arrears", filters: { period } },
      { authData: a },
    );

  afterEach(() => {
    flagEnvForTest(null);
    flagStoreUnreachableForTest(false);
  });

  for (const env of ["development", "staging", "production"] as const) {
    it(`asks why in ${env} with no stored row`, async () => {
      flagEnvForTest(env);
      expect(await outcomeOf(unasked(fresh(w.finance), "quarter"))).toBe(
        "reports_export_reason_required",
      );
    });

    it(`reads the guard on in ${env}, with no stored row and with the flag store unreadable`, async () => {
      flagEnvForTest(env);
      expect(await exportGuardOn()).toBe(true);
      flagStoreUnreachableForTest(true);
      expect(await exportGuardOn()).toBe(true);
    });
  }
});

/*
 * One export job per member, report and filters runs at a time (`dedupeKey` in exportReport), and
 * `encore test` delivers no Pub/Sub, so a job queued here and not run stays running for the rest of
 * the file. A case whose queued job is not run uses its own period; a case that runs its job (and
 * the arrears f4w exports above) runs it to completion.
 */
describe("ACA-3228: an export that names people (flag reports.exportGuard on)", () => {
  const exportAs = (a: AuthData, over: Record<string, unknown> = {}) =>
    reports.exportReport(
      { idempotencyKey: idem(), key: "arrears", filters: f4w, ...over },
      { authData: a },
    );

  it("asks why: no reason, then 'Something else' without words", async () => {
    const fin = fresh(w.finance);
    const own = { filters: { period: "quarter" } };
    expect(await outcomeOf(exportAs(fin, own))).toBe("reports_export_reason_required");
    expect(
      await outcomeOf(exportAs(fin, { ...own, reason: { kind: "other", note: " ok " } })),
    ).toBe("reports_export_reason_needs_words");
    expect(
      await outcomeOf(
        exportAs(fin, { ...own, reason: { kind: "other", note: "Board pack for the trustees" } }),
      ),
    ).toBe("ok");
  });

  it("asks for a passkey or app code proved in the last 10 minutes", async () => {
    const enrolled = vi.spyOn(identity, "secondFactorEnrolled");
    enrolled.mockResolvedValue({ enrolled: true });
    try {
      expect(await outcomeOf(exportAs(w.finance, { reason: why }))).toBe("step_up_required");
      const stale = {
        ...fresh(w.finance),
        secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString(),
      };
      expect(await outcomeOf(exportAs(stale, { reason: why }))).toBe("step_up_required");
      // The emailed code never counts for this export.
      const emailed = { ...fresh(w.finance), secondFactor: "email_code" as const };
      expect(await outcomeOf(exportAs(emailed, { reason: why }))).toBe("step_up_required");
    } finally {
      enrolled.mockRestore();
    }
  });

  it("totals name nobody: no reason, no passkey", async () => {
    expect(
      await outcomeOf(
        reports.exportReport(
          { idempotencyKey: idem(), key: "attendance", filters: f4w, groupBy: "team" },
          { authData: w.finance },
        ),
      ),
    ).toBe("ok");
  });

  it("the audit line keeps the reason's words and its kind", async () => {
    const fin = fresh(w.finance);
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const q = await exportAs(fin, {
        reason: { kind: "guardian_request", note: "Sara's mother" },
      });
      const file = await runExportJob(fin, q.jobId, () =>
        reports.runReportsJob({ jobId: q.jobId }, { authData: fin }),
      );
      expect(file).not.toBeNull();
      const line = audit.mock.calls.map((c) => c[0]).find((m) => m.action === "report.exported");
      expect(line?.reason).toBe("Asked for by an athlete's guardian: Sara's mother");
      expect(line?.changes).toContainEqual({
        field: "reasonKind",
        after: "guardian_request",
        class: "internal",
      });
    } finally {
      audit.mockRestore();
    }
  });

  it("past 10,000 rows: reports_too_many_rows with the rows and the limit", async () => {
    const refused = await stopPastRowLimit(REPORT_ROW_LIMIT + 8_400).then(
      () => null,
      (e: unknown) => e as { code?: string; details?: Record<string, unknown> },
    );
    expect(refused?.code).toBe("failed_precondition");
    expect(refusalCode(refused)).toBe("reports_too_many_rows");
    expect(refused?.details).toMatchObject({ rows: 18_400, limit: REPORT_ROW_LIMIT });
    await expect(stopPastRowLimit(REPORT_ROW_LIMIT)).resolves.toBeUndefined();
  });

  it("flag off: today's export (no reason, no passkey, no row stop)", async () => {
    await withGuardOff(async () => {
      expect(await outcomeOf(exportAs(w.finance, { filters: { period: "month" } }))).toBe("ok");
      await expect(stopPastRowLimit(REPORT_ROW_LIMIT + 8_400)).resolves.toBeUndefined();
    });
  });
});

/*
 * ACA-3228 fix-up: every output that names people goes through the reason step, not only the
 * report CSV. A term review always names its athlete (CSV and the PDF copy); Print / save as PDF of
 * a report is recorded by the server before the print window opens.
 */
describe("ACA-3228: the term review and Print go through the reason step", () => {
  const termExport = (a: AuthData, over: Record<string, unknown> = {}) =>
    reports.exportTermReview(
      {
        idempotencyKey: idem(),
        athleteId: w.u10.athletes[0]!,
        period: "12w",
        format: "csv",
        ...over,
      },
      { authData: a },
    );
  const printAs = (a: AuthData, over: Record<string, unknown> = {}) =>
    reports.recordReportPrint(
      { idempotencyKey: idem(), key: "arrears", filters: f4w, ...over },
      { authData: a },
    );
  const exportedLine = (calls: unknown[][], prefix: string) =>
    calls
      .map((c) => c[0] as { action?: string; target?: { id?: string }; reason?: string | null })
      .find((m) => m.action === "report.exported" && m.target?.id?.startsWith(prefix));

  it("term review CSV and PDF: no reason is refused, both formats", async () => {
    const owner = fresh(w.owner);
    expect(await outcomeOf(termExport(owner))).toBe("reports_export_reason_required");
    expect(await outcomeOf(termExport(owner, { format: "pdf" }))).toBe(
      "reports_export_reason_required",
    );
    expect(
      await outcomeOf(termExport(owner, { format: "pdf", reason: { kind: "other", note: "x" } })),
    ).toBe("reports_export_reason_needs_words");
  });

  it("term review: a reason without a fresh passkey or app code is refused", async () => {
    const enrolled = vi.spyOn(identity, "secondFactorEnrolled");
    enrolled.mockResolvedValue({ enrolled: true });
    try {
      expect(await outcomeOf(termExport(w.owner, { reason: why }))).toBe("step_up_required");
      expect(await outcomeOf(termExport(w.owner, { format: "pdf", reason: why }))).toBe(
        "step_up_required",
      );
    } finally {
      enrolled.mockRestore();
    }
  });

  it("term review PDF: the audit line keeps the reason, its kind and the format", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const x = await termExport(fresh(w.owner), {
        format: "pdf",
        reason: { kind: "other", note: "Copy for the end of term meeting" },
      });
      expect(x.format).toBe("pdf");
      expect(x.csv).toBeNull();
      const line = exportedLine(audit.mock.calls, "term_review:") as {
        reason?: string | null;
        changes?: unknown[];
      };
      expect(line?.reason).toBe("Copy for the end of term meeting");
      expect(line?.changes).toContainEqual({ field: "format", after: "pdf", class: "internal" });
      expect(line?.changes).toContainEqual({
        field: "reasonKind",
        after: "other",
        class: "internal",
      });
    } finally {
      audit.mockRestore();
    }
  });

  it("term review, flag off: today's export (no reason, no passkey)", async () => {
    await withGuardOff(async () => {
      expect(await outcomeOf(termExport(w.owner))).toBe("ok");
      expect(await outcomeOf(termExport(w.owner, { format: "pdf" }))).toBe("ok");
    });
  });

  it("print of rows that name people: a reason and a fresh passkey first", async () => {
    const fin = fresh(w.finance);
    expect(await outcomeOf(printAs(fin))).toBe("reports_export_reason_required");
    const enrolled = vi.spyOn(identity, "secondFactorEnrolled");
    enrolled.mockResolvedValue({ enrolled: true });
    try {
      expect(await outcomeOf(printAs(w.finance, { reason: why }))).toBe("step_up_required");
    } finally {
      enrolled.mockRestore();
    }
  });

  it("print: recorded as report.exported, format print, with the reason", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const p = await printAs(fresh(w.finance), { reason: why });
      expect(p.rows).toBeGreaterThanOrEqual(0);
      const line = exportedLine(audit.mock.calls, "arrears:") as {
        reason?: string | null;
        changes?: unknown[];
      };
      expect(line?.reason).toBe("End of term letters to families");
      expect(line?.changes).toContainEqual({ field: "format", after: "print", class: "internal" });
      expect(line?.changes).toContainEqual({ field: "rows", after: p.rows, class: "internal" });
    } finally {
      audit.mockRestore();
    }
  });

  it("print of totals: no reason, no passkey, still recorded without one", async () => {
    // Attendance by team names nobody in print: the analytics page keeps its named drop-out risk
    // list out of the print while the flag is on (console riskNamesInPrint, ACA-3228 V0-B1).
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      expect(await outcomeOf(printAs(w.finance, { key: "attendance", groupBy: "team" }))).toBe(
        "ok",
      );
      const line = exportedLine(audit.mock.calls, "attendance:");
      expect(line?.reason).toBeNull();
    } finally {
      audit.mockRestore();
    }
  });

  it("print needs reports.export, like the CSV", async () => {
    expect(await code(printAs(fresh(w.coach), { reason: why }))).toBe("permission_denied");
  });

  it("print, flag off: recorded with no reason asked", async () => {
    await withGuardOff(async () => {
      expect(await outcomeOf(printAs(w.finance))).toBe("ok");
    });
  });
});

describe("ACA-3966: the on-screen view pages, audits and counts person-naming rows", () => {
  const viewed = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls
      .map((c) => c[0] as { action: string; actor: { userId: string | null } })
      .filter((m) => m.action === "report.viewed");

  it("rows that name people come a page at a time (at most 200), with where the page sits", async () => {
    const r = await reports.runReport({ key: "arrears", filters: f4w }, { authData: w.owner });
    expect(r.page).toEqual({
      offset: 0,
      size: REPORT_VIEW_PAGE_SIZE,
      total: r.table.rows.length,
      nextCursor: null,
      previousCursor: null,
    });
    expect(r.table.rows.length).toBeLessThanOrEqual(REPORT_VIEW_PAGE_SIZE);
    const coach = await reports.runReport(
      { key: "coach_utilisation", filters: f4w },
      { authData: w.owner },
    );
    expect(coach.page?.size).toBe(REPORT_VIEW_PAGE_SIZE);
  });

  it("an audit row is written per run: who, which report, the row count, never a value", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const r = await reports.runReport({ key: "arrears", filters: f4w }, { authData: w.owner });
      await reports.runReport({ key: "arrears", filters: f4w }, { authData: w.owner });
      const lines = viewed(audit);
      expect(lines).toHaveLength(2);
      const line = audit.mock.calls.map((c) => c[0]).find((m) => m.action === "report.viewed")!;
      expect(line.actor.userId).toBe(w.owner.userID);
      expect(line.target).toMatchObject({ type: "report", label: r.title });
      expect(line.target.id.startsWith("arrears:")).toBe(true);
      expect(line.changes).toContainEqual({
        field: "rows",
        after: r.table.rows.length,
        class: "internal",
      });
      expect(line.changes).toContainEqual({
        field: "totalRows",
        after: r.page!.total,
        class: "internal",
      });
      // never the values: no payer or athlete name, no amount
      const text = JSON.stringify(line.changes);
      if (r.data.key !== "arrears") throw new Error("wrong report");
      for (const p of r.data.payers) {
        expect(text).not.toContain(p.payerName);
        for (const n of p.athleteNames) expect(text).not.toContain(n);
      }
    } finally {
      audit.mockRestore();
    }
  });

  it("totals that name nobody: the whole table, no page and no audit row", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const r = await reports.runReport(
        { key: "revenue", filters: { period: "month" } },
        { authData: w.finance },
      );
      expect(r.page).toBeUndefined();
      expect(viewed(audit)).toHaveLength(0);
    } finally {
      audit.mockRestore();
    }
  });

  it("the rate limit refuses: past the per-member allowance a page is rate_limited", async () => {
    // A window a year ahead: this test's counts never reach the other tests' windows.
    const ahead = Date.now() + 365 * 24 * 3_600_000;
    overrideRateLimitClock(() => ahead);
    try {
      for (let i = 0; i < REPORT_VIEW_PAGE_RATE.max; i++)
        await reports.runReport({ key: "coach_utilisation", filters: f4w }, { authData: w.owner });
      expect(
        await code(
          reports.runReport({ key: "coach_utilisation", filters: f4w }, { authData: w.owner }),
        ),
      ).toBe("resource_exhausted");
      // per member: another member still pages
      expect(
        await code(
          reports.runReport({ key: "coach_utilisation", filters: f4w }, { authData: w.finance }),
        ),
      ).toBe("ok");
      // totals are not counted
      expect(
        await code(reports.runReport({ key: "retention", filters: f4w }, { authData: w.owner })),
      ).toBe("ok");
    } finally {
      overrideRateLimitClock(null);
    }
  });

  it("a cursor the server never handed out is refused", async () => {
    expect(
      await code(
        reports.runReport({ key: "arrears", filters: f4w, cursor: "abc" }, { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
  });

  it("on-screen viewing stays gated by reports.view", async () => {
    expect(
      await code(reports.runReport({ key: "arrears", filters: f4w }, { authData: w.coach })),
    ).toBe("permission_denied");
    expect(
      await code(reports.runReport({ key: "arrears", filters: f4w }, { authData: w.guardian })),
    ).toBe("permission_denied");
  });

  it("flag off (a stored OFF): the whole table, still audited", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const r = await withGuardOff(() =>
        reports.runReport({ key: "arrears", filters: f4w }, { authData: w.owner }),
      );
      expect(r.page).toBeUndefined();
      expect(viewed(audit)).toHaveLength(1);
    } finally {
      audit.mockRestore();
    }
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
    // ACA-3228: arrears name payers, so the schedule sends a link, never the CSV.
    expect(
      await outcomeOf(
        sched({ recipientUserIds: [w.owner.userID, w.finance.userID], attachCsv: true }),
      ),
    ).toBe("reports_schedule_csv_names_people");
    const s = await sched({
      recipientUserIds: [w.owner.userID, w.finance.userID],
      attachCsv: false,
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

  it("ACA-3228: a schedule saved with the CSV before the guard sends no file once it is on", async () => {
    const sched = () =>
      reports.saveReportSchedule(
        {
          idempotencyKey: idem(),
          savedReportId: financeSaved,
          cadence: "weekly",
          weekday: 1,
          dayOfMonth: 1,
          hour: 7,
          recipientUserIds: [w.owner.userID],
          attachCsv: true,
          active: true,
        },
        { authData: w.owner },
      );
    const preview = (scheduleId: string) =>
      reports.previewReportDigest(
        { scheduleId, recipientUserId: w.owner.userID },
        { authData: w.owner },
      );
    // Flag off: today's schedule, and its digest carries the CSV.
    const old = await withGuardOff(sched);
    expect((await withGuardOff(() => preview(old.id))).csv).not.toBeNull();
    // Flag on: the same schedule's digest is a link only, for the preview and the cron alike.
    const d = await preview(old.id);
    expect(d.csv).toBeNull();
    expect(d.reportUrl).toContain(`saved=${financeSaved}`);
    // A totals report keeps its CSV.
    const totals = await reports.saveReportSchedule(
      {
        idempotencyKey: idem(),
        savedReportId: savedId,
        cadence: "weekly",
        weekday: 1,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: [w.owner.userID],
        attachCsv: true,
        active: true,
      },
      { authData: w.owner },
    );
    expect((await preview(totals.id)).csv).not.toBeNull();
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
