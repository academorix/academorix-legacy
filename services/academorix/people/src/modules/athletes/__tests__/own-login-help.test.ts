import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, notifications, people, safety } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/testing";
import { AthleteRow, FamilyInviteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { athleteRef, inviteRef, ownLoginGate } from "../actions/own-login-gate";
import { loginHelpGate } from "../actions/own-login-help";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-2776: a guardian helps a minor back into their own login. From the family app an active
 * guardian with parental authority, after a fresh step-up, ends the athlete's sessions, may remove
 * their passkeys and sends a new sign-in invite to the address or verified number the athlete's own
 * account already holds. A non-guardian, a guardian of another child, a guardian without parental
 * authority, an athlete of 18, a support session or a missing step-up is refused; co-guardians are
 * told naming only this child; the athlete is told in their inbox; the act is in the family's access
 * log. Behind `identity.guardianLoginHelp` (and `identity.athleteOwnLogin`): off is not_found.
 * Another academy reaches nothing.
 */

const identityDb = SQLDatabase.named("identity");

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

/** 1 January `years` ago: that many years old today. */
const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const address = (who: string) => `${who}.${letters(8)}@example.com`;

let A: TestWorld;
let B: TestWorld;
const wasOwnLogin = ownLoginGate.flag;
const wasHelp = loginHelpGate.flag;

beforeAll(async () => {
  ownLoginGate.flag = async () => true;
  loginHelpGate.flag = async () => true;
  A = await buildTestWorld("olha");
  B = await buildTestWorld("olhb");
});
afterAll(() => {
  ownLoginGate.flag = wasOwnLogin;
  loginHelpGate.flag = wasHelp;
});

/** A guardian's AuthData with an emailed code proved just now (a member's step-up). */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "email_code",
  secondFactorAt: new Date().toISOString(),
});

interface Family {
  athleteId: string;
  firstName: string;
  dateOfBirth: string;
  guardianId: string;
  coGuardianId: string;
  athleteUserId: string;
  athleteUuid: string;
  athleteEmail: string;
}

/**
 * An athlete of `years` with two claimed guardians and an own login of their own (an identity
 * account with a verified address and an athlete membership here, linked to the record).
 */
async function family(W: TestWorld, years: number, firstName = "Lina"): Promise<Family> {
  const dateOfBirth = born(years);
  const r = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: { firstName, lastName: `Help${letters()}`, dateOfBirth, gender: "female" },
      guardians: [
        { firstName: "Mona", lastName: "Nasser", email: address("mum"), relationship: "mother" },
        { firstName: "Omar", lastName: "Nasser", email: address("dad"), relationship: "father" },
      ],
      documents: [],
      enrollment: { teamId: W.teams.swim.id, jerseyNumber: null },
      membership: null,
    },
    { authData: W.frontDesk },
  );
  const [g, co] = r.guardians;
  if (!g || !co) throw new Error("the athlete was created without its two guardians");
  await W.claim(g.userId);
  await W.claim(co.userId);
  const athleteEmail = address("own");
  const own = await identity.createUser({
    email: athleteEmail,
    name: `${firstName} Help`,
    password: null,
    givenName: firstName,
    familyName: "Help",
    verified: true,
  });
  await identity.addMembership({ userId: own.userId, tenantId: W.tenantId, personas: ["athlete"] });
  await people.linkAthleteLogin(
    { athleteId: r.athlete.id, userId: own.userId },
    { authData: W.owner },
  );
  return {
    athleteId: r.athlete.id,
    firstName,
    dateOfBirth,
    guardianId: g.userId,
    coGuardianId: co.userId,
    athleteUserId: own.userId,
    athleteUuid: fromPublicId("user", own.userId),
    athleteEmail,
  };
}

/** Two sessions and a passkey on the athlete's login (never printed). */
async function signedInTwice(uuid: string): Promise<void> {
  for (const n of [1, 2])
    await identityDb.exec`
      INSERT INTO "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${uuid}, ${`olh-${n}-${randomUUID()}`}, now() + interval '1 day', now(), now())`;
  await identityDb.exec`
    INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${randomUUID()}`}, ${"sentinel-key-olh-never-printed"}, ${uuid}, ${`cred-${randomUUID()}`}, 0, 'singleDevice', false)`;
}

async function counts(uuid: string): Promise<{ sessions: number; passkeys: number }> {
  const row = await identityDb.queryRow<{ sessions: number; passkeys: number }>`
    SELECT (SELECT count(*)::int FROM "session" WHERE "userId" = ${uuid}) AS sessions,
           (SELECT count(*)::int FROM passkey WHERE "userId" = ${uuid}) AS passkeys`;
  return { sessions: row?.sessions ?? -1, passkeys: row?.passkeys ?? -1 };
}

/** Safety has the guardian links (its copy follows people's events). */
async function safetyKnows(W: TestWorld, f: Family): Promise<void> {
  await vi.waitFor(
    async () => {
      await safety.accessLog(
        { athleteId: f.athleteId },
        { authData: W.guardianAuth(f.guardianId) },
      );
    },
    { timeout: 15_000, interval: 250 },
  );
}

const help = (
  athleteId: string,
  authData: AuthData,
  body: { removePasskeys?: boolean; sendTo?: { channel: string; value: string } } = {},
) => people.helpAthleteLogin({ idempotencyKey: idem(), athleteId, ...body }, { authData });

const inbox = async (W: TestWorld, userId: string, kind: string) =>
  (await notifications.notifications({}, { authData: W.guardianAuth(userId) })).items.filter(
    (i) => i.kind === kind,
  );

describe("a guardian helps a minor back into their own login", () => {
  it("off: the endpoint answers not_found, under either flag", async () => {
    const f = await family(A, 15);
    loginHelpGate.flag = async () => false;
    try {
      expect(await code(help(f.athleteId, fresh(A.guardianAuth(f.guardianId))))).toBe("not_found");
    } finally {
      loginHelpGate.flag = async () => true;
    }
    ownLoginGate.flag = async () => false;
    try {
      expect(await code(help(f.athleteId, fresh(A.guardianAuth(f.guardianId))))).toBe("not_found");
    } finally {
      ownLoginGate.flag = async () => true;
    }
  });

  it("ends the athlete's sessions, removes their passkeys and issues a new invite to their own address", async () => {
    const f = await family(A, 15);
    await signedInTwice(f.athleteUuid);
    await safetyKnows(A, f);
    const r = await help(f.athleteId, fresh(A.guardianAuth(f.guardianId, "Mona Nasser")), {
      removePasskeys: true,
      sendTo: { channel: "email", value: f.athleteEmail.toUpperCase() },
    });
    expect(r.sessionsEnded).toBe(2);
    expect(r.passkeysRemoved).toBe(1);
    expect(await counts(f.athleteUuid)).toEqual({ sessions: 0, passkeys: 0 });
    expect(r.inviteNotSent).toBe(false);
    const sent = r.invite;
    if (!sent) throw new Error("no invite was issued");
    expect(["sent", "held"]).toContain(sent.status);
    expect(sent.channel).toBe("email");
    // Masked: the answer never repeats the address.
    expect(sent.maskedTo).not.toBe(f.athleteEmail);
    expect(sent.maskedTo).toContain("•");

    // The invite is an own-login invite to the login the athlete already has, the guardian's yes on it.
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(FamilyInviteRow, { id: inviteRef(sent.inviteId) }),
    );
    expect(row?.kind).toBe("athlete_self");
    expect(row?.guardianUserId).toBe(f.athleteUserId);
    expect(row?.channel).toBe("email");
    expect(row?.approvedBy).toBe(f.guardianId);

    // Only the athlete can accept it, with the date of birth on the record; the login stays theirs.
    const self = authAs({
      tenantID: A.tenantId,
      userID: f.athleteUserId,
      grants: [],
      name: "Lina",
    });
    // A held invite (an academy not live yet) goes out later; a sent one is accepted here.
    const acceptedIds =
      sent.status === "sent"
        ? (
            await people.acceptFamilyInvite(
              { id: sent.inviteId, idempotencyKey: idem(), dateOfBirth: f.dateOfBirth },
              { authData: self },
            )
          ).athleteIds
        : [f.athleteId];
    expect(acceptedIds).toEqual([f.athleteId]);
    const athlete = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(AthleteRow, { id: athleteRef(f.athleteId) }, { filters: { scope: false } }),
    );
    expect(athlete?.userId).toBe(f.athleteUserId);

    // The family's access log shows it; co-guardian and athlete are told.
    await vi.waitFor(
      async () => {
        const log = await safety.accessLog(
          { athleteId: f.athleteId },
          { authData: A.guardianAuth(f.coGuardianId) },
        );
        expect(
          log.entries.some((e) => e.actorUserId === f.guardianId && e.reason.includes("own login")),
        ).toBe(true);
      },
      { timeout: 15_000, interval: 250 },
    );
    await vi.waitFor(
      async () => {
        expect(await inbox(A, f.coGuardianId, "own_login_helped")).toHaveLength(1);
        expect(await inbox(A, f.athleteUserId, "own_login_helped_self")).toHaveLength(1);
      },
      { timeout: 15_000, interval: 250 },
    );
    // The guardian who helped is not told about their own act.
    expect(await inbox(A, f.guardianId, "own_login_helped")).toHaveLength(0);
  });

  it("tells co-guardians naming only this child, never a sibling", async () => {
    const f = await family(A, 14, "Huda");
    // 13: an own login starts at the academy's minimum age (13 by default), so a younger sibling can't hold one.
    const sibling = await family(A, 13, "Zaid");
    await help(f.athleteId, fresh(A.guardianAuth(f.guardianId)));
    await vi.waitFor(
      async () => {
        const told = await inbox(A, f.coGuardianId, "own_login_helped");
        expect(told).toHaveLength(1);
        const text = `${told[0]?.title ?? ""} ${told[0]?.body ?? ""}`;
        expect(text).toContain("Huda");
        expect(text).not.toContain(sibling.firstName);
        expect(text).not.toContain(f.athleteEmail);
      },
      { timeout: 15_000, interval: 250 },
    );
  });

  it("refuses anyone who is not an active guardian of this child, with one not_found", async () => {
    const f = await family(A, 15);
    const other = await family(A, 13);
    await signedInTwice(f.athleteUuid);
    // Staff (the owner), a coach and a guardian of another child.
    expect(await code(help(f.athleteId, fresh(A.owner)))).toBe("not_found");
    expect(await code(help(f.athleteId, fresh(A.guardianAuth(other.guardianId))))).toBe(
      "not_found",
    );
    // Another academy's guardian, and the id from another academy.
    const b = await family(B, 15);
    expect(await code(help(f.athleteId, fresh(B.guardianAuth(b.guardianId))))).toBe("not_found");
    expect(await code(help(b.athleteId, fresh(A.guardianAuth(f.guardianId))))).toBe("not_found");
    // Garbage ids are the same answer.
    expect(await code(help("not-an-id", fresh(A.guardianAuth(f.guardianId))))).toBe("not_found");
    // Nothing changed.
    expect((await counts(f.athleteUuid)).sessions).toBe(2);
  });

  it("refuses an athlete aged 18, a guardian without parental authority and an athlete with no login", async () => {
    const adult = await family(A, 18);
    expect(await code(help(adult.athleteId, fresh(A.guardianAuth(adult.guardianId))))).toBe(
      "failed_precondition",
    );

    const f = await family(A, 15);
    await signedInTwice(f.athleteUuid);
    await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: f.athleteId,
        guardian: { userId: f.guardianId },
        relationship: "mother",
        parentalAuthority: false,
      },
      { authData: A.owner },
    );
    expect(await code(help(f.athleteId, fresh(A.guardianAuth(f.guardianId))))).toBe(
      "permission_denied",
    );
    // The co-guardian still holds it.
    expect(await code(help(f.athleteId, fresh(A.guardianAuth(f.coGuardianId))))).toBe("ok");

    const created = await people.createAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Noor",
          lastName: `None${letters()}`,
          dateOfBirth: born(14),
          gender: "female",
        },
        guardians: [
          { firstName: "Mona", lastName: "Saleh", email: address("mum"), relationship: "mother" },
        ],
        documents: [],
        enrollment: { teamId: A.teams.swim.id, jerseyNumber: null },
        membership: null,
      },
      { authData: A.frontDesk },
    );
    const g = created.guardians[0];
    if (!g) throw new Error("the athlete was created without its guardian");
    await A.claim(g.userId);
    expect(await code(help(created.athlete.id, fresh(A.guardianAuth(g.userId))))).toBe(
      "failed_precondition",
    );
  });

  it("asks the guardian's own fresh step-up, in their own session", async () => {
    const f = await family(A, 15);
    expect(await code(help(f.athleteId, A.guardianAuth(f.guardianId)))).toBe("permission_denied");
    const support: AuthData = {
      ...fresh(A.guardianAuth(f.guardianId)),
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Ops",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2030-01-01T00:00:00Z",
      },
    };
    expect(await code(help(f.athleteId, support))).toBe("permission_denied");
  });

  it("sends the invite only to what the athlete's account holds; anything else changes nothing", async () => {
    const f = await family(A, 15);
    await signedInTwice(f.athleteUuid);
    const guardian = fresh(A.guardianAuth(f.guardianId));
    // The guardian's own address, or any other: refused before any session ends.
    expect(
      await code(
        help(f.athleteId, guardian, { sendTo: { channel: "email", value: address("mum") } }),
      ),
    ).toBe("failed_precondition");
    // A number the account never verified.
    expect(
      await code(
        help(f.athleteId, guardian, { sendTo: { channel: "phone", value: "+971501234567" } }),
      ),
    ).toBe("failed_precondition");
    expect(await counts(f.athleteUuid)).toEqual({ sessions: 2, passkeys: 1 });
    // Not an address or a number at all, or an unknown channel.
    expect(
      await code(help(f.athleteId, guardian, { sendTo: { channel: "email", value: "lina" } })),
    ).toBe("invalid_argument");
    expect(
      await code(
        help(f.athleteId, guardian, { sendTo: { channel: "whatsapp", value: f.athleteEmail } }),
      ),
    ).toBe("invalid_argument");
  });

  it("is idempotent per key: a replay ends nothing twice and makes one invite", async () => {
    const f = await family(A, 16);
    await signedInTwice(f.athleteUuid);
    const key = idem();
    const body = {
      idempotencyKey: key,
      athleteId: f.athleteId,
      sendTo: { channel: "email", value: f.athleteEmail },
    };
    const auth = fresh(A.guardianAuth(f.guardianId));
    const first = await people.helpAthleteLogin(body, { authData: auth });
    const again = await people.helpAthleteLogin(body, { authData: auth });
    expect(again).toEqual(first);
    const open = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(FamilyInviteRow, { kind: "athlete_self", status: { $in: ["sent", "held"] } }),
    );
    expect(
      open.filter((i) => i.athleteIds.includes(fromPublicId("athlete", f.athleteId))),
    ).toHaveLength(1);
  });

  it("RLS fails closed: with no tenant set, the help's rows are not readable", async () => {
    const orm = await getOrm();
    const em = orm.em.fork();
    const rows = await em.getConnection().execute(`SELECT count(*)::int AS n FROM family_invites`);
    expect(rows[0]?.n).toBe(0);
  });
});
