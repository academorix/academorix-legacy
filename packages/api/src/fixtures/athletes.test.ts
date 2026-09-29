import type { AthleteDraft } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const TODAY = "2026-09-23";
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const owner = () => signedIn("reem@elite.academy");
const frontDesk = () => signedIn("hessa@elite.academy");
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `m2-${++n}`;
/** Signs another account into the same world (same in-memory academy). */
const as = async (c: Awaited<ReturnType<typeof owner>>, email: string) => {
  await c.signIn({ email });
  return c;
};

const draft = (over: Partial<AthleteDraft> = {}): AthleteDraft => ({
  athlete: { firstName: "Tariq", lastName: "Nasser", dateOfBirth: "2017-03-02", gender: "male" },
  guardians: [
    {
      firstName: "Mona",
      lastName: "Nasser",
      email: "mona.nasser@example.com",
      phone: "+971 50 111 2222",
      relationship: "mother",
      consents: { photo: true, medical: true },
      communication: { channels: ["whatsapp", "email"], language: "ar" },
    },
  ],
  documents: [
    { type: "passport", number: "N5550123", issuedOn: "2024-01-10", expiresOn: "2029-01-09" },
  ],
  enrollment: { teamId: "tea_u10", jerseyNumber: 44 },
  membership: { planId: "pln_football_m", payer: 0 },
  ...over,
});

describe("athlete reads (console)", () => {
  it("adds status, sport, branch, eligibility, document alerts and open transfers to rows", async () => {
    const c = await owner();
    const rows = await c.adminAthletes();
    const adam = rows.find((r) => r.athlete.id === "ath_adam")!;
    expect(adam.sports).toEqual(["football"]);
    expect(adam.branches).toEqual([{ scopeId: "scp_downtown", name: "Downtown Sports Park" }]);
    expect(adam.documentAlerts).toEqual({ expiring: 1, expired: 0, missing: 0 });
    expect(adam.eligibility).toBe("action_needed");
    expect(adam.guardians.map((g) => [g.name, g.isPrimary, g.isPayer])).toEqual([
      ["Sara Al Mansoori", true, true],
      ["Khalid Al Mansoori", false, false],
    ]);
    const layla = rows.find((r) => r.athlete.id === "ath_layla")!;
    expect(layla.eligibility).toBe("ineligible");
    expect(layla.documentAlerts.expired).toBe(1);
    expect(rows.find((r) => r.athlete.id === "ath_zain")!.openTransfer).toMatchObject({
      status: "requested",
      toTeamName: "Riyadh Performance Squad",
    });
    expect(rows.find((r) => r.athlete.id === "ath_tennis_4")!.athlete.status).toBe("suspended");
  });
  it("filters by status, sport, branch, eligibility and document alerts", async () => {
    const c = await owner();
    const all = await c.adminAthletes();
    expect(
      (await c.adminAthletes({ sportKey: "swimming" })).every((r) => r.sports.includes("swimming")),
    ).toBe(true);
    const marina = await c.adminAthletes({ branchScopeId: "scp_marina" });
    expect(marina.map((r) => r.athlete.id)).toContain("ath_zain");
    expect(marina.some((r) => r.athlete.id === "ath_adam")).toBe(false);
    expect((await c.adminAthletes({ status: "suspended" })).map((r) => r.athlete.id)).toEqual([
      "ath_tennis_4",
    ]);
    const expiring = await c.adminAthletes({ documentAlert: "expiring" });
    expect(expiring.map((r) => r.athlete.id)).toContain("ath_adam");
    expect(expiring.every((r) => r.documentAlerts.expiring > 0)).toBe(true);
    const ineligible = await c.adminAthletes({ eligibility: "ineligible" });
    expect(ineligible.map((r) => r.athlete.id)).toContain("ath_layla");
    expect(ineligible.length).toBeLessThan(all.length);
  });
  it("pages with a cursor", async () => {
    const c = await owner();
    const all = await c.adminAthletes();
    const p1 = await c.adminAthletePage({ limit: 10 });
    expect(p1.items).toHaveLength(10);
    expect(p1.total).toBe(all.length);
    const p2 = await c.adminAthletePage({ limit: 10, cursor: p1.nextCursor! });
    expect(p2.items[0]!.athlete.id).toBe(all[10]!.athlete.id);
    let cursor: string | null = p2.nextCursor;
    let seen = 20;
    while (cursor) {
      const p = await c.adminAthletePage({ limit: 10, cursor });
      seen += p.items.length;
      cursor = p.nextCursor;
    }
    expect(seen).toBe(all.length);
    expect(await code(c.adminAthletePage({ limit: 500 }))).toBe("invalid_argument");
    expect(await code(c.adminAthletePage({ cursor: "ath_nope" }))).toBe("invalid_argument");
  });
  it("returns the full profile: guardians, masked documents, enrollments, transfers, timeline", async () => {
    const c = await owner();
    const d = await c.adminAthlete("ath_adam");
    expect(d.guardians.map((g) => [g.user.firstName, g.order])).toEqual([
      ["Sara", 1],
      ["Khalid", 2],
    ]);
    const passport = d.documents.find((x) => x.type === "passport")!;
    expect(passport.numberMasked).toBe("•••• 1937");
    expect(passport).not.toHaveProperty("number");
    expect(passport.status).toBe("expiring");
    expect(passport.daysToExpiry).toBe(18);
    expect(d.enrollments.map((e) => [e.team.name, e.endReason])).toEqual([
      ["U10 Boys", null],
      ["U9 Boys", "season_end"],
    ]);
    expect(d.timeline.map((t) => t.kind)).toEqual(["joined", "left", "joined"]);
    expect(d.eligibility.placements[0]!.result.checks.map((x) => x.state)).toEqual([
      "pass",
      "warn",
      "pass",
    ]);
    expect(d.membership).toMatchObject({ payerName: "Sara Al Mansoori" });
    expect(d.can).toMatchObject({ edit: true, changeStatus: true, decideTransfers: true });
    expect(d.statusActions.map((s) => s.action)).toEqual(["suspend", "archive"]);

    const hana = await c.adminAthlete("ath_u12g_5");
    expect(hana.transfers[0]).toMatchObject({
      status: "completed",
      fromTeam: { name: "U10 Boys" },
      toTeam: { name: "U12 Girls" },
    });
    expect(hana.enrollments.find((e) => e.teamId === "tea_u10")).toMatchObject({
      endReason: "transfer",
      transferId: "trf_001",
    });
    expect(hana.timeline[0]).toMatchObject({ kind: "transferred", title: "Moved to U12 Girls" });

    const zain = await c.adminAthlete("ath_zain");
    expect(zain.transfers[0]).toMatchObject({
      kind: "branch",
      status: "requested",
      canDecide: true,
      canComplete: false,
    });
    expect(zain.statusActions.find((s) => s.action === "archive")!.blockedReason).toMatch(
      /open transfer/,
    );
    expect(await code(c.adminAthlete("ath_nope"))).toBe("not_found");
  });
  it("lists the transfer approval queue", async () => {
    const c = await frontDesk();
    const open = await c.adminTransfers({ status: "open" });
    expect(open.map((t) => t.id)).toEqual(["trf_003"]);
    expect(open[0]!.canDecide).toBe(false); // front desk requests, doesn't approve
    expect((await c.adminTransfers()).length).toBe(3);
  });
});

describe("athlete reads (mobile)", () => {
  it("coaches see documents and eligibility read-only", async () => {
    const c = await signedIn("lina@elite.academy");
    const layla = await c.athlete("ath_layla");
    expect(layla.eligibility.status).toBe("ineligible");
    expect(
      layla.documents.every((d) => d.numberMasked === null || d.numberMasked.startsWith("••••")),
    ).toBe(true);
    expect(layla.can).toEqual({ editConsents: false, editPreferences: false, addDocument: false });
    expect(layla.documents.every((d) => !d.canEdit)).toBe(true);
    expect((await c.athleteTimeline("ath_layla")).map((t) => t.kind)).toEqual([
      "joined",
      "left",
      "joined",
    ]);
  });
  it("guardians can edit consents, preferences and add documents; consents resolve to the latest decision", async () => {
    const c = await signedIn("sara@elite.academy");
    const layla = await c.athlete("ath_layla");
    expect(layla.can).toEqual({ editConsents: true, editPreferences: true, addDocument: true });
    // Khalid withdrew transport consent last week — the latest decision wins.
    expect(layla.consents.transport).toMatchObject({
      granted: false,
      byName: "Khalid Al Mansoori",
    });
    await c.setConsents({
      idempotencyKey: key(),
      athleteId: "ath_layla",
      consents: { transport: true },
    });
    const after = await c.athlete("ath_layla");
    expect(after.consents.transport).toMatchObject({ granted: true, byName: "Sara Al Mansoori" });
    expect(after.guardians.find((g) => g.userId === "usr_sara")!.consentLog.transport.at).toBe(
      NOW.toISOString(),
    );
  });
  it("the family overview lists every guardian across all children", async () => {
    const c = await signedIn("khalid@elite.academy");
    const f = await c.family();
    expect(f.guardians.map((g) => [g.user.firstName, g.isYou, g.children.length])).toEqual([
      ["Khalid", true, 2],
      ["Sara", false, 2],
    ]);
    expect(f.guardians[0]!.children.find((ch) => ch.athleteId === "ath_layla")!.isPayer).toBe(true);
  });
});

describe("authorization per role", () => {
  it("owner and front desk create; coach, parent and athlete can't", async () => {
    expect(await code((await owner()).createAthlete({ idempotencyKey: key(), ...draft() }))).toBe(
      "ok",
    );
    expect(
      await code((await frontDesk()).createAthlete({ idempotencyKey: key(), ...draft() })),
    ).toBe("ok");
    for (const email of [
      "omar@elite.academy",
      "sara@elite.academy",
      "zain@student.elite.academy",
    ]) {
      const c = await signedIn(email);
      expect(await code(c.createAthlete({ idempotencyKey: key(), ...draft() }))).toBe(
        "permission_denied",
      );
      // Omar coaches Adam's team: the coach console reads him (team-scoped); the others don't.
      expect(await code(c.adminAthlete("ath_adam"))).toBe(
        email === "omar@elite.academy" ? "ok" : "permission_denied",
      );
      expect(
        await code(
          c.enrollAthlete({ idempotencyKey: key(), athleteId: "ath_adam", teamId: "tea_tennis" }),
        ),
      ).toBe("permission_denied");
    }
  });
  it("status changes and transfer approval need owner / admin / branch manager", async () => {
    const fd = await frontDesk();
    expect(
      await code(
        fd.setAthleteStatus({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          action: "suspend",
          reason: "x",
        }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        fd.decideTransfer({ idempotencyKey: key(), transferId: "trf_003", decision: "approve" }),
      ),
    ).toBe("permission_denied");
    expect(await code(fd.verifyDocument({ idempotencyKey: key(), documentId: "doc_001" }))).toBe(
      "ok",
    );
  });
  it("guardians act only on their own children and their own records", async () => {
    const sara = await signedIn("sara@elite.academy");
    // Another family's child: not found (no existence leak).
    expect(
      await code(
        sara.setConsents({
          idempotencyKey: key(),
          athleteId: "ath_yousef",
          consents: { photo: true },
        }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        sara.addDocument({
          idempotencyKey: key(),
          athleteId: "ath_zain",
          type: "birth_certificate",
        }),
      ),
    ).toBe("not_found");
    expect(await code(sara.athleteTimeline("ath_zain"))).toBe("not_found");
    // Someone else's decision on your own child: denied.
    expect(
      await code(
        sara.setConsents({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          consents: { photo: false },
          guardianUserId: "usr_khalid",
        }),
      ),
    ).toBe("permission_denied");
    // No status or transfer powers.
    expect(
      await code(
        sara.setAthleteStatus({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          action: "suspend",
          reason: "x",
        }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        sara.requestTransfer({
          idempotencyKey: key(),
          enrollmentId: "enr_adam_u10",
          toTeamId: "tea_u12g",
          effectiveOn: TODAY,
          reason: "x",
        }),
      ),
    ).toBe("permission_denied");
    // Add a record, edit it while unverified, then it locks once the front desk verifies it.
    const doc = await sara.addDocument({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      type: "birth_certificate",
      number: "BC 12345",
    });
    expect(doc).toMatchObject({
      verifiedAt: null,
      canEdit: true,
      uploadedByName: "Sara Al Mansoori",
      numberMasked: "•••• 2345",
    });
    expect(
      await code(
        sara.updateDocument({ idempotencyKey: key(), documentId: doc.id, number: "BC 12346" }),
      ),
    ).toBe("ok");
    expect(await code(sara.verifyDocument({ idempotencyKey: key(), documentId: doc.id }))).toBe(
      "permission_denied",
    );
    const fd = await as(sara, "hessa@elite.academy");
    await fd.verifyDocument({ idempotencyKey: key(), documentId: doc.id });
    await as(fd, "sara@elite.academy");
    expect(
      await code(
        sara.updateDocument({ idempotencyKey: key(), documentId: doc.id, number: "BC 99999" }),
      ),
    ).toBe("permission_denied");
  });
  it("coaches can read but not change consents or preferences", async () => {
    const c = await signedIn("omar@elite.academy");
    expect(
      await code(
        c.setConsents({ idempotencyKey: key(), athleteId: "ath_adam", consents: { photo: false } }),
      ),
    ).toBe("permission_denied");
    // …but as Yousef's dad, Omar manages his own son's preferences.
    expect(
      await code(
        c.setGuardianPreferences({
          idempotencyKey: key(),
          athleteId: "ath_yousef",
          communication: { channels: ["sms"], language: "ar" },
        }),
      ),
    ).toBe("ok");
    expect(
      await code(
        c.setGuardianPreferences({
          idempotencyKey: key(),
          athleteId: "ath_yousef",
          communication: { channels: [], language: "ar" },
        }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("lifecycle transitions", () => {
  it("suspend → reactivate, with reasons and history", async () => {
    const c = await owner();
    expect(
      await code(
        c.setAthleteStatus({ idempotencyKey: key(), athleteId: "ath_adam", action: "suspend" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.setAthleteStatus({ idempotencyKey: key(), athleteId: "ath_adam", action: "reactivate" }),
      ),
    ).toBe("failed_precondition");
    await c.setAthleteStatus({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      action: "suspend",
      reason: "Kit misuse",
    });
    expect((await c.adminAthlete("ath_adam")).statusActions.map((s) => s.action)).toEqual([
      "reactivate",
      "archive",
    ]);
    const back = await c.setAthleteStatus({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      action: "reactivate",
    });
    expect(back.status).toBe("active");
    const d = await c.adminAthlete("ath_adam");
    expect(d.lastStatusChange).toMatchObject({ action: "reactivate", byName: "Reem Aziz" });
    expect(d.timeline.filter((t) => t.kind === "status").map((t) => t.title)).toEqual([
      "Suspended",
      "Reactivated",
    ]);
  });
  it("archive ends active enrollments and hides the athlete from the default list; blocked by an open transfer", async () => {
    const c = await owner();
    await c.setAthleteStatus({
      idempotencyKey: key(),
      athleteId: "ath_yousef",
      action: "archive",
      reason: "Moved abroad",
    });
    const d = await c.adminAthlete("ath_yousef");
    expect(d.enrollments.every((e) => e.endedOn !== null)).toBe(true);
    expect(d.enrollments[0]!.endReason).toBe("archived");
    expect((await c.adminAthletes()).some((r) => r.athlete.id === "ath_yousef")).toBe(false);
    expect((await c.adminAthletes({ status: "archived" })).map((r) => r.athlete.id)).toEqual([
      "ath_yousef",
    ]);
    expect(
      await code(
        c.enrollAthlete({ idempotencyKey: key(), athleteId: "ath_yousef", teamId: "tea_tennis" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.setAthleteStatus({
          idempotencyKey: key(),
          athleteId: "ath_zain",
          action: "archive",
          reason: "x",
        }),
      ),
    ).toBe("failed_precondition");
  });
});

describe("transfers", () => {
  it("request → approve → complete closes the old enrollment and opens the new one", async () => {
    const c = await frontDesk();
    const preview = await c.adminTransferPreview({
      enrollmentId: "enr_u10_1_u10",
      toTeamId: "tea_u12g",
      effectiveOn: TODAY,
    });
    expect(preview).toMatchObject({
      kind: "team",
      blockedReason: null,
      canRequest: true,
      carryOver: { attributes: true },
    });
    const t = await c.requestTransfer({
      idempotencyKey: key(),
      enrollmentId: "enr_u10_1_u10",
      toTeamId: "tea_u12g",
      effectiveOn: TODAY,
      reason: "Coach recommendation",
    });
    expect(t).toMatchObject({
      status: "requested",
      requestedByName: "Hessa Al Suwaidi",
      canDecide: false,
    });
    expect(
      await code(
        c.requestTransfer({
          idempotencyKey: key(),
          enrollmentId: "enr_u10_1_u10",
          toTeamId: "tea_u12g",
          effectiveOn: TODAY,
          reason: "Again",
        }),
      ),
    ).toBe("failed_precondition");
    expect(await code(c.completeTransfer({ idempotencyKey: key(), transferId: t.id }))).toBe(
      "permission_denied",
    );
    expect(
      await code(
        c.endEnrollment({ idempotencyKey: key(), enrollmentId: "enr_u10_1_u10", reason: "left" }),
      ),
    ).toBe("failed_precondition");

    const o = await as(c, "reem@elite.academy");
    expect(await code(o.completeTransfer({ idempotencyKey: key(), transferId: t.id }))).toBe(
      "failed_precondition",
    );
    const approved = await o.decideTransfer({
      idempotencyKey: key(),
      transferId: t.id,
      decision: "approve",
    });
    expect(approved).toMatchObject({
      status: "approved",
      canComplete: true,
      decidedByName: "Reem Aziz",
    });
    const u12Before = (await o.adminTeams()).find((x) => x.team.id === "tea_u12g")!.athleteCount;
    const done = await o.completeTransfer({ idempotencyKey: key(), transferId: t.id });
    expect(done.status).toBe("completed");
    const old = o.world.enrollments.find((e) => e.id === "enr_u10_1_u10")!;
    expect(old).toMatchObject({ endedOn: TODAY, endReason: "transfer", transferId: t.id });
    const opened = o.world.enrollments.find((e) => e.id === done.toEnrollmentId)!;
    expect(opened).toMatchObject({
      teamId: "tea_u12g",
      endedOn: null,
      startedOn: TODAY,
      transferId: t.id,
      squadRole: "player",
      jerseyNumber: null,
    });
    expect(opened.attributes).toEqual(old.attributes);
    expect((await o.adminTeams()).find((x) => x.team.id === "tea_u12g")!.athleteCount).toBe(
      u12Before + 1,
    );
    const d = await o.adminAthlete(old.athleteId);
    expect(d.timeline[0]).toMatchObject({ kind: "transferred", title: "Moved to U12 Girls" });
    expect(await code(o.completeTransfer({ idempotencyKey: key(), transferId: t.id }))).toBe(
      "failed_precondition",
    );
  });
  it("future-dated transfers wait; rejects need a note; branch moves leave skill data behind", async () => {
    const o = await owner();
    await o.decideTransfer({ idempotencyKey: key(), transferId: "trf_003", decision: "approve" });
    expect(await code(o.completeTransfer({ idempotencyKey: key(), transferId: "trf_003" }))).toBe(
      "failed_precondition",
    );
    const z = (await o.adminTransfers({ athleteId: "ath_zain" }))[0]!;
    expect(z).toMatchObject({
      kind: "branch",
      carryOver: { attributes: false },
      completeBlockedReason: expect.stringMatching(/Takes effect/),
    });
    const t = await o.requestTransfer({
      idempotencyKey: key(),
      enrollmentId: "enr_u10_2_u10",
      toTeamId: "tea_u12g",
      effectiveOn: TODAY,
      reason: "x",
    });
    expect(
      await code(o.decideTransfer({ idempotencyKey: key(), transferId: t.id, decision: "reject" })),
    ).toBe("invalid_argument");
    const r = await o.decideTransfer({
      idempotencyKey: key(),
      transferId: t.id,
      decision: "reject",
      note: "Not ready yet",
    });
    expect(r).toMatchObject({ status: "rejected", decisionNote: "Not ready yet" });
    expect(
      await code(
        o.decideTransfer({ idempotencyKey: key(), transferId: t.id, decision: "approve" }),
      ),
    ).toBe("failed_precondition");
    // Different sport is not a transfer.
    expect(
      await code(
        o.requestTransfer({
          idempotencyKey: key(),
          enrollmentId: "enr_adam_u10",
          toTeamId: "tea_tennis",
          effectiveOn: TODAY,
          reason: "x",
        }),
      ),
    ).toBe("failed_precondition");
  });
});

describe("guardian guards", () => {
  it("won't remove the last guardian of a minor or the membership payer", async () => {
    const c = await owner();
    expect(
      await code(
        c.removeGuardianLink({
          idempotencyKey: key(),
          athleteId: "ath_yousef",
          userId: "usr_omar",
        }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.removeGuardianLink({ idempotencyKey: key(), athleteId: "ath_adam", userId: "usr_sara" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.removeGuardianLink({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          userId: "usr_khalid",
        }),
      ),
    ).toBe("ok");
    expect((await c.adminAthlete("ath_adam")).guardians.map((g) => g.userId)).toEqual(["usr_sara"]);
  });
  it("links a new guardian by email, makes them primary and renumbers", async () => {
    const c = await owner();
    const g = await c.upsertGuardianLink({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      guardian: { firstName: "Mariam", lastName: "Al Mansoori", email: "mariam@example.com" },
      relationship: "guardian",
      isPrimary: true,
      canPickUp: false,
      custodyNote: "Grandmother — emergencies only",
    });
    expect(g).toMatchObject({ isPrimary: true, order: 1, canPickUp: false });
    expect(
      (await c.adminAthlete("ath_adam")).guardians.map((x) => [
        x.user.firstName,
        x.order,
        x.isPrimary,
      ]),
    ).toEqual([
      ["Mariam", 1, true],
      ["Sara", 2, false],
      ["Khalid", 3, false],
    ]);
    // The new guardian can sign in to the family app and sees Adam.
    const same = await as(c, "mariam@example.com");
    expect((await same.family()).children.map((ch) => ch.athlete.id)).toEqual(["ath_adam"]);
  });
});

describe("create flow", () => {
  it("creates athlete + guardians + consents + documents + enrollment + membership + first invoice atomically", async () => {
    const c = await frontDesk();
    const r = await c.createAthlete({ idempotencyKey: key(), ...draft() });
    expect(r.athlete).toMatchObject({ firstName: "Tariq", status: "active" });
    expect(r.guardians[0]).toMatchObject({
      isPrimary: true,
      order: 1,
      consents: { photo: true, medical: true, transport: false },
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
    expect(r.enrollment).toMatchObject({ teamId: "tea_u10", jerseyNumber: 44, startedOn: TODAY });
    expect(r.membership).toMatchObject({ status: "active", planId: "pln_football_m" });
    expect(r.invoice).toMatchObject({
      status: "issued",
      total: { amountMinor: 47250, currency: "AED" },
      tax: { amountMinor: 2250 },
    });
    const mona = await as(c, "mona.nasser@example.com");
    const f = await mona.family();
    expect(f.children[0]).toMatchObject({ isPayer: true, athlete: { firstName: "Tariq" } });
    expect(f.openInvoices).toHaveLength(1);
  });
  it("validates each step with field details, and refuses duplicates and full or wrong-age teams before writing", async () => {
    const c = await owner();
    const before = c.world.athletes.length;
    const e = await c
      .createAthlete({
        idempotencyKey: key(),
        ...draft({
          guardians: [{ firstName: "M", lastName: "N", email: "nope", relationship: "mother" }],
        }),
      })
      .catch((x: unknown) => x);
    expect(isApiError(e, "invalid_argument") && e.details.map((d) => d.field)).toEqual([
      "guardians.0.email",
    ]);
    expect(
      await code(
        c.createAthlete({
          idempotencyKey: key(),
          ...draft({
            athlete: {
              firstName: "Adam",
              lastName: "Al Mansoori",
              dateOfBirth: "2017-04-14",
              gender: "male",
            },
          }),
        }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.createAthlete({
          idempotencyKey: key(),
          ...draft({ enrollment: { teamId: "tea_u10", jerseyNumber: 2 } }),
        }),
      ),
    ).toBe("failed_precondition");
    const tooOld = draft({
      athlete: { firstName: "Big", lastName: "Kid", dateOfBirth: "2014-01-01", gender: "male" },
    });
    expect(await code(c.createAthlete({ idempotencyKey: key(), ...tooOld }))).toBe(
      "failed_precondition",
    );
    expect(c.world.athletes.length).toBe(before);
    // Owner may enroll outside the age group (playing up); front desk may not.
    expect(
      await code(c.createAthlete({ idempotencyKey: key(), ...tooOld, ageOverride: true })),
    ).toBe("ok");
    const fd = await as(c, "hessa@elite.academy");
    expect(
      await code(
        fd.createAthlete({
          idempotencyKey: key(),
          ...draft({
            athlete: {
              firstName: "Old",
              lastName: "Er",
              dateOfBirth: "2014-02-02",
              gender: "male",
            },
            enrollment: { teamId: "tea_u10" },
          }),
          ageOverride: true,
        }),
      ),
    ).toBe("permission_denied");
  });
  it("previews eligibility for the enrollment step", async () => {
    const c = await owner();
    const ok = await c.adminEligibilityPreview({
      teamId: "tea_u10",
      dateOfBirth: "2017-03-02",
      documents: [{ type: "passport", expiresOn: "2030-01-01" }],
    });
    expect(ok.team).toMatchObject({
      name: "U10 Boys",
      seasonName: "2026/27",
      capacity: 16,
      enrolled: 14,
    });
    expect(ok.ageGroupForDob).toBe("U10");
    expect(ok.result.checks.map((x) => x.state)).toEqual(["pass", "fail", "warn"]); // no medical form yet, clearance unknown
    expect(ok.enrollmentBlockedReason).toBeNull();
    const old = await c.adminEligibilityPreview({ teamId: "tea_u10", dateOfBirth: "2014-01-01" });
    expect(old.enrollmentBlockedReason).toMatch(/outside U10/);
    expect(old.canOverrideAge).toBe(true);
    const existing = await c.adminEligibilityPreview({ teamId: "tea_u10", athleteId: "ath_adam" });
    expect(existing.enrollmentBlockedReason).toMatch(/already on U10 Boys/);
    expect(await code(c.adminEligibilityPreview({ teamId: "tea_u10" }))).toBe("invalid_argument");
    const fd = await as(c, "hessa@elite.academy");
    expect(
      (await fd.adminEligibilityPreview({ teamId: "tea_u10", dateOfBirth: "2014-01-01" }))
        .canOverrideAge,
    ).toBe(false);
  });
  it("replays an idempotent create instead of creating twice", async () => {
    const c = await owner();
    const k = key();
    const a = await c.createAthlete({ idempotencyKey: k, ...draft() });
    const b = await c.createAthlete({ idempotencyKey: k, ...draft() });
    expect(b.athlete.id).toBe(a.athlete.id);
    expect(
      c.world.athletes.filter((x) => x.firstName === "Tariq" && x.lastName === "Nasser"),
    ).toHaveLength(1);
    expect(c.world.invoices.filter((i) => i.athleteId === a.athlete.id)).toHaveLength(1);
    // A new intent (new key) is a duplicate.
    expect(await code(c.createAthlete({ idempotencyKey: key(), ...draft() }))).toBe(
      "failed_precondition",
    );
  });
});

describe("bulk + import", () => {
  const csv = [
    "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
    "Rami,Farouk,2017-06-01,male,Dina,dina.farouk@example.com,U10 Boys,40",
    "Old,Timer,2012-01-01,male,Jad,jad@example.com,U10 Boys,",
    "Adam,Al Mansoori,2017-04-14,male,Sara,sara@elite.academy,,",
    "Lara,Costa,2016-05-05,female,Ruba,ruba@example.com,U12 Girls,",
  ].join("\n");
  it("dry-runs without writing, then commits the valid rows", async () => {
    const c = await frontDesk();
    const before = c.world.athletes.length;
    const dry = await c.importAthletes({ idempotencyKey: key(), csv, dryRun: true });
    expect(dry.created).toEqual([]);
    expect(c.world.athletes.length).toBe(before);
    expect(dry.report).toMatchObject({ total: 4, valid: 2, invalid: 2 });
    expect(dry.report.rows[1]!.errors[0]!.message).toMatch(/U10 Boys: .*outside U10/);
    expect(dry.report.rows[2]!.errors[0]!.message).toMatch(/already registered/);
    const done = await c.importAthletes({ idempotencyKey: key(), csv, dryRun: false });
    expect(done.created).toHaveLength(2);
    expect(c.world.athletes.length).toBe(before + 2);
    const rami = (await c.adminAthletes({ q: "Rami" }))[0]!;
    expect(rami.teams.map((t) => t.name)).toEqual(["U10 Boys"]);
    expect(rami.guardians[0]).toMatchObject({ email: "dina.farouk@example.com", isPrimary: true });
    expect(
      await code(c.importAthletes({ idempotencyKey: key(), csv: "name\nx", dryRun: false })),
    ).toBe("failed_precondition");
    const coach = await as(c, "omar@elite.academy");
    expect(await code(coach.importAthletes({ idempotencyKey: key(), csv, dryRun: true }))).toBe(
      "permission_denied",
    );
  });
  it("bulk-updates with per-athlete results", async () => {
    const c = await owner();
    const r = await c.bulkUpdateAthletes({
      idempotencyKey: key(),
      athleteIds: ["ath_u10_3", "ath_tennis_4", "ath_u10_4"],
      action: { kind: "status", action: "suspend", reason: "Unpaid registration" },
    });
    expect(r.updated).toEqual(["ath_u10_3", "ath_u10_4"]);
    expect(r.failed).toEqual([
      { athleteId: "ath_tennis_4", reason: expect.stringMatching(/can't be suspended/) },
    ]);
    const e = await c.bulkUpdateAthletes({
      idempotencyKey: key(),
      athleteIds: ["ath_u12g_1", "ath_yousef", "ath_adam"],
      action: { kind: "enroll", teamId: "tea_tennis" },
    });
    expect(e.updated).toEqual(["ath_u12g_1"]); // multi-sport: football + tennis
    expect(e.failed).toEqual([
      { athleteId: "ath_yousef", reason: expect.stringMatching(/already on/) },
      { athleteId: "ath_adam", reason: expect.stringMatching(/outside U12/) },
    ]);
    const fd = await as(c, "hessa@elite.academy");
    expect(
      await code(
        fd.bulkUpdateAthletes({
          idempotencyKey: key(),
          athleteIds: ["ath_adam"],
          action: { kind: "status", action: "suspend", reason: "x" },
        }),
      ),
    ).toBe("permission_denied");
  });
});
