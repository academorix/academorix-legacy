import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { clearStaff } from "../../../../../../../academorix/care/safety/src/__tests__/testing";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded, type AuditRecordedV1 } from "../../../../../../audit/src/infra/topics";
import { staffTransferCompleted, type StaffTransferCompletedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Staff assignments and transfers (row 2.13): first assignment, transfer request → approve →
 * completion (today-dated completes on approval), rejection needs a note, tenant isolation on
 * both tables (B gets not_found; a query outside withTenant sees zero rows).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const today = () => new Date().toISOString().slice(0, 10);

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, owner };
}

async function branch(owner: ReturnType<typeof authAs>, name: string) {
  const as = { authData: owner };
  const s = await tenancy.adminStructure(as);
  return tenancy.upsertBranch(
    {
      idempotencyKey: idem(),
      organizationScopeId: s.organizations[0]!.organization.scopeId,
      regionId: s.regions[0]!.id,
      name,
      address: "Al Wasl Rd",
      city: "Dubai",
      sports: ["football"],
      capacity: 120,
      facilities: [],
    },
    as,
  );
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
let north: string;
let south: string;
let staffId: string;

beforeAll(async () => {
  A = await academy("sas");
  B = await academy("sasb");
  north = (await branch(A.owner, "North")).scopeId;
  south = (await branch(A.owner, "South")).scopeId;
  staffId = (
    await tenancy.saveStaff(
      { userId: null, name: "Omar Head", title: "Coach", email: "omar@example.test" },
      { authData: A.owner },
    )
  ).staffId;
});

describe("staff assignments", () => {
  it("records a first assignment and refuses a second open one", async () => {
    const as = { authData: A.owner };
    const v = await tenancy.assignStaff(
      {
        idempotencyKey: idem(),
        staffId,
        branchScopeId: north,
        role: "coach",
        effectiveFrom: "2026-01-01",
      },
      as,
    );
    expect(v.current?.branchScopeId).toBe(north);
    expect(v.can.requestTransfer).toBe(true);
    expect(
      await code(
        tenancy.assignStaff(
          {
            idempotencyKey: idem(),
            staffId,
            branchScopeId: south,
            role: "coach",
            effectiveFrom: "2026-02-01",
          },
          as,
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("a rejection needs a note", async () => {
    const as = { authData: A.owner };
    const v = await tenancy.requestStaffTransfer(
      {
        idempotencyKey: idem(),
        staffId,
        toBranchScopeId: south,
        role: "head_coach",
        effectiveOn: today(),
        reason: "Cover",
      },
      as,
    );
    const t = v.transfers[0]!;
    expect(t.status).toBe("requested");
    expect(
      await code(
        tenancy.decideStaffTransfer(
          { idempotencyKey: idem(), transferId: t.id, decision: "reject" },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    const r = await tenancy.decideStaffTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "reject", note: "Not this term" },
      as,
    );
    expect(r.transfers[0]!.status).toBe("rejected");
  });

  it("approving a transfer due today completes it: old closes yesterday, new opens today", async () => {
    const as = { authData: A.owner };
    const v = await tenancy.requestStaffTransfer(
      {
        idempotencyKey: idem(),
        staffId,
        toBranchScopeId: south,
        role: "head_coach",
        effectiveOn: today(),
        reason: "Cover",
      },
      as,
    );
    const r = await tenancy.decideStaffTransfer(
      { idempotencyKey: idem(), transferId: v.transfers[0]!.id, decision: "approve" },
      as,
    );
    expect(r.transfers[0]!.status).toBe("completed");
    expect(r.current).toMatchObject({
      branchScopeId: south,
      role: "head_coach",
      effectiveFrom: today(),
    });
    const closed = r.assignments.find((x) => x.branchScopeId === north)!;
    expect(closed.effectiveTo! < today()).toBe(true);
    expect(r.assignments.filter((x) => x.effectiveTo === null)).toHaveLength(1);
  });

  it("a future-dated approval waits for the sweep", async () => {
    const as = { authData: A.owner };
    const v = await tenancy.requestStaffTransfer(
      {
        idempotencyKey: idem(),
        staffId,
        toBranchScopeId: north,
        role: "coach",
        effectiveOn: "2099-01-01",
        reason: "Back",
      },
      as,
    );
    const r = await tenancy.decideStaffTransfer(
      { idempotencyKey: idem(), transferId: v.transfers[0]!.id, decision: "approve" },
      as,
    );
    expect(r.transfers[0]!.status).toBe("approved");
    expect(r.current?.branchScopeId).toBe(south);
    await tenancy.staffTransferSweep();
    const after = await tenancy.staffAssignments({ staffId }, as);
    expect(after.transfers[0]!.status).toBe("approved");
  });

  it("the approvals inbox lists open and approved transfers the caller may act on", async () => {
    const inbox = await tenancy.staffTransferInbox({ authData: A.owner });
    expect(inbox.requested).toHaveLength(0);
    expect(inbox.approved).toHaveLength(1);
    expect(inbox.approved[0]).toMatchObject({
      staffId,
      staffName: "Omar Head",
      toBranchName: "North",
      status: "approved",
      canDecide: false,
      canCancel: true,
    });
    expect(await tenancy.staffTransferInbox({ authData: B.owner })).toEqual({
      requested: [],
      approved: [],
    });
  });
});

describe("staff assignments isolation", () => {
  it("B gets not_found for A's staff and transfers", async () => {
    const as = { authData: A.owner };
    const transferId = (await tenancy.staffAssignments({ staffId }, as)).transfers[0]!.id;
    const bs = { authData: B.owner };
    expect(await code(tenancy.staffAssignments({ staffId }, bs))).toBe("not_found");
    expect(
      await code(
        tenancy.decideStaffTransfer({ idempotencyKey: idem(), transferId, decision: "cancel" }, bs),
      ),
    ).toBe("not_found");
  });

  it("ACA-448: B can neither see A's transfers in its inbox nor approve or reject them", async () => {
    const as = { authData: A.owner };
    const open = (await tenancy.staffTransferInbox(as)).approved[0]!;
    const bs = { authData: B.owner };
    const inbox = await tenancy.staffTransferInbox(bs);
    expect([...inbox.requested, ...inbox.approved].map((t) => t.id)).not.toContain(open.id);
    for (const decision of ["approve", "reject"] as const)
      expect(
        await code(
          tenancy.decideStaffTransfer(
            { idempotencyKey: idem(), transferId: open.id, decision, note: "Not ours" },
            bs,
          ),
        ),
      ).toBe("not_found");
    const after = await tenancy.staffAssignments({ staffId }, as);
    expect(after.transfers.find((t) => t.id === open.id)?.status).toBe("approved");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        `SELECT (SELECT count(*) FROM staff_assignments)::int + (SELECT count(*) FROM staff_transfers)::int AS n`,
      ),
    );
    expect(rows[0]!.n).toBe(0);
  });
});

describe("a completed transfer re-points the coach (ACA-448)", () => {
  const teamCoaches = async (teamId: string) => {
    const [r] = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ input: { coaches: { staffId: string }[] } }[]>(
        `SELECT input FROM structure_teams WHERE team_id = ?`,
        [fromPublicId("team", teamId)],
      ),
    );
    return r!.input.coaches.map((c) => c.staffId);
  };

  async function mover(name: string) {
    const as = { authData: A.owner };
    const id = (
      await tenancy.saveStaff(
        {
          userId: null,
          name,
          title: "Coach",
          email: `${name.split(" ")[0]!.toLowerCase()}@example.test`,
        },
        as,
      )
    ).staffId;
    await clearStaff([id], as);
    await tenancy.assignStaff(
      {
        idempotencyKey: idem(),
        staffId: id,
        branchScopeId: north,
        role: "coach",
        effectiveFrom: "2026-01-01",
      },
      as,
    );
    const team = async (branchScopeId: string, teamName: string) =>
      (
        await tenancy.upsertTeam(
          {
            idempotencyKey: idem(),
            branchScopeId,
            seasonId: null,
            name: teamName,
            sportKey: "football",
            ageGroup: "U10",
            level: "development",
            capacity: 18,
            coaches: [{ staffId: id, role: "head_coach" }],
          },
          as,
        )
      ).id;
    return {
      id,
      northTeam: await team(north, `${name} North`),
      southTeam: await team(south, `${name} South`),
    };
  }

  it("on approval: off the old branch's team coach lists, still on the new branch's, iam told with ids only", async () => {
    const m = await mover("Sami Move");
    const spy = vi.spyOn(staffTransferCompleted, "publish");
    try {
      const v = await tenancy.requestStaffTransfer(
        {
          idempotencyKey: idem(),
          staffId: m.id,
          toBranchScopeId: south,
          role: "coach",
          effectiveOn: today(),
          reason: "Cover",
        },
        { authData: A.owner },
      );
      const r = await tenancy.decideStaffTransfer(
        { idempotencyKey: idem(), transferId: v.transfers[0]!.id, decision: "approve" },
        { authData: A.owner },
      );
      expect(r.transfers[0]!.status).toBe("completed");
      expect(await teamCoaches(m.northTeam)).not.toContain(m.id);
      expect(await teamCoaches(m.southTeam)).toContain(m.id);
      const sent = spy.mock.calls
        .map(([x]) => x as StaffTransferCompletedV1)
        .filter((x) => x.staffId === m.id);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        tenantId: A.tenantId,
        transferId: v.transfers[0]!.id,
        fromBranch: { scopeId: north },
        toBranch: { scopeId: south },
        userId: null,
      });
      expect(JSON.stringify(sent[0])).not.toContain("Sami");
    } finally {
      spy.mockRestore();
    }
  });

  it("by the sweep: completes, re-points, and audits as the system with ids only", async () => {
    const m = await mover("Hala Sweep");
    const as = { authData: A.owner };
    const v = await tenancy.requestStaffTransfer(
      {
        idempotencyKey: idem(),
        staffId: m.id,
        toBranchScopeId: south,
        role: "coach",
        effectiveOn: "2099-01-01",
        reason: "Next term",
      },
      as,
    );
    const transferId = v.transfers[0]!.id;
    await tenancy.decideStaffTransfer(
      { idempotencyKey: idem(), transferId, decision: "approve" },
      as,
    );
    // The date comes: the approved transfer is due today (as the calendar would make it).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE staff_transfers SET effective_on = ?::date WHERE id = ?::uuid`, [
        today(),
        fromPublicId("staffTransfer", transferId),
      ]),
    );
    await withGlobal(await getOrm(), (em) =>
      em.execute(`UPDATE staff_transfer_schedule SET due_on = ?::date WHERE tenant_id = ?::uuid`, [
        today(),
        fromPublicId("tenant", A.tenantId),
      ]),
    );
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.staffTransferSweep();
      const after = await tenancy.staffAssignments({ staffId: m.id }, as);
      expect(after.transfers[0]!.status).toBe("completed");
      expect(after.current?.branchScopeId).toBe(south);
      expect(await teamCoaches(m.northTeam)).not.toContain(m.id);
      const lines = spy.mock.calls
        .map(([x]) => x as AuditRecordedV1)
        .filter(
          (x) =>
            x.tenantId === A.tenantId &&
            x.action === "staff_transfer.completed" &&
            x.target.id === m.id,
        );
      expect(lines).toHaveLength(1);
      expect(lines[0]!.actor).toMatchObject({ userId: null, role: "system" });
      expect(lines[0]!.target.label).toBeNull();
      expect(lines[0]!.changes.find((c) => c.field === "transferId")?.after).toBe(transferId);
      expect(JSON.stringify(lines[0])).not.toContain("Hala");
    } finally {
      spy.mockRestore();
    }
  });
});
