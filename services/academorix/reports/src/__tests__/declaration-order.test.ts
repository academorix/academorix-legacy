import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, reports } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { code, reportsWorld, type ReportsWorld } from "./test-world";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts and queries)
 * must not change, pinned on the hand-written endpoint BEFORE the move and run again after it.
 * For the one declarable endpoint (reportSchedules, GET /reports/schedules):
 *   - the reports.view rule stays in the body: a guardian and a coach are refused with
 *     permission_denied;
 *   - which schedules each caller sees: a private saved report's schedule only for its owner,
 *     a finance report's schedule only for callers with reports.finance, and without
 *     reports.export only the schedules the caller made or receives;
 *   - the answer's shape (the top-level keys and a schedule's keys) and its derived fields.
 * Volatile fields (ids, times) are never compared across runs.
 */

const keys = (o: object) => Object.keys(o).sort();

let w: ReportsWorld;
/** Viewers (reports.view, no reports.export), with real iam grants: one is a recipient. */
let viewerIn: AuthData;
let viewerOut: AuthData;
let sharedSchedule = "";
let privateSchedule = "";
let financeSchedule = "";

const seen = async (who: AuthData) =>
  (await reports.reportSchedules({ authData: who })).schedules.map((s) => s.id);

beforeAll(async () => {
  w = await reportsWorld("rptdecl");
  const viewer = async (name: string) => {
    const userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: w.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role: "viewer", scopeId: w.branch1.id },
      { authData: w.owner },
    );
    await reports.syncPerson({ tenantId: w.tenantId, userId, name, email: `${userId}@x.test` });
    return authAs({
      tenantID: w.tenantId,
      grants: [grant("viewer", w.branch1.path)],
      userID: userId,
      name,
    });
  };
  viewerIn = await viewer("Vera Viewer");
  viewerOut = await viewer("Omar Viewer");

  const saved = async (name: string, key: string, shared: boolean) =>
    (
      await reports.saveReport(
        { idempotencyKey: idem(), name, key, filters: { period: "4w" }, shared },
        { authData: w.owner },
      )
    ).id;
  const schedule = async (savedReportId: string, recipientUserIds: string[]) =>
    (
      await reports.saveReportSchedule(
        {
          idempotencyKey: idem(),
          savedReportId,
          cadence: "weekly",
          weekday: 1,
          dayOfMonth: 1,
          hour: 7,
          recipientUserIds,
          attachCsv: false,
          active: true,
        },
        { authData: w.owner },
      )
    ).id;
  sharedSchedule = await schedule(await saved("Order shared", "attendance", true), [
    w.owner.userID,
    viewerIn.userID,
  ]);
  privateSchedule = await schedule(await saved("Order private", "attendance", false), [
    w.owner.userID,
  ]);
  financeSchedule = await schedule(await saved("Order arrears", "arrears", true), [
    w.owner.userID,
    w.finance.userID,
  ]);
});

describe("reportSchedules: who is refused", () => {
  it("a guardian and a coach (no reports.view) are refused with permission_denied", async () => {
    expect(await code(reports.reportSchedules({ authData: w.guardian }))).toBe("permission_denied");
    expect(await code(reports.reportSchedules({ authData: w.coach }))).toBe("permission_denied");
  });
});

describe("reportSchedules: which schedules each caller sees", () => {
  it("the owner sees all three", async () => {
    expect((await seen(w.owner)).sort()).toEqual(
      [sharedSchedule, privateSchedule, financeSchedule].sort(),
    );
  });

  it("finance (reports.finance + export) sees the shared and the finance one, not the private", async () => {
    expect((await seen(w.finance)).sort()).toEqual([sharedSchedule, financeSchedule].sort());
  });

  it("a branch manager (export, no finance) sees the shared one only", async () => {
    expect(await seen(w.branchManager)).toEqual([sharedSchedule]);
  });

  it("a viewer without export sees only a schedule they receive", async () => {
    expect(await seen(viewerIn)).toEqual([sharedSchedule]);
    expect(await seen(viewerOut)).toEqual([]);
  });
});

describe("previewReportDigest: no oracle for who receives a digest (ACA-4050)", () => {
  const preview = (who: AuthData, scheduleId: string, recipientUserId?: string) =>
    code(reports.previewReportDigest({ scheduleId, recipientUserId }, { authData: who }));

  it("a caller who can't list the schedule gets the same not_found for a recipient and a stranger", async () => {
    // viewerOut sees the shared saved report but neither made nor receives its schedule
    const forRecipient = await preview(viewerOut, sharedSchedule, viewerIn.userID);
    const forStranger = await preview(viewerOut, sharedSchedule, newPublicId("user"));
    const noSuchSchedule = await preview(viewerOut, "sch_missing", viewerIn.userID);
    expect(forRecipient).toBe("not_found");
    expect(forStranger).toBe("not_found");
    expect(noSuchSchedule).toBe("not_found");
    // the default recipient doesn't leak either
    expect(await preview(viewerOut, sharedSchedule)).toBe("not_found");
  });

  it("a caller who can list the schedule gets not_found for a non-recipient, the same as a missing schedule", async () => {
    const stranger = await preview(viewerIn, sharedSchedule, newPublicId("user"));
    expect(stranger).toBe("not_found");
    expect(await preview(viewerIn, "sch_missing")).toBe("not_found");
    expect(await preview(w.owner, sharedSchedule, newPublicId("user"))).toBe("not_found");
    // a real recipient still previews
    const own = await reports.previewReportDigest(
      { scheduleId: sharedSchedule, recipientUserId: viewerIn.userID },
      { authData: viewerIn },
    );
    expect(own.scheduleId).toBe(sharedSchedule);
  });
});

describe("reportSchedules: the answer's shape", () => {
  it("top-level keys, a schedule's keys and its derived fields", async () => {
    const r = await reports.reportSchedules({ authData: w.owner });
    expect(keys(r)).toEqual(["schedules"]);
    const s = r.schedules.find((x) => x.id === sharedSchedule)!;
    expect(keys(s)).toEqual(
      [
        "active",
        "attachCsv",
        "cadence",
        "createdBy",
        "dayOfMonth",
        "hour",
        "id",
        "lastOutcome",
        "lastRunAt",
        "nextRunAt",
        "recipientUserIds",
        "recipients",
        "reportKey",
        "reportName",
        "savedReportId",
        "summary",
        "timeZone",
        "weekday",
      ].sort(),
    );
    expect(s).toMatchObject({
      cadence: "weekly",
      weekday: 1,
      hour: 7,
      attachCsv: false,
      active: true,
      createdBy: w.owner.userID,
      lastRunAt: null,
      lastOutcome: null,
      reportName: "Order shared",
      reportKey: "attendance",
      summary: "Every Monday at 07:00",
      timeZone: "Asia/Dubai",
    });
    expect(s.nextRunAt).not.toBeNull();
    expect(s.recipients.map((x) => [x.userId, x.name])).toEqual([
      [w.owner.userID, "Reem Owner"],
      [viewerIn.userID, "Vera Viewer"],
    ]);
  });
});
