import { withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";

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

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        `SELECT (SELECT count(*) FROM staff_assignments)::int + (SELECT count(*) FROM staff_transfers)::int AS n`,
      ),
    );
    expect(rows[0]!.n).toBe(0);
  });
});
