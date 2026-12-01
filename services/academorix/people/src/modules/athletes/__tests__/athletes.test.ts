import { newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD, toIsoDate } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import { authAs } from "#lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { AthleteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  draft,
  idem,
  letters,
  linkFamily,
  untilSafetyKnowsGuardian,
  type TestWorld,
} from "../../../__tests__/testing";
import { timelineOf, type Bundle } from "../services/views.service";

/*
 * Port of the retired fixture adapter's athletes tests to the Encore service: reads (console +
 * mobile), authorization per role, lifecycle, transfers, guardian guards, the create flow,
 * eligibility preview, idempotency, bulk + CSV import. Relationship-based access (guardian,
 * coach, self) is resolved from people's own rows; staff access from iam grants.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );
const day = (n: number) => toIsoDate(new Date(Date.now() + n * 86_400_000));
const TODAY = day(0);

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("ath");
});

// Staff-typed guardians claim their invite (spec 052) so their links are active, as in use.
const create = async (
  over: Record<string, unknown> = {},
  as = W.frontDesk,
  teamId: string | null = W.teams.u10.id,
) => {
  const r = await people.createAthlete(draft(teamId, over) as never, { authData: as });
  for (const g of r.guardians) await W.claim(g.userId);
  return r;
};

describe("athlete reads (console)", () => {
  it("rows carry sport, branch, eligibility, document alerts and guardians", async () => {
    const r = await create({
      documents: [
        { type: "passport", number: "A1234 1937", issuedOn: "2024-01-10", expiresOn: day(18) },
        { type: "medical_form", issuedOn: day(-30), expiresOn: day(300) },
      ],
    });
    const page = await people.listAthletes({ q: r.athlete.lastName }, { authData: W.owner });
    const row = page.items.find((x) => x.athlete.id === r.athlete.id)!;
    expect(row.sports).toEqual(["football"]);
    expect(row.branches).toEqual([{ scopeId: W.branch.id, name: "Downtown" }]);
    expect(row.documentAlerts).toEqual({ expiring: 1, expired: 0, missing: 0 });
    // Documents expiring + medical clearance not recorded yet → action needed.
    expect(row.eligibility).toBe("action_needed");
    expect(row.guardians.map((g) => [g.name, g.isPrimary])).toEqual([["Mona Nasser", true]]);
    expect(row.athlete.medicalNotes).toBeNull();
  });

  it("filters by status, sport, branch, eligibility and document alerts; pages with a cursor", async () => {
    const swim = await create({}, W.frontDesk, W.teams.swim.id);
    const marina = await create({}, W.frontDesk, W.teams.u10b.id);
    const expired = await create({
      documents: [{ type: "passport", issuedOn: "2019-01-10", expiresOn: day(-3) }],
    });
    const all = await people.listAthletes({}, { authData: W.owner });
    const bySport = await people.listAthletes({ sportKey: "swimming" }, { authData: W.owner });
    expect(bySport.items.map((x) => x.athlete.id)).toEqual([swim.athlete.id]);
    const byBranch = await people.listAthletes(
      { branchScopeId: W.branch2.id },
      { authData: W.owner },
    );
    expect(byBranch.items.map((x) => x.athlete.id)).toEqual([marina.athlete.id]);
    const exp = await people.listAthletes({ documentAlert: "expired" }, { authData: W.owner });
    expect(exp.items.map((x) => x.athlete.id)).toContain(expired.athlete.id);
    const inel = await people.listAthletes({ eligibility: "ineligible" }, { authData: W.owner });
    expect(inel.items.map((x) => x.athlete.id)).toContain(expired.athlete.id);
    expect(inel.items.length).toBeLessThan(all.items.length);

    const p1 = await people.listAthletes({ limit: 2 }, { authData: W.owner });
    expect(p1.items).toHaveLength(2);
    expect(p1.total).toBe(all.total);
    let seen = p1.items.length;
    let cursor = p1.nextCursor;
    while (cursor) {
      const p = await people.listAthletes({ limit: 2, cursor }, { authData: W.owner });
      seen += p.items.length;
      cursor = p.nextCursor;
    }
    expect(seen).toBe(all.total);
    expect(await code(people.listAthletes({ limit: 500 }, { authData: W.owner }))).toBe(
      "invalid_argument",
    );
    expect(await code(people.listAthletes({ cursor: "nope" }, { authData: W.owner }))).toBe(
      "invalid_argument",
    );
  });

  // Ported from the retired fixture adapter's client tests ("filters athletes by name, team and membership").
  it("filters by name, team and membership status", async () => {
    const swim = await create({}, W.frontDesk, W.teams.swim.id);
    const named = await people.listAthletes(
      { q: swim.athlete.lastName.toLowerCase() },
      { authData: W.owner },
    );
    expect(named.items.map((x) => x.athlete.id)).toEqual([swim.athlete.id]);
    const byTeam = await people.listAthletes({ teamId: W.teams.swim.id }, { authData: W.owner });
    expect(byTeam.items.map((x) => x.athlete.id)).toContain(swim.athlete.id);
    expect(byTeam.items.every((x) => x.teams.some((t) => t.id === W.teams.swim.id))).toBe(true);
    // A new athlete has no membership yet, so a membership filter leaves them out.
    expect(named.items[0]!.membershipStatus).toBeNull();
    const pastDue = await people.listAthletes({ membership: "past_due" }, { authData: W.owner });
    expect(pastDue.items.every((x) => x.membershipStatus === "past_due")).toBe(true);
    expect(pastDue.items.map((x) => x.athlete.id)).not.toContain(swim.athlete.id);
  });

  it("returns the full profile: guardians, masked documents, enrollments, timeline, eligibility", async () => {
    const r = await create();
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(d.guardians.map((g) => [g.user.firstName, g.order, g.isPrimary])).toEqual([
      ["Mona", 1, true],
    ]);
    const passport = d.documents.find((x) => x.type === "passport")!;
    expect(passport.numberMasked).toBe("•••• 0123");
    expect(passport).not.toHaveProperty("number");
    expect(d.enrollments.map((e) => [e.team.name, e.endReason, e.branchName])).toEqual([
      ["U10 Boys", null, "Downtown"],
    ]);
    expect(d.timeline.map((t) => t.kind)).toEqual(["joined"]);
    // age pass · documents fail (no medical form) · medical clearance unknown (warn)
    expect(d.eligibility.placements[0]!.result.checks.map((x) => x.state)).toEqual([
      "pass",
      "fail",
      "warn",
    ]);
    expect(d.can).toMatchObject({
      edit: true,
      changeStatus: true,
      decideTransfers: true,
      overrideAge: true,
    });
    expect(d.statusActions.map((s) => s.action)).toEqual(["suspend", "archive"]);
    expect(await code(people.getAthlete({ id: "ath_nope" }, { authData: W.owner }))).toBe(
      "invalid_argument",
    );
  });
});

describe("athlete reads (mobile)", () => {
  it("coaches see documents and eligibility read-only; others' athletes are not found", async () => {
    const mine = await create();
    const p = await people.athleteProfile({ id: mine.athlete.id }, { authData: W.coach });
    expect(p.viewer).toBe("coach");
    // The avatar is the athlete's and their guardians' to choose (AGENTS.md PII table), never a coach's.
    expect(p.can).toEqual({
      editConsents: false,
      editPreferences: false,
      addDocument: false,
      editAvatar: false,
    });
    expect(p.documents.every((d) => !d.canEdit)).toBe(true);
    expect(
      p.documents.every((d) => d.numberMasked === null || d.numberMasked.startsWith("••••")),
    ).toBe(true);
    expect(
      (await people.athleteTimeline({ id: mine.athlete.id }, { authData: W.coach })).entries.map(
        (t) => t.kind,
      ),
    ).toEqual(["joined"]);
    const other = await create({}, W.frontDesk, W.teams.swim.id);
    expect(await code(people.athleteProfile({ id: other.athlete.id }, { authData: W.coach }))).toBe(
      "not_found",
    );
  });

  // Walkthrough 2026-11-11 (X15): an athlete with their own login holds no stored role grant
  // (nothing issues one), so the login itself must reach their own record — and only it.
  it("an athlete with their own login reads their own profile, never another athlete's", async () => {
    const born15 = `${new Date().getUTCFullYear() - 15}-01-01`;
    const teen = (lastName: string) =>
      create(
        { athlete: { firstName: "Zain", lastName, dateOfBirth: born15, gender: "male" } },
        W.frontDesk,
        W.teams.swim.id,
      );
    const own = await teen(`Rahman${letters()}`);
    const other = await teen(`Saleh${letters()}`);
    const userId = newPublicId("user");
    await people.linkAthleteLogin({ athleteId: own.athlete.id, userId }, { authData: W.owner });
    const asZain = authAs({ tenantID: W.tenantId, userID: userId, grants: [], name: "Zain" });

    const p = await people.athleteProfile({ id: own.athlete.id }, { authData: asZain });
    expect(p.viewer).toBe("self");
    expect(p.athlete.id).toBe(own.athlete.id);
    expect(p.can).toMatchObject({ editConsents: false, editPreferences: false, editAvatar: true });
    expect(await code(people.athleteTimeline({ id: own.athlete.id }, { authData: asZain }))).toBe(
      "ok",
    );

    expect(await code(people.athleteProfile({ id: other.athlete.id }, { authData: asZain }))).toBe(
      "not_found",
    );
    expect(await code(people.athleteTimeline({ id: other.athlete.id }, { authData: asZain }))).toBe(
      "not_found",
    );
  });

  it("guardians edit consents and preferences and add documents; consents resolve to the latest decision", async () => {
    const r = await create();
    const mona = r.guardians[0]!.userId;
    const second = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: {
          firstName: "Khalid",
          lastName: "Nasser",
          email: `khalid.${idem()}@example.com`,
        },
        relationship: "father",
      },
      { authData: W.frontDesk },
    );
    const khalid = second.userId;
    const asMona = W.guardianAuth(mona, "Mona Nasser");
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: asMona });
    expect(p.viewer).toBe("guardian");
    expect(p.can).toEqual({
      editConsents: true,
      editPreferences: true,
      addDocument: true,
      editAvatar: true,
    });
    // ACA-2584 (CTO ruling, FIG-88): this test used to have the desk record Khalid's transport
    // decision on his behalf; staff can no longer record a guardian's consent, so nobody has
    // decided transport yet and the desk's attempt is refused.
    expect(p.consents.transport).toMatchObject({ granted: false, by: null });
    expect(
      await code(
        people.upsertGuardianLink(
          {
            idempotencyKey: idem(),
            athleteId: r.athlete.id,
            guardian: { userId: khalid },
            relationship: "father",
            consents: { transport: false },
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    // The Consent Centre checks Mona is the child's guardian itself: wait until it knows her.
    await untilSafetyKnowsGuardian(r.athlete.id, asMona);
    await people.setConsents(
      { idempotencyKey: idem(), athleteId: r.athlete.id, consents: { transport: true } },
      { authData: asMona },
    );
    const after = await people.athleteProfile({ id: r.athlete.id }, { authData: asMona });
    // The guardian's own decision, kept by the Consent Centre (the one store) and mirrored here.
    expect(after.consents.transport).toMatchObject({
      granted: true,
      by: mona,
      byName: "Mona Nasser",
      basis: "person",
    });
    // Someone else's decision on your own child: denied.
    expect(
      await code(
        people.setConsents(
          {
            idempotencyKey: idem(),
            athleteId: r.athlete.id,
            consents: { photo: false },
            guardianUserId: khalid,
          },
          { authData: asMona },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("the family overview lists every guardian across all children, you first", async () => {
    const a = await create();
    const mona = a.guardians[0]!.userId;
    const b = await create(
      { guardians: [{ userId: mona, relationship: "mother" }] },
      W.frontDesk,
      W.teams.swim.id,
    );
    const f = await people.family({ authData: W.guardianAuth(mona) });
    expect(f.children.map((c) => c.athlete.id).sort()).toEqual([a.athlete.id, b.athlete.id].sort());
    expect(f.guardians.map((g) => [g.user.firstName, g.isYou, g.children.length])).toEqual([
      ["Mona", true, 2],
    ]);
  });
});

describe("authorization per role", () => {
  it("owner and front desk create; coach, guardian and athlete can't", async () => {
    expect(await code(create({}, W.owner))).toBe("ok");
    expect(await code(create({}, W.frontDesk))).toBe("ok");
    const r = await create();
    const guardian = W.guardianAuth(r.guardians[0]!.userId);
    for (const who of [W.coach, guardian]) {
      expect(await code(create({}, who))).toBe("permission_denied");
      // The coach console opens the athletes on the coach's own teams (U10 here); a guardian
      // has no console at all (coach-scope.test.ts covers the other teams: not_found).
      expect(await code(people.getAthlete({ id: r.athlete.id }, { authData: who }))).toBe(
        who === W.coach ? "ok" : "permission_denied",
      );
      expect(
        await code(
          people.enrollAthlete(
            { idempotencyKey: idem(), athleteId: r.athlete.id, teamId: W.teams.swim.id },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
    }
  });

  it("status changes and transfer approval need owner / admin / branch manager", async () => {
    const r = await create();
    expect(
      await code(
        people.setAthleteStatus(
          { idempotencyKey: idem(), id: r.athlete.id, action: "suspend", reason: "x" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: TODAY,
        reason: "Closer to home",
      },
      { authData: W.frontDesk },
    );
    expect(t).toMatchObject({
      status: "requested",
      canDecide: false,
      requestedByName: "Hessa Desk",
    });
    expect(
      await code(
        people.decideTransfer(
          { idempotencyKey: idem(), transferId: t.id, decision: "approve" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.verifyDocument(
          { idempotencyKey: idem(), documentId: r.documents[0]!.id },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("ok");
  });

  it("guardians act only on their own children and their own records", async () => {
    const mine = await create();
    const other = await create();
    const g = W.guardianAuth(mine.guardians[0]!.userId, "Mona Nasser");
    // Another family's child: not found (no existence leak).
    expect(
      await code(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: other.athlete.id, consents: { photo: true } },
          { authData: g },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        people.addDocument(
          { idempotencyKey: idem(), athleteId: other.athlete.id, type: "birth_certificate" },
          { authData: g },
        ),
      ),
    ).toBe("not_found");
    expect(await code(people.athleteTimeline({ id: other.athlete.id }, { authData: g }))).toBe(
      "not_found",
    );
    // No status or transfer powers.
    expect(
      await code(
        people.setAthleteStatus(
          { idempotencyKey: idem(), id: mine.athlete.id, action: "suspend", reason: "x" },
          { authData: g },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.requestTransfer(
          {
            idempotencyKey: idem(),
            enrollmentId: mine.enrollment!.id,
            toTeamId: W.teams.u10b.id,
            effectiveOn: TODAY,
            reason: "x",
          },
          { authData: g },
        ),
      ),
    ).toBe("permission_denied");
    // Add a record, edit it while unverified, then it locks once the front desk verifies it.
    const doc = await people.addDocument(
      {
        idempotencyKey: idem(),
        athleteId: mine.athlete.id,
        type: "birth_certificate",
        number: "BC 12345",
      },
      { authData: g },
    );
    expect(doc).toMatchObject({
      verifiedAt: null,
      canEdit: true,
      uploadedByName: "Mona Nasser",
      numberMasked: "•••• 2345",
    });
    expect(
      await code(
        people.updateDocument(
          { idempotencyKey: idem(), documentId: doc.id, number: "BC 12346" },
          { authData: g },
        ),
      ),
    ).toBe("ok");
    expect(
      await code(
        people.verifyDocument({ idempotencyKey: idem(), documentId: doc.id }, { authData: g }),
      ),
    ).toBe("permission_denied");
    await people.verifyDocument(
      { idempotencyKey: idem(), documentId: doc.id },
      { authData: W.frontDesk },
    );
    expect(
      await code(
        people.updateDocument(
          { idempotencyKey: idem(), documentId: doc.id, number: "BC 99999" },
          { authData: g },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("staff return a document for a new copy; editing puts it back in the queue", async () => {
    const r = await create();
    const d = r.documents[0]!;
    expect(
      await code(
        people.rejectDocument(
          { idempotencyKey: idem(), documentId: d.id, reason: " " },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    const rej = await people.rejectDocument(
      { idempotencyKey: idem(), documentId: d.id, reason: "Blurry scan" },
      { authData: W.frontDesk },
    );
    expect(rej.rejection).toMatchObject({ reason: "Blurry scan", rejectedBy: W.frontDesk.userID });
    const edited = await people.updateDocument(
      { idempotencyKey: idem(), documentId: d.id, expiresOn: day(900) },
      { authData: W.frontDesk },
    );
    expect(edited.rejection).toBeNull();
    expect(edited.verifiedAt).toBeNull();
  });

  it("staff archive a document (out of eligibility, kept in the record) and delete it", async () => {
    const r = await create();
    const d = r.documents[0]!;
    const g = W.guardianAuth(r.guardians[0]!.userId);
    // Archiving is staff only.
    expect(
      await code(
        people.archiveDocument(
          { idempotencyKey: idem(), documentId: d.id, archived: true },
          { authData: g },
        ),
      ),
    ).toBe("permission_denied");
    const arch = await people.archiveDocument(
      { idempotencyKey: idem(), documentId: d.id, archived: true },
      { authData: W.frontDesk },
    );
    expect(arch.archivedAt).not.toBeNull();
    const kept = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(kept.documents.find((x) => x.id === d.id)?.archivedAt).not.toBeNull();
    const back = await people.archiveDocument(
      { idempotencyKey: idem(), documentId: d.id, archived: false },
      { authData: W.frontDesk },
    );
    expect(back.archivedAt).toBeNull();
    // Delete: gone for good; a stranger can't.
    expect(
      await code(
        people.deleteDocument({ idempotencyKey: idem(), documentId: d.id }, { authData: W.coach }),
      ),
    ).not.toBe("ok");
    await people.deleteDocument(
      { idempotencyKey: idem(), documentId: d.id },
      { authData: W.frontDesk },
    );
    const after = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(after.documents.some((x) => x.id === d.id)).toBe(false);
  });

  it("coaches can read but not change consents; preferences are validated", async () => {
    const r = await create();
    expect(
      await code(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: r.athlete.id, consents: { photo: false } },
          { authData: W.coach },
        ),
      ),
    ).toBe("permission_denied");
    const g = W.guardianAuth(r.guardians[0]!.userId);
    expect(
      await code(
        people.setGuardianPreferences(
          {
            idempotencyKey: idem(),
            athleteId: r.athlete.id,
            communication: { channels: ["sms"], language: "ar" },
          },
          { authData: g },
        ),
      ),
    ).toBe("ok");
    expect(
      await code(
        people.setGuardianPreferences(
          {
            idempotencyKey: idem(),
            athleteId: r.athlete.id,
            communication: { channels: [], language: "ar" },
          },
          { authData: g },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("lifecycle transitions", () => {
  it("suspend → reactivate, with reasons and history", async () => {
    const r = await create();
    const id = r.athlete.id;
    const set = (action: string, reason?: string) =>
      people.setAthleteStatus(
        { idempotencyKey: idem(), id, action, reason },
        { authData: W.owner },
      );
    expect(await code(set("suspend"))).toBe("failed_precondition");
    expect(await code(set("reactivate"))).toBe("failed_precondition");
    await set("suspend", "Kit misuse");
    expect(
      (await people.getAthlete({ id }, { authData: W.owner })).statusActions.map((s) => s.action),
    ).toEqual(["reactivate", "archive"]);
    expect((await set("reactivate")).status).toBe("active");
    const d = await people.getAthlete({ id }, { authData: W.owner });
    expect(d.lastStatusChange).toMatchObject({ action: "reactivate", byName: "Reem Owner" });
    expect(
      d.timeline
        .filter((t) => t.kind === "status")
        .map((t) => t.title)
        .sort(),
    ).toEqual(["Reactivated", "Suspended"]);
  });

  it("archive ends active enrollments and hides the athlete; blocked by an open transfer", async () => {
    const r = await create();
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "archive", reason: "Moved abroad" },
      { authData: W.owner },
    );
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(d.enrollments.every((e) => e.endedOn !== null)).toBe(true);
    expect(d.enrollments[0]!.endReason).toBe("archived");
    expect(
      (await people.listAthletes({}, { authData: W.owner })).items.some(
        (x) => x.athlete.id === r.athlete.id,
      ),
    ).toBe(false);
    expect(
      (await people.listAthletes({ status: "archived" }, { authData: W.owner })).items.map(
        (x) => x.athlete.id,
      ),
    ).toContain(r.athlete.id);
    expect(
      await code(
        people.enrollAthlete(
          { idempotencyKey: idem(), athleteId: r.athlete.id, teamId: W.teams.swim.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");

    const z = await create();
    await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: z.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: day(10),
        reason: "Move",
      },
      { authData: W.owner },
    );
    expect(
      await code(
        people.setAthleteStatus(
          { idempotencyKey: idem(), id: z.athlete.id, action: "archive", reason: "x" },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const zd = await people.getAthlete({ id: z.athlete.id }, { authData: W.owner });
    expect(zd.statusActions.find((s) => s.action === "archive")!.blockedReason).toMatch(
      /open transfer/,
    );
  });
});

describe("transfers", () => {
  it("request → approve → complete closes the old enrollment and opens the new one", async () => {
    const r = await create({ enrollment: { teamId: W.teams.u10.id, jerseyNumber: 7 } });
    const enrollmentId = r.enrollment!.id;
    const u12 = await W.addTeam({ name: `U10 Reds ${letters(4)}`, capacity: 20 });
    const preview = await people.transferPreview(
      { enrollmentId, toTeamId: u12.id, effectiveOn: TODAY },
      { authData: W.frontDesk },
    );
    expect(preview).toMatchObject({
      kind: "team",
      blockedReason: null,
      canRequest: true,
      carryOver: { attributes: true },
    });
    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId,
        toTeamId: u12.id,
        effectiveOn: TODAY,
        reason: "Coach recommendation",
      },
      { authData: W.frontDesk },
    );
    expect(
      await code(
        people.requestTransfer(
          {
            idempotencyKey: idem(),
            enrollmentId,
            toTeamId: u12.id,
            effectiveOn: TODAY,
            reason: "Again",
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        people.completeTransfer(
          { idempotencyKey: idem(), transferId: t.id },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.endEnrollment(
          { idempotencyKey: idem(), enrollmentId, reason: "left" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        people.completeTransfer(
          { idempotencyKey: idem(), transferId: t.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const open = await people.listTransfers({ status: "open" }, { authData: W.frontDesk });
    expect(open.transfers.map((x) => x.id)).toContain(t.id);
    const approved = await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "approve" },
      { authData: W.owner },
    );
    expect(approved).toMatchObject({
      status: "approved",
      canComplete: true,
      decidedByName: "Reem Owner",
    });
    const done = await people.completeTransfer(
      { idempotencyKey: idem(), transferId: t.id },
      { authData: W.owner },
    );
    expect(done.status).toBe("completed");
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    const old = d.enrollments.find((e) => e.id === enrollmentId)!;
    expect(old).toMatchObject({ endedOn: TODAY, endReason: "transfer", transferId: t.id });
    const opened = d.enrollments.find((e) => e.id === done.toEnrollmentId)!;
    expect(opened).toMatchObject({
      teamId: u12.id,
      endedOn: null,
      startedOn: TODAY,
      transferId: t.id,
      squadRole: "player",
      jerseyNumber: null,
    });
    expect(d.timeline[0]).toMatchObject({ kind: "transferred" });
    // The ended enrollment leaves the profile's active list for its season history.
    const profile = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(profile.enrollments.map((e) => e.id)).not.toContain(enrollmentId);
    expect(profile.pastEnrollments).toEqual([
      expect.objectContaining({ id: enrollmentId, endedOn: TODAY, seasonName: expect.any(String) }),
    ]);
    expect(
      await code(
        people.completeTransfer(
          { idempotencyKey: idem(), transferId: t.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("future-dated transfers wait; rejects need a note; branch moves leave skill data behind; other sports refused", async () => {
    const z = await create();
    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: z.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: day(14),
        reason: "Moving",
      },
      { authData: W.owner },
    );
    await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "approve" },
      { authData: W.owner },
    );
    expect(
      await code(
        people.completeTransfer(
          { idempotencyKey: idem(), transferId: t.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const zv = (await people.listTransfers({ athleteId: z.athlete.id }, { authData: W.owner }))
      .transfers[0]!;
    expect(zv).toMatchObject({
      kind: "branch",
      carryOver: { attributes: false },
      completeBlockedReason: expect.stringMatching(/Takes effect/),
    });

    const y = await create();
    const t2 = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: y.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: TODAY,
        reason: "x",
      },
      { authData: W.owner },
    );
    expect(
      await code(
        people.decideTransfer(
          { idempotencyKey: idem(), transferId: t2.id, decision: "reject" },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const rej = await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t2.id, decision: "reject", note: "Not ready yet" },
      { authData: W.owner },
    );
    expect(rej).toMatchObject({ status: "rejected", decisionNote: "Not ready yet" });
    expect(
      await code(
        people.decideTransfer(
          { idempotencyKey: idem(), transferId: t2.id, decision: "approve" },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        people.requestTransfer(
          {
            idempotencyKey: idem(),
            enrollmentId: y.enrollment!.id,
            toTeamId: W.teams.swim.id,
            effectiveOn: TODAY,
            reason: "x",
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("billing names: the claimed guardian", () => {
  it("is null while the file's guardian has not accepted the invite, the guardian once they have, and never a payer on the athlete", async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const mona = r.guardians[0]!.userId;
    const names = async () =>
      (
        await people.billingNames(
          { athleteIds: [r.athlete.id], userIds: [] },
          { authData: W.owner },
        )
      ).athletes[0]!;
    const before = await names();
    expect(before.primaryGuardianUserId).toBe(mona);
    expect(before.claimedGuardianUserId).toBeNull(); // opening balances stay refused: "no payer yet"
    expect(before.payerUserId).toBeNull(); // the import and the create flow without a membership set no payer
    await W.claim(mona);
    const after = await names();
    expect(after.claimedGuardianUserId).toBe(mona);
    expect(after.payerUserId).toBeNull(); // the payer is still free to be chosen later
  });
});

describe("guardian guards", () => {
  it("won't remove the last guardian of a minor or the membership payer", async () => {
    const r = await create({ membership: { planId: "pln_" + "0".repeat(26), payer: 0 } });
    const mona = r.guardians[0]!.userId;
    expect(r.guardians[0]!.isPayer).toBe(true);
    const k = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: { firstName: "Khalid", lastName: "Nasser", email: `k.${idem()}@example.com` },
        relationship: "father",
      },
      { authData: W.owner },
    );
    const remove = (userId: string) =>
      people.removeGuardianLink(
        { idempotencyKey: idem(), athleteId: r.athlete.id, userId },
        { authData: W.owner },
      );
    expect(await code(remove(mona))).toBe("failed_precondition"); // the payer
    expect(await code(remove(k.userId))).toBe("ok");
    const solo = await create();
    expect(
      await code(
        people.removeGuardianLink(
          { idempotencyKey: idem(), athleteId: solo.athlete.id, userId: solo.guardians[0]!.userId },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition"); // last guardian of a minor
    expect(
      (await people.getAthlete({ id: r.athlete.id }, { authData: W.owner })).guardians.map(
        (g) => g.userId,
      ),
    ).toEqual([mona]);
  });

  it("links a new guardian by email, makes them primary and renumbers", async () => {
    const r = await create();
    const email = `mariam.${idem()}@example.com`;
    const g = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: { firstName: "Mariam", lastName: "Nasser", email },
        relationship: "guardian",
        isPrimary: true,
        canPickUp: false,
        custodyNote: "Grandmother — emergencies only",
      },
      { authData: W.owner },
    );
    expect(g).toMatchObject({ isPrimary: true, order: 1, canPickUp: false });
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(d.guardians.map((x) => [x.user.firstName, x.order, x.isPrimary])).toEqual([
      ["Mariam", 1, true],
      ["Mona", 2, false],
    ]);
    // A staff-typed address gets in once its invite is claimed (spec 052).
    expect(
      (await people.family({ authData: W.guardianAuth(g.userId) })).children.map(
        (c) => c.athlete.id,
      ),
    ).toEqual([]);
    await W.claim(g.userId);
    const f = await people.family({ authData: W.guardianAuth(g.userId) });
    expect(f.children.map((c) => c.athlete.id)).toEqual([r.athlete.id]);
    // The family never sees custody notes.
    const p = await people.athleteProfile(
      { id: r.athlete.id },
      { authData: W.guardianAuth(g.userId) },
    );
    expect(p.guardians.every((x) => x.custodyNote === null)).toBe(true);
  });
});

// Review of X15: what an athlete's own login (`self`) gets back, and when it stops working.
describe("athlete's own login (self)", () => {
  // Its own academy: these tests place many athletes on the swim squad (capacity 20).
  let S: TestWorld;
  beforeAll(async () => {
    S = await buildTestWorld("ownlogin");
  });
  const createS = async (
    over: Record<string, unknown> = {},
    as = S.frontDesk,
    teamId: string | null = S.teams.u10.id,
  ) => {
    const r = await people.createAthlete(draft(teamId, over) as never, { authData: as });
    for (const g of r.guardians) await S.claim(g.userId);
    return r;
  };
  const bornAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
  /**
   * An athlete on the swim squad (so eligibility has a placement) with a medical note, an expired
   * medical form, a claimed guardian holding a custody note and pickup rights, and an own login.
   */
  const withLogin = async (years: number) => {
    const r = await createS(
      {
        athlete: {
          firstName: "Maya",
          lastName: `Khoury${letters()}`,
          dateOfBirth: bornAgo(years),
          gender: "female",
          medicalNotes: "Asthma: inhaler in bag",
        },
        guardians: [
          {
            firstName: "Mona",
            lastName: "Nasser",
            email: `mona.${idem()}@example.com`,
            phone: "+971 50 111 2222",
            relationship: "mother",
            // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
            communication: { channels: ["whatsapp", "email"], language: "ar" },
            custodyNote: "Collect only by the mother; the father has no access",
            canPickUp: true,
          },
        ],
        documents: [
          { type: "passport", number: "N5550123", issuedOn: "2024-01-10", expiresOn: "2029-01-09" },
          { type: "medical_form", issuedOn: day(-400), expiresOn: day(-30) },
        ],
      },
      S.frontDesk,
      S.teams.swim.id,
    );
    const userId = newPublicId("user");
    await people.linkAthleteLogin({ athleteId: r.athlete.id, userId }, { authData: S.owner });
    const self = authAs({ tenantID: S.tenantId, userID: userId, grants: [], name: "Maya" });
    return { r, userId, self };
  };

  afterEach(() => vi.restoreAllMocks());

  it("a minor gets no medical notes, an adult does", async () => {
    const minor = await withLogin(15);
    const adult = await withLogin(19);
    const pm = await people.athleteProfile({ id: minor.r.athlete.id }, { authData: minor.self });
    const pa = await people.athleteProfile({ id: adult.r.athlete.id }, { authData: adult.self });
    expect([pm.viewer, pm.athlete.medicalNotes]).toEqual(["self", null]);
    expect([pa.viewer, pa.athlete.medicalNotes]).toEqual(["self", "Asthma: inhaler in bag"]);
  });

  // R6 (ACA-2584, CTO ruling FIG-88): from 18 the athlete decides every consent in their own
  // Consent Centre and `setConsents` refuses their guardian, so the profile must not offer the
  // guardian switches the server refuses. Under 18 the guardian still decides.
  it("R6: a guardian of an adult athlete reads the consents but can't edit them; a child's guardian can", async () => {
    const guardianView = async (years: number) => {
      const { r } = await withLogin(years);
      const g = r.guardians[0];
      if (!g) throw new Error("expected a guardian");
      return people.athleteProfile({ id: r.athlete.id }, { authData: S.guardianAuth(g.userId) });
    };
    const ofAdult = await guardianView(19);
    expect(ofAdult.viewer).toBe("guardian");
    expect(ofAdult.age).toBe(19);
    expect(ofAdult.can).toMatchObject({ editConsents: false, editPreferences: true });
    // The consents are still there to read.
    expect(Object.keys(ofAdult.consents)).toEqual(expect.arrayContaining(["photo", "transport"]));
    const ofChild = await guardianView(17);
    expect(ofChild.can).toMatchObject({ editConsents: true, editPreferences: true });
    // The server agrees: the guardian of the adult can't record a decision there either.
    const grown = (await withLogin(19)).r;
    const g = grown.guardians[0];
    if (!g) throw new Error("expected a guardian");
    const asGuardian = S.guardianAuth(g.userId);
    await untilSafetyKnowsGuardian(grown.athlete.id, asGuardian);
    expect(
      await code(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: grown.athlete.id, consents: { photo: true } },
          { authData: asGuardian },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("guardians are active links reduced to name, relationship and primary; no documents", async () => {
    const { r, self } = await withLogin(15);
    // A second guardian typed by staff stays pending_claim: the athlete doesn't see it.
    await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: { firstName: "Karim", lastName: "Khoury", email: `karim.${idem()}@example.com` },
        relationship: "father",
      },
      { authData: S.frontDesk },
    );
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: self });
    expect(p.guardians).toHaveLength(1);
    // The fixture really holds what is withheld.
    const staffView = await people.athleteProfile({ id: r.athlete.id }, { authData: S.owner });
    expect(staffView.guardians[0]).toMatchObject({
      custodyNote: "Collect only by the mother; the father has no access",
      canPickUp: true,
    });
    expect(p.guardians[0]).toMatchObject({
      relationship: "mother",
      isPrimary: true,
      user: { firstName: "Mona", lastName: "Nasser", phone: null, email: "" },
      consents: {},
      consentLog: {},
      communication: { channels: [], language: "" },
      custodyNote: null,
      canPickUp: false,
      isPayer: false,
      linkStatus: "active",
    });
    expect(JSON.stringify(p)).not.toContain("Collect only by the mother");
    expect(p.documents).toEqual([]);
    expect(p.documentAlerts).toEqual({ expiring: 0, expired: 0 });
    // The same record through a guardian still carries the full view.
    const full = await people.athleteProfile(
      { id: r.athlete.id },
      { authData: S.guardianAuth(r.guardians[0]!.userId) },
    );
    expect(full.documents.length).toBeGreaterThan(0);
    expect(full.guardians[0]!.user.email).not.toBe("");
    expect(full.guardians[0]!.custodyNote).toBeNull();
    // Staff keep every guardian link, contact details and the consent log, unchanged.
    const staff = await people.athleteProfile({ id: r.athlete.id }, { authData: S.owner });
    expect(staff.viewer).toBe("staff");
    expect(staff.guardians).toHaveLength(2);
    expect(staff.guardians.map((g) => g.user.email).every((e) => e !== "")).toBe(true);
    expect(staff.guardians[0]!.communication.channels.length).toBeGreaterThan(0);
    expect(Object.keys(staff.guardians[0]!.consentLog).length).toBeGreaterThan(0);
    // Medical notes are not part of "staff": athletes.view (and the owner's "*") never reach them.
    expect(staff.athlete.medicalNotes).toBeNull();
    expect(staff.documents.length).toBeGreaterThan(0);
  });

  it("consents show what stands, never who decided or when; status reasons stay off the timeline", async () => {
    const { r, self } = await withLogin(17);
    // ACA-2584 (CTO ruling, FIG-88): staff no longer record consents at creation, so nothing has
    // been decided yet. The guardian decides one (at 17 the guardian still decides) so there is a
    // decider for staff to see and for the athlete's own view to hide.
    const g = r.guardians[0];
    if (!g) throw new Error("expected a guardian");
    const asGuardian = S.guardianAuth(g.userId);
    await untilSafetyKnowsGuardian(r.athlete.id, asGuardian);
    await people.setConsents(
      { idempotencyKey: idem(), athleteId: r.athlete.id, consents: { photo: true } },
      { authData: asGuardian },
    );
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: self });
    for (const c of Object.values(p.consents))
      expect([c.by, c.at, c.byName]).toEqual([null, null, null]);
    const staff = await people.athleteProfile({ id: r.athlete.id }, { authData: S.owner });
    expect(Object.fromEntries(Object.entries(p.consents).map(([k, c]) => [k, c.granted]))).toEqual(
      Object.fromEntries(Object.entries(staff.consents).map(([k, c]) => [k, c.granted])),
    );
    expect(Object.values(staff.consents).some((c) => c.by !== null)).toBe(true);
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "suspend", reason: "Private reason" },
      { authData: S.owner },
    );
    const mine = await people.athleteTimeline({ id: r.athlete.id }, { authData: self });
    const status = mine.entries.filter((e) => e.kind === "status");
    expect(status.length).toBeGreaterThan(0);
    expect(JSON.stringify(mine.entries)).not.toContain("Private reason");
    const theirs = await people.athleteTimeline({ id: r.athlete.id }, { authData: S.owner });
    expect(JSON.stringify(theirs.entries)).toContain("Private reason");
  });

  it("refuses the athlete's writes to their own record", async () => {
    const { r, self } = await withLogin(16);
    expect(
      await code(
        people.updateAthlete(
          { idempotencyKey: idem(), id: r.athlete.id, patch: { firstName: "Mia" } },
          { authData: self },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.setAthleteStatus(
          { idempotencyKey: idem(), id: r.athlete.id, action: "suspend", reason: "x" },
          { authData: self },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: r.athlete.id, consents: { photo: false } },
          { authData: self },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("is not found for an unlinked login and from another academy", async () => {
    const { r, userId } = await withLogin(16);
    const stranger = authAs({ tenantID: S.tenantId, userID: newPublicId("user"), grants: [] });
    expect(await code(people.athleteProfile({ id: r.athlete.id }, { authData: stranger }))).toBe(
      "not_found",
    );
    const other = await buildTestWorld("athx");
    const elsewhere = authAs({ tenantID: other.tenantId, userID: userId, grants: [] });
    expect(await code(people.athleteProfile({ id: r.athlete.id }, { authData: elsewhere }))).toBe(
      "not_found",
    );
  });

  it("eligibility carries no document information, and a minor no medical word", async () => {
    const minor = await withLogin(15);
    const adult = await withLogin(19);
    const minorClearances: unknown[] = [];
    for (const [who, isAdult] of [
      [minor, false],
      [adult, true],
    ] as const) {
      // The fixture has a placement whose documents check is failing for the staff view.
      const staff = await people.athleteProfile({ id: who.r.athlete.id }, { authData: S.owner });
      expect(staff.eligibility.placements.length).toBeGreaterThan(0);
      const staffChecks = staff.eligibility.placements.flatMap((p) => p.result.checks);
      expect(staffChecks.some((c) => c.key === "documents" && c.state !== "pass")).toBe(true);
      expect(staff.eligibility.placements[0]!.result.requirements.length).toBeGreaterThan(0);

      const p = await people.athleteProfile({ id: who.r.athlete.id }, { authData: who.self });
      expect(p.eligibility.placements.length).toBeGreaterThan(0);
      for (const pl of p.eligibility.placements) {
        expect(pl.result.requirements).toEqual([]);
        expect(pl.result.checks.some((c) => c.key === "documents")).toBe(false);
        expect(pl.result.checks.some((c) => c.key === "medical")).toBe(isAdult);
      }
      const text = JSON.stringify(p.eligibility);
      for (const d of staff.documents) expect(text).not.toContain(d.id);
      expect(text).not.toMatch(/passport|medical form|expired|missing/i);
      if (!isAdult) minorClearances.push(p.eligibility.medicalClearance);
    }
    expect(minorClearances).toEqual(["unknown"]);
  });

  it("a status or transfer reason never reaches the athlete's timeline", () => {
    const at = new Date("2026-01-05T10:00:00Z");
    const b = {
      enrollments: [],
      teams: new Map(),
      transfers: [
        {
          id: "trf_x",
          athleteId: "ath_x",
          kind: "team",
          status: "completed",
          effectiveOn: "2026-01-06",
          reason: "Parents separated: keep apart from the father",
          requestedAt: at,
          toEnrollmentId: null,
          fromTeamId: "a",
          toTeamId: "b",
        },
        {
          id: "trf_y",
          athleteId: "ath_x",
          kind: "team",
          status: "requested",
          effectiveOn: "2026-02-06",
          reason: "Private pending reason",
          requestedAt: at,
          toEnrollmentId: null,
          fromTeamId: "a",
          toTeamId: "b",
        },
      ],
      statusChanges: [
        {
          athleteId: "ath_x",
          toStatus: "suspended",
          action: "suspend",
          reason: "Private status",
          at,
        },
      ],
    } as unknown as Bundle;
    const mine = JSON.stringify(timelineOf(b, "ath_x", { withoutReasons: true }));
    for (const w of ["Parents separated", "Private pending reason", "Private status"])
      expect(mine).not.toContain(w);
    expect(
      timelineOf(b, "ath_x", { withoutReasons: true }).find((e) => e.kind === "status")?.detail,
    ).toBeNull();
    const full = JSON.stringify(timelineOf(b, "ath_x"));
    for (const w of ["Parents separated", "Private pending reason", "Private status"])
      expect(full).toContain(w);
  });

  it("athlete medical notes reach medical staff and the family only (ACA-2208), and a read is logged", async () => {
    const r = await createS({
      athlete: {
        firstName: "Rashid",
        lastName: `Notes${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "male",
        medicalNotes: "Severe nut allergy: two pens in the bag",
      },
    });
    const id = r.athlete.id;
    const NOTE = "Severe nut allergy: two pens in the bag";
    const viewed = vi.spyOn(auditRecorded, "publish");
    const notesIn = async (as: typeof S.owner) => ({
      detail: (await people.getAthlete({ id }, { authData: as })).athlete.medicalNotes,
      profile: (await people.athleteProfile({ id }, { authData: as })).athlete.medicalNotes,
    });
    // Everyone who reads the athlete without medical.profile.read: no notes, on either page.
    for (const [role, as] of [
      ["front desk", S.frontDesk],
      ["finance", S.finance],
      ["branch manager", S.branchManager],
      ["admin", S.admin],
      ["owner", S.owner],
    ] as const) {
      expect([role, await notesIn(as)]).toEqual([role, { detail: null, profile: null }]);
    }
    expect(JSON.stringify(viewed.mock.calls)).not.toContain("record.viewed");
    // A coach of the team (on duty or not: the on-duty window belongs to the medical card, never
    // to this free text) reads status words, not the notes.
    const coach = await people.athleteProfile({ id }, { authData: S.coach });
    expect([coach.viewer, coach.athlete.medicalNotes]).toEqual(["coach", null]);
    expect(
      (await people.getAthlete({ id }, { authData: S.coach })).athlete.medicalNotes,
    ).toBeNull();
    // Writing as the desk does not echo the stored notes back.
    const edited = await people.updateAthlete(
      {
        idempotencyKey: idem(),
        id,
        patch: { firstName: "Rashed" },
        expectedVersion: r.athlete.version,
      } as never,
      { authData: S.frontDesk },
    );
    expect(edited.medicalNotes).toBeNull();
    // The create answer withholds them from the desk too.
    expect(r.athlete.medicalNotes).toBeNull();
    expect(
      (
        await people.setAthleteStatus(
          { idempotencyKey: idem(), id, action: "suspend", reason: "Kit misuse" },
          { authData: S.owner },
        )
      ).medicalNotes,
    ).toBeNull();
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id, action: "reactivate" },
      { authData: S.owner },
    );
    // Naming the notes needs the card's edit permission: the desk (which cannot read them) cannot
    // overwrite them, and neither can the owner; a caller holding both can.
    for (const as of [S.frontDesk, S.owner, S.admin])
      expect(
        await code(
          people.updateAthlete(
            { idempotencyKey: idem(), id, patch: { medicalNotes: "Replaced" } } as never,
            { authData: as },
          ),
        ),
      ).toBe("permission_denied");
    const NEW_NOTE = "Updated: carries two pens and an inhaler";
    const changed = await people.updateAthlete(
      { idempotencyKey: idem(), id, patch: { medicalNotes: NEW_NOTE } } as never,
      { authData: S.medicalEditor },
    );
    expect(changed.medicalNotes).toBe(NEW_NOTE);
    // The audit of that change says the field changed, never the text, old or new.
    const auditText = JSON.stringify(viewed.mock.calls);
    expect(auditText).toContain("medicalNotes");
    expect(auditText).not.toContain(NEW_NOTE);
    expect(auditText).not.toContain(NOTE);
    viewed.mockClear();
    // Medical staff and the child's guardian read them; every staff read is logged, on the detail
    // and on the mobile profile alike, and reaches the family's access log.
    expect(await notesIn(S.medical)).toEqual({ detail: NEW_NOTE, profile: NEW_NOTE });
    const logged = viewed.mock.calls.filter((c) =>
      JSON.stringify(c[0]).includes("record.viewed"),
    ).length;
    expect(logged).toBe(2);
    const guardian = S.guardianAuth(r.guardians[0]!.userId);
    const family = await people.athleteProfile({ id }, { authData: guardian });
    expect([family.viewer, family.athlete.medicalNotes]).toEqual(["guardian", NEW_NOTE]);
    // The family's own read is not a staff read: no further log line.
    expect(
      viewed.mock.calls.filter((c) => JSON.stringify(c[0]).includes("record.viewed")).length,
    ).toBe(logged);
  });

  it("a staff member who is also the child's guardian keeps the notes of their own child (ACA-2208)", async () => {
    const NOTE = "Asthma: blue inhaler in the kit bag";
    const mine = await createS({
      athlete: {
        firstName: "Layla",
        lastName: `Own${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "female",
        medicalNotes: NOTE,
      },
    });
    const other = await createS({
      athlete: {
        firstName: "Omar",
        lastName: `Other${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "male",
        medicalNotes: NOTE,
      },
    });
    // The desk and the owner are parents of Layla only.
    await linkFamily(S.tenantId, S.frontDesk.userID, [mine.athlete.id]);
    await linkFamily(S.tenantId, S.owner.userID, [mine.athlete.id]);
    for (const as of [S.frontDesk, S.owner]) {
      const detail = await people.getAthlete({ id: mine.athlete.id }, { authData: as });
      const profile = await people.athleteProfile({ id: mine.athlete.id }, { authData: as });
      expect([detail.athlete.medicalNotes, profile.athlete.medicalNotes]).toEqual([NOTE, NOTE]);
      // Another child at the same academy stays withheld from the same person.
      const o = await people.getAthlete({ id: other.athlete.id }, { authData: as });
      const op = await people.athleteProfile({ id: other.athlete.id }, { authData: as });
      expect([o.athlete.medicalNotes, op.athlete.medicalNotes]).toEqual([null, null]);
    }
    // The desk's write answers keep the parent's own child's notes too.
    const edited = await people.updateAthlete(
      {
        idempotencyKey: idem(),
        id: mine.athlete.id,
        patch: { firstName: "Laila" },
        expectedVersion: mine.athlete.version,
      } as never,
      { authData: S.frontDesk },
    );
    expect(edited.medicalNotes).toBe(NOTE);
  });

  it("a coach's view of a child is unchanged: custody note, contacts, documents, no medical notes", async () => {
    const r = await createS({
      guardians: [
        {
          firstName: "Mona",
          lastName: "Nasser",
          email: `mona.${idem()}@example.com`,
          relationship: "mother",
          custodyNote: "Mother only",
          canPickUp: true,
        },
      ],
      athlete: {
        firstName: "Tariq",
        lastName: `Coach${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "male",
        medicalNotes: "Peanut allergy",
      },
    });
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: S.coach });
    expect(p.viewer).toBe("coach");
    expect(p.athlete.medicalNotes).toBeNull();
    expect(p.guardians[0]).toMatchObject({ custodyNote: "Mother only", canPickUp: true });
    expect(p.guardians[0]!.user.email).toContain("@example.com");
    expect(p.documents.length).toBeGreaterThan(0);
    expect(p.eligibility.placements[0]!.result.requirements.length).toBeGreaterThan(0);
  });

  it("a guardian who is also an athlete gets the guardian view of the child and the self view of themself", async () => {
    const child = await createS();
    const parent = child.guardians[0]!.userId;
    const adult = await createS(
      {
        athlete: {
          firstName: "Omar",
          lastName: `Both${letters()}`,
          dateOfBirth: bornAgo(20),
          gender: "male",
          medicalNotes: "Own note",
        },
      },
      S.frontDesk,
      S.teams.swim.id,
    );
    await people.linkAthleteLogin(
      { athleteId: adult.athlete.id, userId: parent },
      { authData: S.owner },
    );
    const as = S.guardianAuth(parent);
    const mine = await people.athleteProfile({ id: adult.athlete.id }, { authData: as });
    expect(mine.viewer).toBe("self");
    expect(mine.documents).toEqual([]);
    expect(mine.athlete.medicalNotes).toBe("Own note");
    const kid = await people.athleteProfile({ id: child.athlete.id }, { authData: as });
    expect(kid.viewer).toBe("guardian");
    expect(kid.documents.length).toBeGreaterThan(0);
    expect(kid.guardians[0]!.custodyNote).toBeNull();
  });

  const setStatusRaw = async (athleteId: string, status: string) => {
    await withTenant(await getOrm(), { ...S.owner, tenantID: S.tenantId } as never, (em) =>
      em.nativeUpdate(AthleteRow, { id: athleteId as never }, { status } as never),
    );
  };

  it("the legacy `left` status loses self access like archived, and people's relationships say so", async () => {
    const { r, self } = await withLogin(17);
    expect((await people.relationships({ authData: self })).athleteId).toBe(r.athlete.id);
    await setStatusRaw(r.athlete.id, "left");
    expect(await code(people.athleteProfile({ id: r.athlete.id }, { authData: self }))).toBe(
      "not_found",
    );
    expect((await people.relationships({ authData: self })).athleteId).toBeNull();
  });

  it("relationships are null for an archived athlete's login", async () => {
    const { r, self } = await withLogin(17);
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "archive", reason: "Moved away" },
      { authData: S.owner },
    );
    expect((await people.relationships({ authData: self })).athleteId).toBeNull();
  });

  it("an archived athlete loses self access", async () => {
    const { r, self } = await withLogin(17);
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "archive", reason: "Moved away" },
      { authData: S.owner },
    );
    expect(await code(people.athleteProfile({ id: r.athlete.id }, { authData: self }))).toBe(
      "not_found",
    );
    expect(await code(people.athleteTimeline({ id: r.athlete.id }, { authData: self }))).toBe(
      "not_found",
    );
  });

  it("an athlete cannot read another athlete", async () => {
    const a = await withLogin(17);
    const b = await withLogin(18);
    expect(await code(people.athleteProfile({ id: b.r.athlete.id }, { authData: a.self }))).toBe(
      "not_found",
    );
    expect(await code(people.athleteTimeline({ id: b.r.athlete.id }, { authData: a.self }))).toBe(
      "not_found",
    );
  });

  it("unlinking refuses another academy and a reason that is free text", async () => {
    const { r } = await withLogin(17);
    const elsewhere = await buildTestWorld("athy");
    expect(
      await code(
        people.unlinkAthleteLogin({ athleteId: r.athlete.id }, { authData: elsewhere.owner }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        people.unlinkAthleteLogin(
          { athleteId: r.athlete.id, reason: "Maya's father asked" as never },
          { authData: S.owner },
        ),
      ),
    ).toBe("invalid_argument");
    // Still linked: neither attempt changed anything.
    expect(
      await people
        .linkAthleteLogin(
          { athleteId: r.athlete.id, userId: newPublicId("user") },
          { authData: S.owner },
        )
        .catch((e: { code?: string }) => e.code),
    ).toBe("already_exists");
  });

  it("unlinking needs athletes.edit, takes self access away and is audited", async () => {
    const { r, userId, self } = await withLogin(17);
    expect(
      await code(people.unlinkAthleteLogin({ athleteId: r.athlete.id }, { authData: S.coach })),
    ).toBe("permission_denied");
    const publish = vi.spyOn(auditRecorded, "publish");
    expect(
      await people.unlinkAthleteLogin(
        { athleteId: r.athlete.id, reason: "wrong_account" },
        { authData: S.owner },
      ),
    ).toEqual({ unlinked: true });
    const audits = publish.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "athlete_login.unlinked");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      target: { type: "athlete", id: r.athlete.id },
      changes: [{ field: "userId", before: userId, after: null }],
      reason: "wrong_account",
      idempotencyKey: `athlete-login-unlinked:${r.athlete.id}:${userId}`,
    });
    expect(await code(people.athleteProfile({ id: r.athlete.id }, { authData: self }))).toBe(
      "not_found",
    );
    expect(await code(people.athleteTimeline({ id: r.athlete.id }, { authData: self }))).toBe(
      "not_found",
    );
    // Ids only: no name or note of the athlete or the guardian reaches the audit message.
    const text = JSON.stringify(audits[0]);
    for (const word of ["Maya", "Khoury", "Mona", "Nasser", "Asthma"])
      expect(text).not.toContain(word);
    expect(
      await people.unlinkAthleteLogin({ athleteId: r.athlete.id }, { authData: S.owner }),
    ).toEqual({ unlinked: false });
  });
});

describe("create flow", () => {
  it("creates athlete + guardians + documents + enrollment atomically and asks for the membership", async () => {
    const r = await create({
      enrollment: { teamId: W.teams.u10.id, jerseyNumber: 44 },
      membership: { planId: "pln_" + "1".repeat(26), payer: 0 },
    });
    expect(r.athlete).toMatchObject({ firstName: "Tariq", status: "active" });
    expect(r.guardians[0]).toMatchObject({
      isPrimary: true,
      order: 1,
      // ACA-2584 (CTO ruling, FIG-88): the create flow used to record the desk's consent ticks as
      // the guardian's; staff can't any more, so the new guardian has decided nothing yet.
      consents: { photo: false, medical: false, transport: false },
      isPayer: true,
    });
    expect(r.guardians[0]!.communication).toEqual({
      channels: ["whatsapp", "email"],
      language: "ar",
    });
    expect(r.documents[0]).toMatchObject({
      type: "passport",
      numberMasked: "•••• 0123",
      verifiedAt: null,
    });
    expect(r.enrollment).toMatchObject({
      teamId: W.teams.u10.id,
      jerseyNumber: 44,
      startedOn: TODAY,
    });
    // Commerce creates the membership + first invoice from `athlete-registered`.
    expect(r).toMatchObject({ membership: null, invoice: null, membershipRequested: true });
    const f = await people.family({ authData: W.guardianAuth(r.guardians[0]!.userId) });
    expect(f.children[0]).toMatchObject({ isPayer: true, athlete: { firstName: "Tariq" } });
  });

  it("validates with field details, and refuses duplicates and full or wrong-age teams before writing", async () => {
    const before = (await people.listAthletes({ status: "all" }, { authData: W.owner })).total;
    const e = await create({
      guardians: [{ firstName: "M", lastName: "N", email: "nope", relationship: "mother" }],
    }).catch((x: { code: string; details: { fields: { field: string }[] } }) => x);
    expect((e as { code: string }).code).toBe("invalid_argument");
    expect(
      (e as { details: { fields: { field: string }[] } }).details.fields
        .map((d) => d.field)
        .filter((f) => f !== ERROR_CODE_FIELD),
    ).toEqual(["guardians.0.email"]);
    const first = await create();
    const { firstName, lastName, dateOfBirth, gender } = first.athlete;
    expect(await code(create({ athlete: { firstName, lastName, dateOfBirth, gender } }))).toBe(
      "failed_precondition",
    );
    expect(await code(create({ enrollment: { teamId: W.teams.u10.id, jerseyNumber: 44 } }))).toBe(
      "failed_precondition",
    );
    const full = await W.addTeam({ name: `Full ${letters(4)}`, capacity: 0 });
    expect(await code(create({ enrollment: { teamId: full.id } }))).toBe("failed_precondition");
    const tooOld = {
      athlete: {
        firstName: "Big",
        lastName: `Kid${letters(4)}`,
        dateOfBirth: "2014-01-01",
        gender: "male",
      },
    };
    expect(await code(create(tooOld))).toBe("failed_precondition");
    expect((await people.listAthletes({ status: "all" }, { authData: W.owner })).total).toBe(
      before + 1,
    );
    // Owner may enroll outside the age group (playing up); front desk may not.
    expect(await code(create({ ...tooOld, ageOverride: true }, W.owner))).toBe("ok");
    expect(
      await code(
        create({
          athlete: {
            firstName: "Old",
            lastName: `Er${letters(4)}`,
            dateOfBirth: "2014-02-02",
            gender: "male",
          },
          ageOverride: true,
        }),
      ),
    ).toBe("permission_denied");
  });

  it("previews eligibility for the enrollment step", async () => {
    const ok = await people.eligibilityPreview(
      {
        teamId: W.teams.u10.id,
        dateOfBirth: "2017-03-02",
        documents: [{ type: "passport", expiresOn: "2030-01-01" }],
      },
      { authData: W.owner },
    );
    expect(ok.team).toMatchObject({ name: "U10 Boys", seasonName: "2026/27", capacity: 200 });
    expect(ok.ageGroupForDob).toBe("U10");
    expect(ok.result.checks.map((x) => x.state)).toEqual(["pass", "fail", "warn"]);
    expect(ok.enrollmentBlockedReason).toBeNull();
    const old = await people.eligibilityPreview(
      { teamId: W.teams.u10.id, dateOfBirth: "2014-01-01" },
      { authData: W.owner },
    );
    expect(old.enrollmentBlockedReason).toMatch(/outside U10/);
    expect(old.canOverrideAge).toBe(true);
    const r = await create();
    const existing = await people.eligibilityPreview(
      { teamId: W.teams.u10.id, athleteId: r.athlete.id },
      { authData: W.owner },
    );
    expect(existing.enrollmentBlockedReason).toMatch(/already on U10 Boys/);
    expect(
      await code(people.eligibilityPreview({ teamId: W.teams.u10.id }, { authData: W.owner })),
    ).toBe("invalid_argument");
    expect(
      (
        await people.eligibilityPreview(
          { teamId: W.teams.u10.id, dateOfBirth: "2014-01-01" },
          { authData: W.frontDesk },
        )
      ).canOverrideAge,
    ).toBe(false);
  });

  it("replays an idempotent create instead of creating twice", async () => {
    const body = draft(W.teams.swim.id);
    const a = await people.createAthlete(body as never, { authData: W.owner });
    const b = await people.createAthlete(body as never, { authData: W.owner });
    expect(b.athlete.id).toBe(a.athlete.id);
    expect(
      await code(
        people.createAthlete({ ...body, idempotencyKey: idem() } as never, { authData: W.owner }),
      ),
    ).toBe("failed_precondition");
  });
});

describe("bulk + import", () => {
  it("dry-runs without writing, then commits the valid rows", async () => {
    const sfx = letters(5);
    const dup = await create();
    const csv = [
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
      `Rami,Farouk${sfx},2017-06-01,male,Dina,dina.${sfx}@example.com,U10 Boys,40`,
      `Old,Timer${sfx},2012-01-01,male,Jad,jad.${sfx}@example.com,U10 Boys,`,
      `${dup.athlete.firstName},${dup.athlete.lastName},${dup.athlete.dateOfBirth},male,Sara,sara.${sfx}@example.com,,`,
      `Lara,Costa${sfx},2015-05-05,female,Ruba,ruba.${sfx}@example.com,U12 Girls,`,
    ].join("\n");
    const before = (await people.listAthletes({ status: "all" }, { authData: W.owner })).total;
    const dry = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: W.frontDesk },
    );
    expect(dry.created).toEqual([]);
    expect(dry.report).toMatchObject({ total: 4, valid: 2, invalid: 2 });
    expect(dry.report.rows[1]!.errors[0]!.message).toMatch(/U10 Boys: .*outside U10/);
    expect(dry.report.rows[1]!.errors[0]!.message).toMatch(
      /accepts births from 2016-09-02 to 2018-09-01/,
    );
    expect(dry.report.rows[1]!.errors[0]).toMatchObject({
      code: "import.ageRange",
      params: { team: "U10 Boys", from: "2016-09-02", to: "2018-09-01" },
    });
    expect(dry.report.rows[2]!.errors[0]!.message).toMatch(/already registered/);
    expect((await people.listAthletes({ status: "all" }, { authData: W.owner })).total).toBe(
      before,
    );
    const done = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(done.created).toHaveLength(2);
    const rami = (await people.listAthletes({ q: `Farouk${sfx}` }, { authData: W.owner }))
      .items[0]!;
    expect(rami.teams.map((t) => t.name)).toEqual(["U10 Boys"]);
    expect(rami.guardians[0]).toMatchObject({ email: `dina.${sfx}@example.com`, isPrimary: true });
    expect(
      await code(
        people.importAthletes(
          { idempotencyKey: idem(), csv: "name\nx", dryRun: false },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        people.importAthletes({ idempotencyKey: idem(), csv, dryRun: true }, { authData: W.coach }),
      ),
    ).toBe("permission_denied");
  });

  it("imports every row of a request, each with a guardian and a team (a guardian may repeat)", async () => {
    // Launch blocker: on staging only the first row of a file was created before the request
    // failed. Three rows, three teams' worth of work, one guardian shared by rows 1 and 3.
    const sfx = letters(5);
    const csv = [
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
      `Omar,Haddad${sfx},2017-06-01,male,Dina,dina.${sfx}@example.com,U10 Boys,41`,
      `Lara,Costa${sfx},2015-05-05,female,Ruba,ruba.${sfx}@example.com,U12 Girls,`,
      `Sami,Haddad${sfx},2017-07-07,male,Dina,dina.${sfx}@example.com,U10 Boys,42`,
    ].join("\n");
    const done = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(done.created).toHaveLength(3);
    expect(done.failed).toEqual([]);
    expect(done.incomplete).toEqual([]);
    const found = await people.listAthletes({ q: `Haddad${sfx}` }, { authData: W.owner });
    expect(found.items).toHaveLength(2);
    expect(found.items.every((x) => x.guardians[0]?.email === `dina.${sfx}@example.com`)).toBe(
      true,
    );
    // Running the same file again is safe: every row now reads as a duplicate.
    const again = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(again.created).toEqual([]);
  });

  it("holds the families' invites when asked (backlog J6) and sends them later", async () => {
    const sfx = letters(5);
    const csv = [
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
      `Hadi,Holdon${sfx},2017-06-01,male,Mira,mira.${sfx}@example.com,U10 Boys,`,
    ].join("\n");
    const done = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: false, holdInvites: true },
      { authData: W.frontDesk },
    );
    expect(done.created).toHaveLength(1);
    const state = await people.athleteInvites(
      { athleteId: done.created[0]! },
      { authData: W.frontDesk },
    );
    expect(state.guardians[0]).toMatchObject({ linkStatus: "pending_claim" });
    expect(state.guardians[0]!.invite?.status).toBe("held");
    const sent = await people.sendHeldFamilyInvites(
      { idempotencyKey: idem(), athleteIds: [done.created[0]!] },
      { authData: W.frontDesk },
    );
    expect(sent.sent).toBe(1);
    const after = await people.athleteInvites(
      { athleteId: done.created[0]! },
      { authData: W.frontDesk },
    );
    expect(after.guardians[0]!.invite?.status).toBe("sent");
  });

  it("bulk-updates with per-athlete results", async () => {
    const a = await create();
    const b = await create();
    const s = await create();
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: s.athlete.id, action: "suspend", reason: "x" },
      { authData: W.owner },
    );
    const r = await people.bulkUpdateAthletes(
      {
        idempotencyKey: idem(),
        athleteIds: [a.athlete.id, s.athlete.id, b.athlete.id],
        action: { kind: "status", action: "suspend", reason: "Unpaid registration" },
      },
      { authData: W.owner },
    );
    expect(r.updated).toEqual([a.athlete.id, b.athlete.id]);
    expect(r.failed).toEqual([
      { athleteId: s.athlete.id, reason: expect.stringMatching(/can't be suspended/) },
    ]);
    const swimmer = await create({}, W.frontDesk, W.teams.swim.id);
    const gone = await create({}, W.owner, null);
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: gone.athlete.id, action: "archive", reason: "Left" },
      { authData: W.owner },
    );
    const e = await people.bulkUpdateAthletes(
      {
        idempotencyKey: idem(),
        athleteIds: [a.athlete.id, swimmer.athlete.id, gone.athlete.id],
        action: { kind: "enroll", teamId: W.teams.swim.id },
      },
      { authData: W.owner },
    );
    expect(e.updated).toEqual([a.athlete.id]); // multi-sport: football + swimming
    expect(e.failed.map((f) => f.athleteId)).toEqual([swimmer.athlete.id, gone.athlete.id]);
    expect(e.failed[1]!.reason).toMatch(/archived/);
    expect(e.failed[0]!.reason).toMatch(/already on/);
    expect(
      await code(
        people.bulkUpdateAthletes(
          {
            idempotencyKey: idem(),
            athleteIds: [a.athlete.id],
            action: { kind: "status", action: "suspend", reason: "x" },
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });
});

// From the retired fixture adapter's athletes tests: open transfers on rows and the profile, and the queue.
describe("open transfers on reads", () => {
  it("rows and the profile carry the open transfer; the queue lists only open ones", async () => {
    const r = await create();
    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: day(10),
        reason: "Closer to home",
      },
      { authData: W.frontDesk },
    );
    const row = (
      await people.listAthletes({ q: r.athlete.lastName }, { authData: W.owner })
    ).items.find((x) => x.athlete.id === r.athlete.id)!;
    expect(row.openTransfer).toMatchObject({
      id: t.id,
      status: "requested",
      toTeamName: "U10 Marina",
    });
    const desk = await people.getAthlete({ id: r.athlete.id }, { authData: W.frontDesk });
    expect(desk.transfers[0]).toMatchObject({
      id: t.id,
      kind: "branch",
      status: "requested",
      canDecide: false,
      canComplete: false,
    });
    const owner = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    expect(owner.transfers[0]!.canDecide).toBe(true);

    await people.decideTransfer(
      { idempotencyKey: idem(), transferId: t.id, decision: "reject", note: "Squad is full" },
      { authData: W.owner },
    );
    const open = await people.listTransfers({ status: "open" }, { authData: W.frontDesk });
    expect(open.transfers.map((x) => x.id)).not.toContain(t.id);
    const all = await people.listTransfers({}, { authData: W.frontDesk });
    expect(all.transfers.find((x) => x.id === t.id)?.status).toBe("rejected");
    const after = (
      await people.listAthletes({ q: r.athlete.lastName }, { authData: W.owner })
    ).items.find((x) => x.athlete.id === r.athlete.id)!;
    expect(after.openTransfer).toBeNull();
  });
});
