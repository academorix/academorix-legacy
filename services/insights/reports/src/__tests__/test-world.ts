import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { iam, identity, reports, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * Test world for reports' `encore test` suites (never called by service code): an academy
 * with two branches and three teams, athletes, confirmed registers over the last weeks,
 * invoices + payments and CRM leads — all fed through the same ingest / sync endpoints the
 * owners' events use. Grants are real iam grants, because digests re-check recipients there.
 */

export const DAY = 86_400_000;
export const ago = (d: number) => new Date(Date.now() - d * DAY);
export const isoDay = (d: number) => ago(d).toISOString().slice(0, 10);

export interface ReportsWorld {
  tenantId: string;
  branch1: { id: string; path: string };
  branch2: { id: string; path: string };
  u10: { id: string; athletes: string[] };
  u12: { id: string; athletes: string[] };
  marina: { id: string; athletes: string[] };
  owner: AuthData;
  finance: AuthData;
  branchManager: AuthData;
  coach: AuthData;
  guardian: AuthData;
  payerUserId: string;
  /** Invoice ids by number (INV-1 … INV-4). */
  invoiceIds: Record<string, string>;
}

export const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

export async function reportsWorld(label = "rpt"): Promise<ReportsWorld> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const tenantId = t.tenantId;
  const ownerId = newPublicId("user");
  const owner = authAs({
    tenantID: tenantId,
    grants: [grant("owner", t.rootPath)],
    userID: ownerId,
    name: "Reem Owner",
  });
  const node = (type: string, parentId: string, name: string) =>
    tenancy.saveScopeNode({ idempotencyKey: idem(), type, parentId, name }, { authData: owner });
  const b1 = await node("branch", t.rootScopeId, "Downtown");
  const b2 = await node("branch", t.rootScopeId, "Marina");
  await reports.syncSettings({ tenantId, timeZone: "Asia/Dubai", currency: "AED" });

  // Real grants (digest recipients are re-checked in iam).
  const give = async (role: string, scopeId: string, name: string, email: string) => {
    const userId = newPublicId("user");
    await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId },
      { authData: owner },
    );
    await reports.syncPerson({ tenantId, userId, name, email });
    return userId;
  };
  await identity.addMembership({ userId: ownerId, tenantId, personas: [], requireVerified: false });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: ownerId, role: "owner", scopeId: t.rootScopeId },
    { authData: owner },
  );
  await reports.syncPerson({
    tenantId,
    userId: ownerId,
    name: "Reem Owner",
    email: "reem@example.com",
  });
  const financeId = await give("finance", t.rootScopeId, "Farah Finance", "farah@example.com");
  const bmId = await give("branch_manager", b1.id, "Yara Manager", "yara@example.com");

  const team = async (name: string, branch: typeof b1, n: number, capacity: number) => {
    const s = await node("team", branch.id, name);
    const id: string = toPublicId("team", fromPublicId("scope", s.id));
    await reports.syncTeam({
      tenantId,
      team: {
        id,
        scopePath: s.path,
        name,
        sportKey: "football",
        branchScopeId: branch.id,
        branchName: branch.name,
        capacity,
        coaches: [
          { id: `stf_${name.replace(/\s/g, "")}`, name: `Coach ${name}`, title: "head_coach" },
        ],
        status: "active",
      },
    });
    const athletes: string[] = [];
    for (let i = 0; i < n; i++) {
      const athleteId = newPublicId("athlete");
      await reports.syncAthlete({
        tenantId,
        id: athleteId,
        name: `${name} Kid${i}`,
        photoUrl: null,
      });
      await reports.ingestEnrollment({
        version: 1,
        dedupeKey: idem(),
        tenantId,
        scopePath: s.path,
        kind: "started",
        enrollmentId: newPublicId("enrollment"),
        athleteId,
        teamId: id,
        seasonId: "sea_x",
        sportKey: "football",
        on: isoDay(120),
        endReason: null,
        transferId: null,
        occurredAt: new Date().toISOString(),
      });
      athletes.push(athleteId);
    }
    return { id, path: s.path, athletes };
  };
  const u10 = await team("U10 Boys", b1, 4, 10);
  const u12 = await team("U12 Girls", b1, 2, 2);
  const marina = await team("U10 Marina", b2, 3, 12);

  // Weekly sessions over the last 8 weeks, registers confirmed.
  for (const tm of [u10, u12, marina])
    for (let w = 8; w >= 1; w--) {
      const eventId = newPublicId("event");
      const startsAt = ago(w * 7);
      await reports.syncSession({
        tenantId,
        eventId,
        teamId: tm.id,
        title: "Training",
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString(),
        status: "completed",
        venue: "Sports Park · Pitch 1",
        homeAway: null,
      });
      await reports.syncRegister({
        tenantId,
        eventId,
        confirmed: true,
        marks: tm.athletes.map((athleteId, i) => ({
          athleteId,
          // U10 kid 0 stops coming in the last 4 weeks (a drop-out risk).
          status:
            tm === u10 && i === 0 && w <= 4 ? "absent" : i === 1 && w === 2 ? "late" : "present",
          rsvp: tm === u10 && i === 0 && w <= 4 ? "confirmed" : null,
        })),
      });
    }

  // Money: an issued invoice paid, one overdue 40 days, one not yet due.
  const payerUserId = newPublicId("user");
  await reports.syncPerson({
    tenantId,
    userId: payerUserId,
    name: "Mona Payer",
    email: "mona@example.com",
  });
  const invoice = (
    n: string,
    athleteId: string,
    kind: string,
    atDaysAgo: number,
    dueOn: string,
    total: number,
    due: number,
  ) =>
    reports.ingestInvoice({
      version: 1,
      dedupeKey: `${n}:${kind}`,
      tenantId,
      kind: kind as "issued",
      invoiceId: newInvoiceIds[n]!,
      number: n,
      payerUserId,
      athleteId,
      scopePath: t.rootPath,
      total: { amountMinor: total, currency: "AED" },
      amountDue: { amountMinor: due, currency: "AED" },
      dueOn,
      dayOffset: 0,
      occurredAt: ago(atDaysAgo).toISOString(),
    });
  const newInvoiceIds: Record<string, string> = {
    "INV-1": newPublicId("invoice"),
    "INV-2": newPublicId("invoice"),
    "INV-3": newPublicId("invoice"),
    "INV-4": newPublicId("invoice"),
  };
  await invoice("INV-1", u10.athletes[0]!, "issued", 0, isoDay(-7), 45000, 45000);
  await invoice("INV-1", u10.athletes[0]!, "paid", 0, isoDay(-7), 45000, 0);
  await invoice("INV-2", u10.athletes[1]!, "issued", 60, isoDay(40), 30000, 30000);
  await invoice("INV-2", u10.athletes[1]!, "overdue", 30, isoDay(40), 30000, 30000);
  await invoice("INV-3", u10.athletes[2]!, "issued", 0, isoDay(-7), 20000, 20000);
  await invoice("INV-4", marina.athletes[0]!, "issued", 70, isoDay(70), 10000, 10000);

  // CRM leads (funnel facts only).
  for (const [i, stage] of ["new", "contacted", "trial_booked", "won", "lost"].entries())
    await reports.syncLead({
      tenantId,
      leadId: newPublicId("lead"),
      stage,
      source: i % 2 ? "website" : "referral",
      sportKey: "football",
      branchScopeId: b1.id,
      trialBooked: stage === "trial_booked" || stage === "won",
      registered: stage === "won",
      lostReason: stage === "lost" ? "no_response" : null,
      createdAt: ago(5).toISOString(),
    });

  return {
    tenantId,
    branch1: { id: b1.id, path: b1.path },
    branch2: { id: b2.id, path: b2.path },
    u10,
    u12,
    marina,
    owner,
    finance: authAs({
      tenantID: tenantId,
      grants: [grant("finance", t.rootPath)],
      userID: financeId,
      name: "Farah Finance",
    }),
    branchManager: authAs({
      tenantID: tenantId,
      grants: [grant("branch_manager", b1.path)],
      userID: bmId,
      name: "Yara Manager",
    }),
    coach: authAs({ tenantID: tenantId, grants: [grant("coach", u10.path)], name: "Coach" }),
    guardian: authAs({
      tenantID: tenantId,
      grants: [grant("guardian", t.rootPath)],
      name: "Parent",
    }),
    payerUserId,
    invoiceIds: newInvoiceIds,
  };
}
