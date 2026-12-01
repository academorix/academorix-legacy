import { beforeAll, describe, expect, it } from "vitest";
import { reception as frontdesk, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import {
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { VenueRow, VisitorRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation (service checklist): tenant B gets not_found / nothing for tenant A's
 * sessions, visitors and day-pass venues on list / get / write, and RLS is fail-closed.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: OpsWorld;
let B: OpsWorld;
let sessionA = "";
let visitorA = "";

beforeAll(async () => {
  A = await opsWorld("deskisoa");
  B = await opsWorld("deskisob");
  sessionA = await oneOff(A, 0, laterToday());
  visitorA = (
    await frontdesk.checkInVisitor(
      { idempotencyKey: idem(), name: "Tenant A", purpose: "meeting", hostName: "x", area: "y" },
      { authData: A.frontDesk },
    )
  ).id;
});

describe("front desk isolation", () => {
  it("list: B's board, today and visitor log hold none of A's records", async () => {
    const board = await frontdesk.receptionBoard({}, { authData: B.frontDesk });
    expect(board.sessions.map((s) => s.eventId)).not.toContain(sessionA);
    const log = await frontdesk.visitorLog({}, { authData: B.frontDesk });
    expect([...log.onSite, ...log.today].map((v) => v.id)).not.toContain(visitorA);
    expect((await frontdesk.frontDeskToday({ authData: B.frontDesk })).visitorsOnSite).toBe(0);
  });

  it("get / write: B on A's session or visitor is not_found", async () => {
    expect(
      await code(
        frontdesk.checkOutVisitor(
          { idempotencyKey: idem(), visitorId: visitorA },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.assignVisitorEscort(
          { idempotencyKey: idem(), visitorId: visitorA, escortUserId: null },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.deskCheckIn(
          {
            idempotencyKey: idem(),
            eventId: sessionA,
            athleteIds: [A.u10.athletes[0]!],
            stage: "arrived",
          },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });

  it("tills: B sees none of A's tills and can't review one", async () => {
    const till = await frontdesk.openTill(
      { idempotencyKey: idem(), floatMinor: 1_000 },
      { authData: A.frontDesk },
    );
    const day = await frontdesk.tillDay({}, { authData: B.owner });
    expect(day.sessions.map((s) => s.id)).not.toContain(till.id);
    expect((await frontdesk.tillState({ authData: B.frontDesk })).session).toBeNull();
    expect(
      await code(
        frontdesk.reviewTill(
          { idempotencyKey: idem(), sessionId: till.id, note: "not mine" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "desk_arrivals",
      "visitors",
      "day_pass_venues",
      "day_passes",
      "desk_invoices",
      "cashier_sessions",
      "till_movements",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  describe("coach clash across branches (D3)", () => {
    let marinaCoach: AuthData;
    let marinaPath = "";
    let marinaTeamPath = "";
    let clashSession = "";
    let approvalId = "";
    const reason = "Sam is needed for the cup tie";

    beforeAll(async () => {
      // A second branch with one team, beside "Downtown" under the academy root.
      const marina = await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Marina" },
        { authData: A.owner },
      );
      const team = await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "team", parentId: marina.id, name: "U12 Marina" },
        { authData: A.owner },
      );
      marinaPath = marina.path;
      marinaTeamPath = team.path;
      marinaCoach = authAs({
        tenantID: A.tenantId,
        grants: [grant("head_coach", team.path)],
        name: "Marina Head",
      });
      clashSession = await oneOff(A, 3, "18:00");
      approvalId = (
        await frontdesk.raiseApprovalRequest(
          {
            idempotencyKey: idem(),
            kind: "schedule_conflict",
            reason,
            eventId: clashSession,
            scopePath: team.path,
            resolution: "cancel",
          },
          { authData: marinaCoach },
        )
      ).id;
    });

    it("the requesting branch reads the whole request", async () => {
      const inbox = await frontdesk.approvals({}, { authData: marinaCoach });
      const row = inbox.rows.find((r) => r.id === approvalId);
      expect(row?.summary).toContain(reason);
      expect(row?.can.decide).toBe(false);
      // A head coach without the inbox sees coach clashes only.
      expect(inbox.rows.every((r) => r.kind === "schedule_conflict")).toBe(true);
    });

    it("the other branch's head coach sees the slot and the change, nothing more", async () => {
      const inbox = await frontdesk.approvals({}, { authData: A.headCoach });
      const row = inbox.rows.find((r) => r.id === approvalId)!;
      expect(row.title).toMatch(/^Coach clash · /);
      expect(row.summary).toBe("Cancel it");
      expect(row.requestedByName).toBe("Another branch");
      expect(JSON.stringify(row)).not.toContain("Sam");
      expect(JSON.stringify(row)).not.toContain("Marina Head");
      expect(row.can.decide).toBe(true);
    });

    it("an assistant coach and tenant B see nothing", async () => {
      expect(await code(frontdesk.approvals({}, { authData: A.coach }))).toBe("permission_denied");
      const b = await frontdesk.approvals({}, { authData: B.headCoach });
      expect(b.rows.map((r) => r.id)).not.toContain(approvalId);
      expect(
        await code(
          frontdesk.decideApprovals(
            { idempotencyKey: idem(), approvalIds: [approvalId], approve: true },
            { authData: B.owner },
          ),
        ),
      ).toBe("ok");
      // B's attempt failed per row: A's session is untouched.
      const info = await scheduling.sessionInfo({ eventId: clashSession }, { authData: A.owner });
      expect(info.event.status).toBe("scheduled");
    });

    it("a head coach of another team in that branch can't decline it; the session's head coach decides (CTO 28 Nov)", async () => {
      const u12Head = authAs({
        tenantID: A.tenantId,
        grants: [grant("head_coach", A.u12.path)],
        name: "U12 Head",
      });
      const seen = await frontdesk.approvals({}, { authData: u12Head });
      expect(seen.rows.find((r) => r.id === approvalId)?.can.decide).toBe(false);
      const declined = await frontdesk.decideApprovals(
        { idempotencyKey: idem(), approvalIds: [approvalId], approve: false, note: "Keep ours" },
        { authData: u12Head },
      );
      expect(declined.ok).toEqual([]);
      expect(declined.failed.map((f) => f.id)).toEqual([approvalId]);
      // Still pending: the head coach of the session's own team may decide it.
      const still = await frontdesk.approvals({}, { authData: A.headCoach });
      expect(still.rows.find((r) => r.id === approvalId)?.can.decide).toBe(true);
    });

    it("a branch-scoped admin or owner of the requesting branch can't decline the other branch's clash; the root declines (CTO 28 Nov)", async () => {
      for (const role of ["admin", "owner"]) {
        const branchOnly = authAs({
          tenantID: A.tenantId,
          grants: [grant(role, marinaPath)],
          name: `Marina ${role}`,
        });
        const seen = await frontdesk.approvals({}, { authData: branchOnly });
        expect(seen.rows.find((r) => r.id === approvalId)?.can.decide ?? false).toBe(false);
        const declined = await frontdesk.decideApprovals(
          { idempotencyKey: idem(), approvalIds: [approvalId], approve: false, note: "Keep ours" },
          { authData: branchOnly },
        );
        expect(declined.ok).toEqual([]);
        expect(declined.failed.map((f) => f.id)).toEqual([approvalId]);
      }
      // Still pending for the root, which decides it.
      const still = await frontdesk.approvals({}, { authData: A.owner });
      expect(still.rows.find((r) => r.id === approvalId)?.can.decide).toBe(true);
      // A second clash from the same branch: the admin at the academy's root declines it.
      const second = (
        await frontdesk.raiseApprovalRequest(
          {
            idempotencyKey: idem(),
            kind: "schedule_conflict",
            reason,
            eventId: await oneOff(A, 5, "18:00"),
            scopePath: marinaTeamPath,
            resolution: "cancel",
          },
          { authData: marinaCoach },
        )
      ).id;
      const rootAdmin = authAs({
        tenantID: A.tenantId,
        grants: [grant("admin", A.rootPath)],
        name: "Root Admin",
      });
      const rootDecline = await frontdesk.decideApprovals(
        { idempotencyKey: idem(), approvalIds: [second], approve: false, note: "Keep ours" },
        { authData: rootAdmin },
      );
      expect(rootDecline.ok).toEqual([second]);
    });

    it("the requester can't decide it; approving cancels the earlier session", async () => {
      const mine = await frontdesk.decideApprovals(
        { idempotencyKey: idem(), approvalIds: [approvalId], approve: true },
        { authData: marinaCoach },
      );
      expect(mine.ok).toEqual([]);
      const r = await frontdesk.decideApprovals(
        { idempotencyKey: idem(), approvalIds: [approvalId], approve: true },
        { authData: A.owner },
      );
      expect(r.ok).toEqual([approvalId]);
      const info = await scheduling.sessionInfo({ eventId: clashSession }, { authData: A.owner });
      expect(info.event.status).toBe("cancelled");
    });

    it("a clash inside one branch is not escalated", async () => {
      expect(
        await code(
          frontdesk.raiseApprovalRequest(
            {
              idempotencyKey: idem(),
              kind: "schedule_conflict",
              reason,
              eventId: await oneOff(A, 4, "18:00"),
              scopePath: A.u12.path,
              resolution: "cancel",
            },
            { authData: A.owner },
          ),
        ),
      ).toBe("invalid_argument");
    });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const em = (await getOrm()).em.fork();
    await expect(em.find(VisitorRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(VenueRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
