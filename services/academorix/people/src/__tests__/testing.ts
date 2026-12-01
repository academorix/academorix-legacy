import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { documents, files, marketing, people, safety, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { AthleteRow, GuardianLinkRow, LeadRow } from "../database/entities/entities";
import type { TeamSyncWire } from "../modules/athletes/actions/internal.action";
import { careFiles } from "../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../platform/files/src/modules/files/actions/scan.action";
import { onAthleteRegistered } from "../../../../care/safety/src/modules/read_model/actions/internal.action";
import { activeGuardiansOf } from "../modules/athletes/services/core.service";
import { getOrm as peopleOrm } from "../database/orm";

/*
 * Test world for people's `encore test` suites (never called by service code): an academy
 * with a branch and teams, synced into people's team read model, plus the callers the fixture
 * tests sign in as (owner, front desk, a branch manager, a coach, finance). Everything goes
 * through the real endpoints with synthetic AuthData — no credentials, no secrets.
 */

export interface TestTeam {
  id: string;
  scopeId: string;
  scopePath: string;
}

const identityDb = SQLDatabase.named("identity");

export interface TestWorld {
  tenantId: string;
  rootPath: string;
  rootScopeId: string;
  branch: { id: string; path: string };
  branch2: { id: string; path: string };
  seasonId: string;
  owner: AuthData;
  admin: AuthData;
  frontDesk: AuthData;
  branchManager: AuthData;
  finance: AuthData;
  /** Medical staff: the only staff role that holds `medical.profile.read`. */
  medical: AuthData;
  /** Holds both the medical role and the front desk's `athletes.edit`: the only way to name the notes. */
  medicalEditor: AuthData;
  coachUserId: string;
  coach: AuthData;
  /** U10 (cap 200, coached by `coach`), U12 (cap 2), U10 in branch 2, a swimming squad (no age limit). */
  teams: { u10: TestTeam; u12: TestTeam; u10b: TestTeam; swim: TestTeam };
  addTeam: (over: Partial<TeamSyncWire> & { name: string; branch?: 1 | 2 }) => Promise<TestTeam>;
  /** A guardian's AuthData (the `guardian` role on the root, as iam would grant it). */
  guardianAuth: (userId: string, name?: string) => AuthData;
  /**
   * Spec 052: a staff-typed guardian's link stays `pending_claim` until they accept the invite,
   * and turns active only for a verified address. Verifies the address (test-only write to
   * identity's table, as invite-verification.test.ts does) and accepts every open invite here.
   */
  claim: (userId: string) => Promise<void>;
}

export async function buildTestWorld(
  label = "p",
  opts: { setupMode?: boolean } = {},
): Promise<TestWorld> {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    // A multi-sport academy carries every business-type feature, the front desk included (the
    // server refuses a module the type leaves out: ACA-2583, CTO ruling 2).
    businessType: "multi_sport",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    // V6: an academy still in setup mode (not live), for the held-invite tests.
    ...(opts.setupMode ? { setupMode: true } : {}),
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Reem Owner",
  });
  const node = (type: string, parentId: string, name: string) =>
    tenancy.saveScopeNode({ idempotencyKey: idem(), type, parentId, name }, { authData: owner });
  const b1 = await node("branch", t.rootScopeId, "Downtown");
  const b2 = await node("branch", t.rootScopeId, "Marina");
  const seasonId = newPublicId("season");
  const coachUserId = newPublicId("user");

  const addTeam: TestWorld["addTeam"] = async (over) => {
    const branch = over.branch === 2 ? b2 : b1;
    const n = await node("team", branch.id, over.name);
    const team: TeamSyncWire = {
      // A team's id is its scope node's (as tenancy publishes it), so scheduling and attendance
      // can know the same team when a suite syncs it there too.
      id: toPublicId("team", fromPublicId("scope", n.id)),
      scopeId: n.id,
      scopePath: n.path,
      branchScopeId: branch.id,
      branchPath: branch.path,
      branchName: branch.name,
      seasonId,
      seasonName: "2026/27",
      seasonStatus: "active",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 20,
      status: "active",
      ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 9 },
      coachUserIds: [],
      plan: {
        id: newPublicId("plan"),
        name: "Football monthly",
        price: { amountMinor: 45000, currency: "AED" },
      },
      registrationWindow: null,
      ...over,
    };
    delete (team as { branch?: unknown }).branch;
    await people.syncTeam({ tenantId: t.tenantId, team });
    return { id: team.id, scopeId: team.scopeId, scopePath: team.scopePath };
  };

  const u10 = await addTeam({ name: "U10 Boys", capacity: 200, coachUserIds: [coachUserId] });
  const u12 = await addTeam({
    name: "U12 Girls",
    ageGroup: "U12",
    capacity: 2,
    ageRule: { cutoff: "2026-09-01", minAge: 10, maxAge: 11 },
  });
  const u10b = await addTeam({ name: "U10 Marina", branch: 2 });
  const swim = await addTeam({
    name: "Swim Squad",
    sportKey: "swimming",
    ageGroup: "Open",
    ageRule: null,
  });

  const as = (role: string, path: string, name: string, userID?: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, path)], name, userID });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
    branch: { id: b1.id, path: b1.path },
    branch2: { id: b2.id, path: b2.path },
    seasonId,
    owner,
    admin: as("admin", t.rootPath, "Adel Admin"),
    frontDesk: as("front_desk", t.rootPath, "Hessa Desk"),
    branchManager: as("branch_manager", b1.path, "Bader Manager"),
    finance: as("finance", t.rootPath, "Fatima Finance"),
    medical: as("medical", t.rootPath, "Dr Mariam Medic"),
    medicalEditor: authAs({
      tenantID: t.tenantId,
      grants: [grant("medical", t.rootPath), grant("front_desk", t.rootPath)],
      name: "Dr Samir Medic",
    }),
    coachUserId,
    coach: as("coach", u10.scopePath, "Coach Karim", coachUserId),
    teams: { u10, u12, u10b, swim },
    addTeam,
    guardianAuth: (userId, name = "Guardian") => as("guardian", t.rootPath, name, userId),
    claim: (userId) => claimFamilyInvites(t.tenantId, t.rootPath, userId),
  };
}

/**
 * `TestWorld.claim` for any academy (other services' worlds too): verifies the guardian's address
 * (test-only write to identity's table) and accepts their open family invites there, so the
 * guardian link turns active (spec 052).
 */
export async function claimFamilyInvites(
  tenantId: string,
  rootPath: string,
  userId: string,
): Promise<void> {
  await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;
  const authData = authAs({
    tenantID: tenantId,
    grants: [grant("guardian", rootPath)],
    name: "Guardian",
    userID: userId,
  });
  const { invites } = await people.myFamilyInvites({ authData });
  for (const i of invites.filter((x) => x.tenantId === tenantId))
    await people.acceptFamilyInvite({ id: i.inviteId, idempotencyKey: idem() }, { authData });
}

/** A minimal valid create-flow body (a child of 9 on U10). */
export function draft(teamId: string | null, over: Record<string, unknown> = {}) {
  const email = `mona.${Math.random().toString(36).slice(2, 8)}@example.com`;
  return {
    idempotencyKey: idem(),
    athlete: {
      firstName: "Tariq",
      lastName: `Nasser${letters()}`,
      dateOfBirth: "2017-03-02",
      gender: "male",
    },
    guardians: [
      {
        firstName: "Mona",
        lastName: "Nasser",
        email,
        phone: "+971 50 111 2222",
        relationship: "mother",
        // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
        communication: { channels: ["whatsapp", "email"], language: "ar" },
      },
    ],
    documents: [
      { type: "passport", number: "N5550123", issuedOn: "2024-01-10", expiresOn: "2029-01-09" },
    ],
    enrollment: teamId ? { teamId, jerseyNumber: null } : null,
    membership: null,
    ...over,
  };
}

/** A random letters-only suffix (names allow letters only). */
export const letters = (n = 6) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );

export { idem };

/*
 * Guardian links for other services' synthetic athletes (commerce, scheduling suites): a family
 * pays for a booking only as a guardian of the child or as the athlete (billing day 1,
 * re-review M), so suites that book as a family link their athletes first.
 */

/** Link `userId` as a guardian of each athlete (skips links that exist). */
export async function linkFamily(
  tenantId: string,
  userId: string,
  athleteIds: readonly string[],
  status: "active" | "pending_claim" | "suspended" = "active",
): Promise<void> {
  if (!athleteIds.length) return;
  await withTenant(await peopleOrm(), { tenantID: tenantId }, async (em) => {
    const have = new Set(
      (
        await em.find(GuardianLinkRow, {
          userId: userId as never,
          athleteId: { $in: [...athleteIds] as never[] },
        })
      ).map((r) => r.athleteId as string),
    );
    const now = new Date();
    for (const athleteId of new Set(athleteIds))
      if (!have.has(athleteId))
        em.create(GuardianLinkRow, {
          tenantId: tenantId as never,
          athleteId: athleteId as never,
          userId: userId as never,
          relationship: "guardian",
          isPrimary: false,
          order: 0,
          consents: {} as never,
          consentLog: [] as never,
          custodyNote: null,
          canPickUp: true,
          communication: { channels: [], language: "en" } as never,
          status,
          createdAt: now,
          updatedAt: now,
        });
    await em.flush();
  });
}

/**
 * `n` fresh athletes already linked to `userId`, handed out one by one (`next()`); a fresh unlinked
 * id once the pool runs out.
 */
export async function linkedAthletes(
  tenantId: string,
  userId: string,
  n = 16,
): Promise<{ next: () => string }> {
  const pool = Array.from({ length: n }, () => newPublicId("athlete"));
  await linkFamily(tenantId, userId, pool);
  return { next: () => pool.shift() ?? newPublicId("athlete") };
}

/*
 * Paper consent forms (ACA-2584): a clean scan of a signed form (purpose `consent_paper_form`,
 * uploaded by the staff member who puts it on file) and the academy's consent form (a documents
 * template of kind `consent`). Tests only.
 */

/** A clean `consent_paper_form` upload by `by` in `tenantId`. */
export async function paperScan(tenantId: string, by: AuthData): Promise<string> {
  const scan = await pendingPaperScan(tenantId, by);
  await scan.finish();
  return scan.fileId;
}

/**
 * A `consent_paper_form` upload by `by` that is not finished yet (attaching it fails until
 * `finish()` uploads, completes and scans it clean): for the "the scan failed to bind" retries.
 */
export async function pendingPaperScan(
  tenantId: string,
  by: AuthData,
): Promise<{ fileId: string; finish: () => Promise<void> }> {
  const purpose = "consent_paper_form";
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "form.pdf", mime: "application/pdf", sizeBytes: 5 },
    { authData: by },
  );
  const finish = async () => {
    const key = `${fromPublicId("tenant", tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, Buffer.from("%PDF-"), { contentType: "application/pdf" });
    await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
    await onFileUploaded({
      version: 1,
      dedupeKey: up.file.id,
      tenantId,
      fileId: up.file.id,
      purpose,
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
  };
  return { fileId: up.file.id, finish };
}

/**
 * Hand safety's read model the athlete and its active guardians exactly as people's
 * `athlete-registered` event carries them (`activeGuardiansOf`, the same list `publishRegistered`
 * sends), through safety's own subscription handler (add-only, a redelivery is a no-op). Under
 * `encore test` the topic's delivery to safety is not prompt (the 22d box runs saw it arrive in
 * bursts minutes apart), so a test hands the event over itself, as care's own world does with
 * `safety.syncAthlete`. Safety still decides from its own read model: an unclaimed guardian is not
 * active, is not handed over, and stays unknown to the Consent Centre.
 */
async function handSafetyTheAthlete(tenantId: string, athleteId: string): Promise<void> {
  const athlete = await withTenant(await peopleOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(AthleteRow, { id: athleteId }, { filters: { scope: false } }),
  );
  if (!athlete) return;
  await onAthleteRegistered({
    version: 1,
    dedupeKey: `test.safety-hand-over:${athleteId}:${Date.now()}`,
    tenantId,
    scopeId: athlete.scopeId,
    scopePath: athlete.scopePath,
    athleteId,
    athlete: {
      firstName: athlete.firstName,
      lastName: athlete.lastName,
      dateOfBirth: athlete.dateOfBirth,
    },
    guardians: await activeGuardiansOf(tenantId, athleteId),
    enrollment: null,
    membership: null,
    source: "create",
    sourceId: null,
    actorUserId: null,
    occurredAt: new Date().toISOString(),
  });
}

/**
 * Make safety's read model know `auth` as a guardian of `athleteId`, then check that the Consent
 * Centre answers them: it refuses a guardian it doesn't know (ACA-2584, `recordOwnConsents`), so a
 * test that answers as the guardian right after linking calls this first. The athlete is handed
 * over again on each try, so a guardian whose link turns active meanwhile is picked up.
 */
export async function untilSafetyKnowsGuardian(athleteId: string, auth: AuthData): Promise<void> {
  const tenantId = auth.tenantID;
  if (!tenantId) throw new Error("a guardian answers inside an academy: auth has no tenant");
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      await handSafetyTheAthlete(tenantId, athleteId);
      await safety.consentCenter({ athleteId }, { authData: auth });
      return;
    } catch (e) {
      if (Date.now() > deadline) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

/** The academy's printed consent form, version 1 (saved by `owner`). */
export async function consentFormTemplate(
  owner: AuthData,
): Promise<{ id: string; version: number }> {
  const t = await documents.saveDocumentTemplate(
    {
      idempotencyKey: idem(),
      kind: "consent",
      title: "Photo, medical and transport consent",
      body: "I agree to team photos, emergency treatment and transport to fixtures for my child.",
      validForMonths: null,
      requiredForRegistration: false,
    },
    { authData: owner },
  );
  return { id: t.id, version: t.version };
}

/**
 * ACA-2584 (CTO ruling, FIG-88): marketing consent is never given by staff. A test that needs an
 * opted-in recipient has the person opt in (or out) themselves (`PUT /me/marketing-consent`,
 * source `mobile_self`), one call per channel, against the academy's current consent text.
 */
export async function recipientMarketingConsent(
  w: Pick<TestWorld, "guardianAuth">,
  userId: string,
  channels: readonly string[],
  value: "opt_in" | "opt_out" = "opt_in",
) {
  const as = { authData: w.guardianAuth(userId) };
  const text = (await marketing.myMarketingConsent(as)).consentText.version;
  for (const channel of channels)
    await marketing.setMyMarketingConsent(
      { idempotencyKey: idem(), channel, value, textVersion: text },
      as,
    );
}

/**
 * ACA-2584: a lead's marketing consent is the family's own tick on the website form (staff can't
 * record one any more). Stands in for that form in tests: the lead's consent as the web form saves
 * it (`via: web_form`).
 */
export async function familyLeadMarketingConsent(tenantId: string, leadId: string): Promise<void> {
  await withTenant(await peopleOrm(), { tenantID: tenantId }, async (em) => {
    const l = await em.findOneOrFail(LeadRow, { id: leadId }, { filters: { scope: false } });
    l.consent = { marketing: true, recordedAt: new Date().toISOString(), via: "web_form" };
    await em.flush();
  });
}
