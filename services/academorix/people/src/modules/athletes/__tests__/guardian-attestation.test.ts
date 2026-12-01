/**
 * @file guardian-attestation.test.ts
 * @description ACA-2550 (Legal v2.2 T04), Encore suite: the guardian 18+ and authority
 * attestation at registration (family app, public link) and at family-invite acceptance. With
 * `people.guardianAttestation` on, a request without a valid attestation is refused and nothing is
 * written; a valid one is stored as evidence (who, when, text version, where); with the flag off
 * nothing is refused. Multi-guardian and tenant isolation are unchanged: each guardian attests for
 * themselves, and another academy gets not_found, never the attestation refusal.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { GUARDIAN_ATTESTATION_VERSION, errorCodeOf } from "@academorix/domain";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { FamilyInviteRow, RegistrationRow } from "../../../database/entities/entities";
import { setGuardianAttestationForTest } from "../actions/guardian-attestation";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  draft,
  idem,
  letters,
  type TestTeam,
  type TestWorld,
} from "../../../__tests__/testing";

const identityDb = SQLDatabase.named("identity");

let A: TestWorld;
let B: TestWorld;
let squad: TestTeam;

const ok = { adult: true, authority: true, version: GUARDIAN_ATTESTATION_VERSION };

/** [transport code, stable code] of a call, or ["ok", null]. */
const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? null];
  }
};

beforeAll(async () => {
  setGuardianAttestationForTest(false);
  A = await buildTestWorld("gat");
  B = await buildTestWorld("gau");
  squad = await A.addTeam({
    name: `Attest Squad ${letters(4)}`,
    sportKey: "swimming",
    ageGroup: "Open",
    ageRule: null,
    capacity: 200,
  });
});
afterEach(() => setGuardianAttestationForTest(false));
afterAll(() => setGuardianAttestationForTest(null));

/** A claimed family (set up with the flag off, as every family before the step shipped). */
async function family() {
  const r = await people.createAthlete(draft(squad.id) as never, { authData: A.frontDesk });
  const userId = r.guardians[0]!.userId;
  await A.claim(userId);
  return { userId, auth: A.guardianAuth(userId, "Mona Nasser") };
}

const request = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  child: {
    firstName: "Lina",
    lastName: `Attest${letters(4)}`,
    dateOfBirth: "2016-02-02",
    gender: "female",
  },
  guardian: {
    firstName: "Nadia",
    lastName: "Saeed",
    email: `nadia.${letters(6)}@example.com`,
    phone: null,
  },
  sportKey: "football",
  marketingConsent: false,
  ...over,
});

const storedRegistration = async (id: string) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.findOne(RegistrationRow, { id: id as never }, { filters: { scope: false } }),
  );

const storedInvite = async (id: string) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.findOne(FamilyInviteRow, { id: id as never }),
  );

const myRegistrationCount = async (auth: ReturnType<TestWorld["guardianAuth"]>) =>
  (await people.familyEnrollment({ authData: auth })).registrations.length;

describe("registration (family app)", () => {
  it("flag on: no attestation is refused and nothing is written", async () => {
    const f = await family();
    const before = await myRegistrationCount(f.auth);
    setGuardianAttestationForTest(true);
    expect(
      await outcome(people.submitRegistration(request() as never, { authData: f.auth })),
    ).toEqual(["invalid_argument", "people_guardian_attestation_required"]);
    expect(await myRegistrationCount(f.auth)).toBe(before);
  });

  it("flag on: each missing statement and an old text version are refused", async () => {
    const f = await family();
    setGuardianAttestationForTest(true);
    const send = (guardianAttestation: unknown) =>
      outcome(
        people.submitRegistration(request({ guardianAttestation }) as never, { authData: f.auth }),
      );
    expect(await send({ ...ok, adult: false })).toEqual([
      "invalid_argument",
      "people_guardian_must_be_adult",
    ]);
    expect(await send({ ...ok, authority: false })).toEqual([
      "invalid_argument",
      "people_guardian_authority_required",
    ]);
    expect(await send({ ...ok, version: "2020-01-01" })).toEqual([
      "failed_precondition",
      "people_guardian_attestation_outdated",
    ]);
    expect(await myRegistrationCount(f.auth)).toBe(0);
  });

  it("flag on: a valid attestation stores who, when, the version and where", async () => {
    const f = await family();
    setGuardianAttestationForTest(true);
    const t0 = Date.now();
    const reg = await people.submitRegistration(request({ guardianAttestation: ok }) as never, {
      authData: f.auth,
    });
    const row = await storedRegistration(reg.id);
    expect(row?.guardianAttestation).toMatchObject({
      version: GUARDIAN_ATTESTATION_VERSION,
      adult: true,
      authority: true,
      attestedBy: f.userId,
      via: "family_app",
    });
    expect(Date.parse(row!.guardianAttestation!.attestedAt)).toBeGreaterThanOrEqual(t0 - 1000);
  });

  it("flag off: nothing is refused; a valid attestation is still kept, none stores nothing", async () => {
    const f = await family();
    const without = await people.submitRegistration(request() as never, { authData: f.auth });
    expect((await storedRegistration(without.id))?.guardianAttestation ?? null).toBeNull();
    const invalid = await people.submitRegistration(
      request({ guardianAttestation: { ...ok, adult: false } }) as never,
      { authData: f.auth },
    );
    expect((await storedRegistration(invalid.id))?.guardianAttestation ?? null).toBeNull();
    const valid = await people.submitRegistration(request({ guardianAttestation: ok }) as never, {
      authData: f.auth,
    });
    expect((await storedRegistration(valid.id))?.guardianAttestation?.via).toBe("family_app");
  });

  it("another academy can't read the request (not_found)", async () => {
    const f = await family();
    setGuardianAttestationForTest(true);
    const reg = await people.submitRegistration(request({ guardianAttestation: ok }) as never, {
      authData: f.auth,
    });
    expect(await outcome(people.getRegistration({ id: reg.id }, { authData: B.owner }))).toEqual([
      "not_found",
      expect.anything(),
    ]);
  });
});

describe("registration (public link)", () => {
  const pub = (over: Record<string, unknown> = {}) =>
    people.submitPublicRegistration({
      ...request({ acceptTerms: true, ...over }),
      tenantId: A.tenantId,
    } as never);

  it("flag on: refused without the attestation; stored with no user when given", async () => {
    setGuardianAttestationForTest(true);
    expect(await outcome(pub())).toEqual([
      "invalid_argument",
      "people_guardian_attestation_required",
    ]);
    const { id } = await pub({ guardianAttestation: ok });
    expect((await storedRegistration(id))?.guardianAttestation).toMatchObject({
      version: GUARDIAN_ATTESTATION_VERSION,
      attestedBy: null,
      via: "public_link",
    });
  });
});

describe("family invite acceptance", () => {
  const inviteOf = async (userId: string) => {
    const { invites } = await people.myFamilyInvites({ authData: A.guardianAuth(userId) });
    return invites.find((i) => i.tenantId === A.tenantId)!;
  };
  const accept = (userId: string, inviteId: string, guardianAttestation?: unknown) =>
    people.acceptFamilyInvite(
      {
        id: inviteId,
        idempotencyKey: idem(),
        ...(guardianAttestation ? { guardianAttestation } : {}),
      },
      { authData: A.guardianAuth(userId) },
    );
  /** Accepting needs a verified address (test-only write to identity's table, as family-invites). */
  const verified = (userId: string) =>
    identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;

  /** A child with two staff-typed guardians (both pending until they accept). */
  const twoGuardians = async () => {
    const r = await people.createAthlete(
      draft(squad.id, {
        guardians: [
          {
            firstName: "Mona",
            lastName: "Nasser",
            email: `m.${letters(8)}@example.com`,
            relationship: "mother",
          },
          {
            firstName: "Omar",
            lastName: "Nasser",
            email: `o.${letters(8)}@example.com`,
            relationship: "father",
          },
        ],
        documents: [],
      }) as never,
      { authData: A.frontDesk },
    );
    return {
      athleteId: r.athlete.id,
      first: r.guardians[0]!.userId,
      second: r.guardians[1]!.userId,
    };
  };

  it("flag on: refused without the attestation, nothing claimed; accepted with it, evidence on the invite", async () => {
    const { first } = await twoGuardians();
    await verified(first);
    const inv = await inviteOf(first);
    setGuardianAttestationForTest(true);
    expect(await outcome(accept(first, inv.inviteId))).toEqual([
      "invalid_argument",
      "people_guardian_attestation_required",
    ]);
    expect((await storedInvite(inv.inviteId))?.status).toBe("sent");
    expect((await inviteOf(first)).inviteId).toBe(inv.inviteId);
    const done = await accept(first, inv.inviteId, ok);
    expect(done.status).toBe("active");
    expect((await storedInvite(inv.inviteId))?.guardianAttestation).toMatchObject({
      version: GUARDIAN_ATTESTATION_VERSION,
      attestedBy: first,
      via: "family_invite",
    });
  });

  it("each guardian attests for themselves: a co-guardian's attestation never marks another's invite", async () => {
    const { first, second } = await twoGuardians();
    await verified(first);
    await verified(second);
    const firstInv = await inviteOf(first);
    const secondInv = await inviteOf(second);
    setGuardianAttestationForTest(true);
    await accept(first, firstInv.inviteId, ok);
    expect((await storedInvite(secondInv.inviteId))?.guardianAttestation ?? null).toBeNull();
    expect(await outcome(accept(second, secondInv.inviteId))).toEqual([
      "invalid_argument",
      "people_guardian_attestation_required",
    ]);
    // The first guardian can't accept the second's invite, attested or not (not_found, no leak).
    expect((await outcome(accept(first, secondInv.inviteId, ok)))[0]).toBe("not_found");
    await accept(second, secondInv.inviteId, ok);
    expect((await storedInvite(secondInv.inviteId))?.guardianAttestation?.attestedBy).toBe(second);
  });

  it("another academy's member gets not_found, never the attestation refusal", async () => {
    const { first } = await twoGuardians();
    const inv = await inviteOf(first);
    setGuardianAttestationForTest(true);
    const r = await outcome(
      people.acceptFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: B.guardianAuth(first) },
      ),
    );
    expect(r[0]).toBe("not_found");
    expect(r[1]).not.toBe("people_guardian_attestation_required");
    expect((await storedInvite(inv.inviteId))?.status).toBe("sent");
  });

  it("flag off: accepted without an attestation and nothing stored", async () => {
    const { first } = await twoGuardians();
    await verified(first);
    const inv = await inviteOf(first);
    expect((await accept(first, inv.inviteId)).status).toBe("active");
    expect((await storedInvite(inv.inviteId))?.guardianAttestation ?? null).toBeNull();
  });
});
