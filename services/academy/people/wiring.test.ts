import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { EnrollmentRow, OfferRow, TeamRefRow, TrialSessionRow } from "./entities";
import { getOrm } from "./orm";
import { RATE_LIMITED, retryAfterOf } from "../../lib/rate-limit";
import { limitPublic, PUBLIC_LIMITS } from "./rate-limit";
import { onAgeRuleChanged, onSeasonChanged, onTeamChanged, onWindowChanged } from "./structure";
import {
  onCardUpdated,
  onMedicalStatus,
  onRegistrationInvoiced,
  onTrialSessionChanged,
} from "./subscriptions";
import { buildTestWorld, draft, type TestWorld } from "./testing";

/*
 * people ← commerce (first invoice / pay link), scheduling (trial sessions), development (card
 * mirror), medical (clearance → eligibility) and tenancy structure (team / season / age rule /
 * registration window); public registration rate limits.
 * Handlers are called directly: `encore test` doesn't deliver Pub/Sub.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("pwire");
});

const inTenant = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, fn);

describe("people ← commerce.invoice-issued-for-registration", () => {
  it("an offer gets its first invoice + pay link (redelivery-safe)", async () => {
    const offerId = newPublicId("offer");
    const guardianUserId = newPublicId("user");
    await inTenant(async (em) => {
      em.create(OfferRow, {
        id: offerId as never,
        tenantId: W.tenantId as never,
        scopeId: W.teams.u10.scopeId as never,
        scopePath: W.teams.u10.scopePath,
        teamId: W.teams.u10.id as never,
        waitlistEntryId: null,
        registrationId: null,
        athleteId: null,
        child: { firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" },
        guardianUserId: guardianUserId as never,
        guardianName: "Mona K",
        origin: "manual",
        planId: null,
        status: "accepted",
        sentAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        decidedAt: new Date(),
        decidedByUserId: null,
        reason: null,
        invoiceId: null,
        enrollmentId: null,
        payLink: null,
      });
      await em.flush();
    });
    const invoiceId = newPublicId("invoice");
    const msg = {
      version: 1 as const,
      dedupeKey: `registration-invoice:${offerId}`,
      tenantId: W.tenantId,
      athleteId: newPublicId("athlete"),
      source: "offer" as const,
      sourceId: offerId,
      membershipId: newPublicId("membership"),
      invoiceId,
      number: "INV-0042",
      status: "issued",
      amountDue: { amountMinor: 42_000, currency: "AED" },
      dueOn: "2026-10-06",
      payPath: `/pay/${invoiceId}`,
      occurredAt: new Date().toISOString(),
    };
    await onRegistrationInvoiced(msg);
    await onRegistrationInvoiced(msg);
    const list = await people.listOffers({}, { authData: W.owner });
    const o = list.offers.find((x) => x.id === offerId);
    expect(o?.invoiceId).toBe(invoiceId);
    expect(o?.payLink).toEqual({
      invoiceId,
      number: "INV-0042",
      amountDue: { amountMinor: 42_000, currency: "AED" },
      status: "issued",
      path: `/pay/${invoiceId}`,
    });
  });
});

describe("people ← scheduling / development / medical", () => {
  it("a trial session lands in the CRM read model and follows a cancel", async () => {
    const id = newPublicId("event");
    const session = {
      id,
      scopeId: W.teams.u10.scopeId,
      scopePath: W.teams.u10.scopePath,
      teamId: W.teams.u10.id,
      title: "Open trial",
      sportKey: "football",
      branchName: "Downtown",
      venue: "Pitch 1",
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
      capacity: 12,
      status: "scheduled",
    };
    const base = {
      version: 1 as const,
      tenantId: W.tenantId,
      occurredAt: new Date().toISOString(),
    };
    await onTrialSessionChanged({ ...base, dedupeKey: "t1", session });
    await onTrialSessionChanged({
      ...base,
      dedupeKey: "t2",
      session: { ...session, status: "cancelled" },
    });
    const row = await inTenant((em) =>
      em.findOne(TrialSessionRow, { id: id as never }, { filters: { scope: false } }),
    );
    expect(row).toMatchObject({ title: "Open trial", capacity: 12, status: "cancelled" });
  });

  it("card-updated mirrors the whole card onto the placement; medical clearance feeds eligibility", async () => {
    const created = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    const athleteId = created.athlete.id;
    const enrollmentId = await inTenant(
      async (em) =>
        (
          await em.findOneOrFail(
            EnrollmentRow,
            { athleteId: athleteId as never },
            { filters: { scope: false } },
          )
        ).id,
    );
    await onCardUpdated({
      version: 1,
      dedupeKey: "card-1",
      tenantId: W.tenantId,
      enrollmentId,
      athleteId,
      teamId: W.teams.u10.id,
      sportKey: "football",
      seasonId: W.seasonId,
      values: { pace: 71, shooting: 64 },
      changed: ["pace"],
      evolvedTo: null,
      assessmentId: "asm_x",
      occurredAt: new Date().toISOString(),
    });
    const e = await inTenant((em) =>
      em.findOne(EnrollmentRow, { id: enrollmentId as never }, { filters: { scope: false } }),
    );
    expect(e?.attributes).toEqual({ pace: 71, shooting: 64 });

    const before = (await people.getAthlete({ id: athleteId }, { authData: W.owner })).eligibility;
    expect(before.medicalClearance).toBe("unknown");
    await onMedicalStatus({
      version: 1,
      dedupeKey: "m1",
      tenantId: W.tenantId,
      athleteId,
      status: "available",
      statusNote: null,
      clearance: "expired",
      clearanceExpiresOn: "2026-01-01",
      hasAlert: false,
      cause: "clearance",
      occurredAt: new Date().toISOString(),
    });
    const after = (await people.getAthlete({ id: athleteId }, { authData: W.owner })).eligibility;
    expect(after.medicalClearance).toBe("expired");
  });
});

describe("people ← tenancy structure (team, season, age rule, window)", () => {
  const base = () => ({
    version: 1 as const,
    tenantId: W.tenantId,
    occurredAt: new Date().toISOString(),
  });
  const ref = (id: string) =>
    inTenant((em) => em.findOne(TeamRefRow, { id: id as never }, { filters: { scope: false } }));
  const snapshot = (teamId: string, over: Record<string, unknown> = {}) => ({
    teamId,
    scopeId: W.teams.u10.scopeId,
    scopePath: W.teams.u10.scopePath,
    branch: { scopeId: W.branch.id, path: W.branch.path, name: "Downtown" },
    name: "U14 Boys",
    sportKey: "football",
    ageGroup: "U14",
    level: "development",
    capacity: 18,
    status: "active",
    season: {
      id: W.seasonId,
      name: "2026/27",
      status: "active",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
    },
    ageRule: { cutoff: "2026-09-01", minAge: 12, maxAge: 13 },
    registrationWindow: null,
    plan: null,
    coaches: [
      {
        staffId: "stf_1",
        userId: W.coachUserId,
        name: "Coach",
        title: "Coach",
        role: "coach" as const,
      },
      {
        staffId: "stf_2",
        userId: null,
        name: "No login",
        title: "Assistant",
        role: "assistant" as const,
      },
    ],
    ...over,
  });

  it("team-changed upserts the read model, drops stale revisions and waits for a season", async () => {
    const teamId = newPublicId("team");
    const msg = (revision: number, team = snapshot(teamId)) => ({
      ...base(),
      dedupeKey: `team:${teamId}:${revision}`,
      kind: "updated" as const,
      revision,
      team: team as never,
    });
    await onTeamChanged(msg(3));
    expect(await ref(teamId)).toMatchObject({
      name: "U14 Boys",
      capacity: 18,
      structureRevision: 3,
      seasonName: "2026/27",
      branchName: "Downtown",
      coachUserIds: [W.coachUserId], // a coach without a login is not a user
    });

    // Redelivery and an older revision change nothing …
    await onTeamChanged(msg(3));
    await onTeamChanged(msg(2, snapshot(teamId, { name: "stale", capacity: 1 })));
    expect(await ref(teamId)).toMatchObject({
      name: "U14 Boys",
      capacity: 18,
      structureRevision: 3,
    });
    // … a newer one wins.
    await onTeamChanged(msg(4, snapshot(teamId, { name: "U14 Girls", capacity: 22 })));
    expect(await ref(teamId)).toMatchObject({
      name: "U14 Girls",
      capacity: 22,
      structureRevision: 4,
    });

    // A team that has no season yet is not mirrored; an unknown message version is ignored.
    const noSeason = newPublicId("team");
    await onTeamChanged(msg(1, snapshot(noSeason, { season: null })));
    expect(await ref(noSeason)).toBeNull();
    const v2 = newPublicId("team");
    await onTeamChanged({ ...msg(1, snapshot(v2)), version: 2 as 1 });
    expect(await ref(v2)).toBeNull();
  });

  it("age-rule and window messages patch just their field, by revision; unknown teams are skipped", async () => {
    const teamId = newPublicId("team");
    await onTeamChanged({
      ...base(),
      dedupeKey: `team:${teamId}:1`,
      kind: "created",
      revision: 1,
      team: snapshot(teamId) as never,
    });
    const rule = { cutoff: "2027-01-01", minAge: null, maxAge: 11 };
    const win = {
      id: "win_1",
      name: "Autumn",
      capacity: 20,
      registered: 4,
      closesAt: "2026-12-01",
    };
    await onAgeRuleChanged({ ...base(), dedupeKey: "a1", teamId, revision: 2, ageRule: rule });
    await onWindowChanged({
      ...base(),
      dedupeKey: "w1",
      teamId,
      revision: 3,
      registrationWindow: win,
    });
    expect(await ref(teamId)).toMatchObject({
      name: "U14 Boys",
      ageRule: rule,
      registrationWindow: win,
      structureRevision: 3,
    });

    // An older revision (late redelivery) does not undo the newer state; a clear applies.
    await onAgeRuleChanged({ ...base(), dedupeKey: "a0", teamId, revision: 1, ageRule: null });
    expect((await ref(teamId))?.ageRule).toEqual(rule);
    await onWindowChanged({
      ...base(),
      dedupeKey: "w2",
      teamId,
      revision: 4,
      registrationWindow: null,
    });
    expect(await ref(teamId)).toMatchObject({ registrationWindow: null, structureRevision: 4 });

    const unknown = newPublicId("team");
    await onAgeRuleChanged({
      ...base(),
      dedupeKey: "a9",
      teamId: unknown,
      revision: 1,
      ageRule: rule,
    });
    await onWindowChanged({
      ...base(),
      dedupeKey: "w9",
      teamId: unknown,
      revision: 1,
      registrationWindow: win,
    });
    expect(await ref(unknown)).toBeNull();
  });

  it("season-changed renames every team in that season and no other", async () => {
    const seasonA = newPublicId("season");
    const seasonB = newPublicId("season");
    const inA = newPublicId("team");
    const inB = newPublicId("team");
    const season = (id: string) => ({
      id,
      name: "2027/28",
      status: "upcoming",
      startsOn: "2027-09-01",
      endsOn: "2028-06-30",
    });
    for (const [id, sid] of [
      [inA, seasonA],
      [inB, seasonB],
    ] as const)
      await onTeamChanged({
        ...base(),
        dedupeKey: `team:${id}:1`,
        kind: "created",
        revision: 1,
        team: snapshot(id, { season: { ...season(sid), name: "old", status: "active" } }) as never,
      });
    await onSeasonChanged({
      ...base(),
      dedupeKey: "season-a",
      season: season(seasonA),
      teamIds: [inA],
    });
    expect(await ref(inA)).toMatchObject({ seasonName: "2027/28", seasonStatus: "upcoming" });
    expect(await ref(inB)).toMatchObject({ seasonName: "old", seasonStatus: "active" });
    // the tenant's other teams are untouched
    expect(await ref(W.teams.u10.id)).toMatchObject({ seasonName: "2026/27" });
  });
});

describe("public registration link rate limit", () => {
  const ip = () => `192.0.2.${Math.floor(Math.random() * 250)}`;

  it("refuses a network over the limit with resource_exhausted + retryAfter", async () => {
    const addr = ip();
    for (let i = 0; i < PUBLIC_LIMITS.options.max; i++)
      await limitPublic(W.tenantId, "options", { ip: addr });
    const err = await limitPublic(W.tenantId, "options", { ip: addr }).catch((e) => e);
    expect(err).toMatchObject({ code: "resource_exhausted", message: RATE_LIMITED });
    expect(retryAfterOf(err)).toBeGreaterThan(0);
    // another network, and the same network at another academy, are their own buckets
    await expect(limitPublic(W.tenantId, "options", { ip: ip() })).resolves.toBeUndefined();
    await expect(
      limitPublic(newPublicId("tenant"), "options", { ip: addr }),
    ).resolves.toBeUndefined();
  });

  it("limits submissions per guardian email across networks", async () => {
    const email = `limit.${Date.now()}@example.com`;
    for (let i = 0; i < PUBLIC_LIMITS.submitEmail.max; i++)
      await limitPublic(W.tenantId, "submit", { ip: ip(), email });
    await expect(
      limitPublic(W.tenantId, "submit", { ip: ip(), email: email.toUpperCase() }),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("the endpoint answers resource_exhausted once the email's allowance is spent", async () => {
    const email = `limit.ep.${Date.now()}@example.com`;
    for (let i = 0; i < PUBLIC_LIMITS.submitEmail.max; i++)
      await limitPublic(W.tenantId, "submit", { ip: ip(), email });
    await expect(
      people.submitPublicRegistration({
        tenantId: W.tenantId,
        idempotencyKey: `idem-${Date.now()}`,
        child: { firstName: "Rami", lastName: "Haddad", dateOfBirth: "2016-03-03", gender: "male" },
        guardian: { firstName: "A", lastName: "B", email, phone: null },
        sportKey: "football",
        marketingConsent: false,
        acceptTerms: true,
      } as never),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});
