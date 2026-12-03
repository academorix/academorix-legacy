import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, reports } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { toIamGrants } from "#lib/authz";
import { authAs, grant, idem } from "#lib/testing";
import { reportReach } from "../modules/digests/actions/endpoints.action";
import { pathsHolding } from "../modules/reports/functions/report-reach.function";
import { code, reportsWorld, type ReportsWorld } from "./test-world";

/*
 * ACA-4047 (CTO 3 Dec, child data): reports ran over every path in the caller's grantedPaths.
 * They run only over the nodes where the caller holds `reports.view`. A member with reports.view
 * on branch A (Downtown) and only another role on branch B (Marina, the front desk) gets no
 * Marina rows from any report kind: a run, the attendance analytics and drop-out risk, one
 * athlete's attendance, the catalog's options, the term review list, the snapshot and a digest
 * (sent to them, or previewed by them). Another academy gets not_found.
 */

const f12w = { period: "12w" };

describe("pathsHolding (pure)", () => {
  const as = (...grants: [string, string][]) =>
    authAs({ tenantID: "ten_reach", grants: grants.map(([r, p]) => grant(r, p)), name: "R" });

  it("keeps only the granted paths where every permission holds", () => {
    const split = as(["branch_manager", "acad.north"], ["front_desk", "acad.south"]);
    expect(pathsHolding(toIamGrants(split), split.grantedPaths, ["reports.view"])).toEqual([
      "acad.north",
    ]);
    expect(reportReach(split).grantedPaths).toEqual(["acad.north"]);
  });

  it("an ancestor's reports.view covers a node held under another role", () => {
    const owner = as(["owner", "acad"], ["front_desk", "acad.south"]);
    expect(reportReach(owner).grantedPaths).toEqual(["acad", "acad.south"]);
  });

  it("no reports.view anywhere: no path (a coach, the desk, a family)", () => {
    for (const role of ["coach", "front_desk", "guardian"])
      expect(reportReach(as([role, "acad.north"])).grantedPaths).toEqual([]);
  });

  it("money figures need reports.finance on the node as well", () => {
    const bm = as(["branch_manager", "acad.north"]);
    expect(reportReach(bm, ["reports.finance"]).grantedPaths).toEqual([]);
    const fin = as(["finance", "acad"]);
    expect(reportReach(fin, ["reports.finance"]).grantedPaths).toEqual(["acad"]);
  });

  it("no permission asked: no path (never every granted path)", () => {
    const owner = as(["owner", "acad"]);
    expect(pathsHolding(toIamGrants(owner), owner.grantedPaths, [])).toEqual([]);
  });
});

describe("report runs cover only where reports.view is held", () => {
  let w: ReportsWorld;
  let B: ReportsWorld;
  /** reports.view on Downtown (branch manager), only the front desk on Marina. */
  let split: AuthData;
  let splitUserId = "";
  let marinaAthletes: Set<string>;

  beforeAll(async () => {
    w = await reportsWorld("rptreach");
    B = await reportsWorld("rptreachb");
    marinaAthletes = new Set(w.marina.athletes);
    // Real iam grants too: a digest re-reads its recipient's grants there.
    splitUserId = newPublicId("user");
    await identity.addMembership({
      userId: splitUserId,
      tenantId: w.tenantId,
      personas: [],
      requireVerified: false,
    });
    for (const [role, scopeId] of [
      ["branch_manager", w.branch1.id],
      ["front_desk", w.branch2.id],
    ] as const)
      await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: splitUserId, role, scopeId },
        { authData: w.owner },
      );
    await reports.syncPerson({
      tenantId: w.tenantId,
      userId: splitUserId,
      name: "Sami Split",
      email: "sami@example.com",
    });
    split = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.branch1.path), grant("front_desk", w.branch2.path)],
      userID: splitUserId,
      name: "Sami Split",
    });
  });

  it("every report kind: the split member's run equals the Downtown-only manager's", async () => {
    for (const key of [
      "attendance",
      "retention",
      "coach_utilisation",
      "venue_occupancy",
      "enrollment_funnel",
    ]) {
      const mine = await reports.runReport({ key, filters: f12w }, { authData: split });
      const bm = await reports.runReport({ key, filters: f12w }, { authData: w.branchManager });
      expect({ key, rows: mine.table.rows, highlights: mine.highlights }).toEqual({
        key,
        rows: bm.table.rows,
        highlights: bm.highlights,
      });
    }
    // The comparison discriminates: the owner's coach utilisation has Marina's coach, the split
    // member's does not.
    const owner = await reports.runReport(
      { key: "coach_utilisation", filters: f12w },
      { authData: w.owner },
    );
    const mine = await reports.runReport(
      { key: "coach_utilisation", filters: f12w },
      { authData: split },
    );
    if (owner.data.key !== "coach_utilisation" || mine.data.key !== "coach_utilisation")
      throw new Error("wrong report");
    expect(owner.data.rows).toHaveLength(3);
    expect(mine.data.rows).toHaveLength(2);
  });

  it("a Marina branch filter brings no Marina row back", async () => {
    const r = await reports.runReport(
      { key: "attendance", filters: { ...f12w, branchScopeId: w.branch2.id }, groupBy: "team" },
      { authData: split },
    );
    expect(JSON.stringify(r.table.rows)).not.toContain("U10 Marina");
  });

  it("attendance analytics and the drop-out risk list hold no Marina athlete", async () => {
    const a = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "athlete" },
      { authData: split },
    );
    expect(a.groups.some((g) => marinaAthletes.has(g.key))).toBe(false);
    expect(a.risk.some((r) => marinaAthletes.has(r.athlete.id))).toBe(false);
    expect(a.summary.sessions).toBe(16); // Downtown's two teams, 8 weeks each
    const byBranch = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "branch" },
      { authData: split },
    );
    expect(byBranch.groups.map((g) => g.label)).toEqual(["Downtown"]);
  });

  it("one Marina athlete's attendance is not_found", async () => {
    expect(
      await code(
        reports.athleteAttendance(
          { athleteId: w.marina.athletes[0]!, period: "12w" },
          { authData: split },
        ),
      ),
    ).toBe("not_found");
  });

  it("the analytics attendance figures: no Marina team, a Marina filter is not_found", async () => {
    const s = await reports.attendanceStats({}, { authData: split });
    expect(s.teams.map((t) => t.teamId)).not.toContain(w.marina.id);
    expect(await code(reports.attendanceStats({ teamId: w.marina.id }, { authData: split }))).toBe(
      "not_found",
    );
  });

  it("the catalog's options, the term review list and the snapshot leave Marina out", async () => {
    const c = await reports.reportCatalog({ authData: split });
    expect(c.options.branches.map((b) => b.id)).toEqual([w.branch1.id]);
    expect(c.options.teams.map((t) => t.id)).not.toContain(w.marina.id);
    const listed = (await reports.termReviewAthletes({ authData: split })).athletes;
    expect(listed.some((x) => marinaAthletes.has(x.id))).toBe(false);
    expect(
      await code(
        reports.termReview(
          { athleteId: w.marina.athletes[0]!, period: "12w" },
          { authData: split },
        ),
      ),
    ).toBe("not_found");
    const mine = await reports.ownerSnapshot({ authData: split });
    const bm = await reports.ownerSnapshot({ authData: w.branchManager });
    expect(mine.capacity).toEqual(bm.capacity);
  });

  it("a digest: sent to the split member, or previewed by them, has no Marina row", async () => {
    const savedId = (
      await reports.saveReport(
        {
          idempotencyKey: idem(),
          name: "Reach by team",
          key: "attendance",
          filters: f12w,
          groupBy: "team",
          shared: true,
        },
        { authData: w.owner },
      )
    ).id;
    const s = await reports.saveReportSchedule(
      {
        idempotencyKey: idem(),
        savedReportId: savedId,
        cadence: "weekly",
        weekday: 1,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: [w.owner.userID, splitUserId],
        attachCsv: false,
        active: true,
      },
      { authData: w.owner },
    );
    const rows = (d: { preview: { rows: string[][] }; scopeLabel: string }) =>
      JSON.stringify(d.preview.rows) + d.scopeLabel;
    // Sent to the split member (the owner previews their copy): their iam grants on Marina
    // carry no reports.view, so Marina is left out.
    const theirs = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: splitUserId },
      { authData: w.owner },
    );
    expect(rows(theirs)).not.toContain("Marina");
    // The owner's own copy still has Marina (the miss above is the reach, not a broken digest).
    const owners = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.owner.userID },
      { authData: w.owner },
    );
    expect(rows(owners)).toContain("U10 Marina");
    // Previewed BY the split member: the owner's copy narrows to where they hold reports.view.
    const viewed = await reports.previewReportDigest(
      { scheduleId: s.id, recipientUserId: w.owner.userID },
      { authData: split },
    );
    expect(rows(viewed)).not.toContain("Marina");
    // Another academy's member with the same roles: not_found.
    const other = authAs({
      tenantID: B.tenantId,
      grants: [grant("branch_manager", B.branch1.path), grant("front_desk", B.branch2.path)],
      name: "Other",
    });
    expect(
      await code(
        reports.previewReportDigest(
          { scheduleId: s.id, recipientUserId: w.owner.userID },
          { authData: other },
        ),
      ),
    ).toBe("not_found");
  });

  it("another academy's member: A's athletes are not_found, A's rows never listed", async () => {
    const other = authAs({
      tenantID: B.tenantId,
      grants: [grant("branch_manager", B.branch1.path), grant("front_desk", B.branch2.path)],
      name: "Other",
    });
    const aIds = new Set([...w.u10.athletes, ...w.u12.athletes, ...w.marina.athletes]);
    for (const athleteId of [w.u10.athletes[0]!, w.marina.athletes[0]!]) {
      expect(
        await code(reports.athleteAttendance({ athleteId, period: "12w" }, { authData: other })),
      ).toBe("not_found");
      expect(
        await code(reports.termReview({ athleteId, period: "12w" }, { authData: other })),
      ).toBe("not_found");
    }
    const a = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "athlete" },
      { authData: other },
    );
    expect(a.groups.some((g) => aIds.has(g.key))).toBe(false);
  });
});
