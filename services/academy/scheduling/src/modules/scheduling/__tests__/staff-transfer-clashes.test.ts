import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";

/*
 * ACA-448 (row 2.13, D3 / G.39): before a staff transfer is approved, the moving coach's sessions
 * in the new branch from the effective date on are checked against the sessions they still coach
 * in another branch. A clash refuses the approval with the list; clearing it lets the approval
 * through. Another academy sees none of these sessions (RLS).
 */

const DAY = 86_400_000;
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const at = (days: number, hhmm: string) => `${dateIn(days)}T${hhmm}:00.000Z`;

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return { code: "ok", message: "" };
  } catch (e) {
    const x = e as { code?: string; message?: string };
    return { code: x.code ?? String(e), message: x.message ?? "" };
  }
};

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
let transferId: string;
let clashing: string;

/** A scheduled session the staff member coaches, written straight into the read model. */
async function session(branchScopeId: string, title: string, start: string, end: string) {
  const id = newPublicId("event");
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO events
         (id, tenant_id, scope_id, scope_path, team_id, branch_scope_id, sport_key, kind, status,
          title, starts_at, ends_at, venue, coach_staff_ids, version, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, ?::uuid, 'football', 'training',
               'scheduled', ?, ?::timestamptz, ?::timestamptz, 'Pitch 1', ?::text[], 1, now(), now())`,
      [
        fromPublicId("event", id),
        fromPublicId("tenant", A.tenantId),
        fromPublicId("scope", branchScopeId),
        A.rootPath,
        fromPublicId("team", newPublicId("team")),
        fromPublicId("scope", branchScopeId),
        title,
        start,
        end,
        `{${staffId}}`,
      ],
    ),
  );
  return id;
}

beforeAll(async () => {
  A = await academy("stclash");
  B = await academy("stclashb");
  north = (await branch(A.owner, "North")).scopeId;
  south = (await branch(A.owner, "South")).scopeId;
  const as = { authData: A.owner };
  staffId = (
    await tenancy.saveStaff(
      { userId: null, name: "Rami Clash", title: "Coach", email: "rami@example.test" },
      as,
    )
  ).staffId;
  await tenancy.assignStaff(
    {
      idempotencyKey: idem(),
      staffId,
      branchScopeId: north,
      role: "coach",
      effectiveFrom: "2026-01-01",
    },
    as,
  );
  const v = await tenancy.requestStaffTransfer(
    {
      idempotencyKey: idem(),
      staffId,
      toBranchScopeId: south,
      role: "coach",
      effectiveOn: dateIn(30),
      reason: "New intake",
    },
    as,
  );
  transferId = v.transfers[0]!.id;
  // From the effective date: South's 10:00 overlaps North's 10:30 (a clash); 14:00 is clear.
  await session(south, "South U12 training", at(31, "10:00"), at(31, "11:00"));
  clashing = await session(north, "North U10 training", at(31, "10:30"), at(31, "11:30"));
  await session(north, "North U14 training", at(31, "14:00"), at(31, "15:00"));
  // Before the effective date an overlap is no clash: they still work in North then.
  await session(south, "South trial", at(5, "09:00"), at(5, "10:00"));
  await session(north, "North trial", at(5, "09:00"), at(5, "10:00"));
});

describe("the staff transfer clash check (D3)", () => {
  it("lists each new-branch session that overlaps one they still coach elsewhere", async () => {
    const r = await scheduling.staffTransferClashesFor(
      { staffId, toBranchScopeId: south, effectiveOn: dateIn(30) },
      { authData: A.owner },
    );
    expect(r.total).toBe(1);
    expect(r.clashes[0]).toMatchObject({
      title: "South U12 training",
      otherSessionId: clashing,
      otherTitle: "North U10 training",
    });
  });

  it("refuses the approval with the clash list and keeps the transfer requested", async () => {
    const as = { authData: A.owner };
    const r = await failure(
      tenancy.decideStaffTransfer({ idempotencyKey: idem(), transferId, decision: "approve" }, as),
    );
    expect(r.code).toBe("failed_precondition");
    expect(r.message).toContain("clashes with 1 session");
    expect(r.message).toContain("North U10 training");
    const v = await tenancy.staffAssignments({ staffId }, as);
    expect(v.transfers.find((t) => t.id === transferId)?.status).toBe("requested");
  });

  it("another academy reads none of these sessions", async () => {
    const r = await scheduling.staffTransferClashesFor(
      { staffId, toBranchScopeId: south, effectiveOn: dateIn(30) },
      { authData: B.owner },
    );
    expect(r).toEqual({ clashes: [], total: 0 });
  });

  it("approves once the clashing session is moved off the coach", async () => {
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE events SET status = 'cancelled' WHERE id = ?::uuid`, [
        fromPublicId("event", clashing),
      ]),
    );
    const v = await tenancy.decideStaffTransfer(
      { idempotencyKey: idem(), transferId, decision: "approve" },
      { authData: A.owner },
    );
    expect(v.transfers.find((t) => t.id === transferId)?.status).toBe("approved");
  });
});
