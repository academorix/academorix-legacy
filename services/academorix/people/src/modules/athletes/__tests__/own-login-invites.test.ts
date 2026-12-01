import { fromPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { people, settings } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/testing";
import { AthleteRow, FamilyInviteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { athleteRef, inviteRef, ownLoginGate } from "../actions/own-login-gate";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-2775: an athlete's own login (legal v2.2 T04 / ACA-2550). Staff or a guardian invites the
 * athlete; refused under the academy's minimum age (never under 13); a minor's invite from staff
 * waits for a guardian's yes, given only by an active guardian of that child in their own session;
 * the accept asks the date of birth on the record and links the login as the athlete's own (never
 * a guardian's address, never another athlete's login). Behind `identity.athleteOwnLogin` (off:
 * not_found everywhere). Another academy reaches nothing; RLS on `family_invites` fails closed.
 */

const identityDb = SQLDatabase.named("identity");

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

/** 1 January `years` ago: that many years old today. */
const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const address = () => `own.${letters(8)}@example.com`;

let A: TestWorld;
let B: TestWorld;
const wasFlag = ownLoginGate.flag;

beforeAll(async () => {
  ownLoginGate.flag = async () => true;
  A = await buildTestWorld("olia");
  B = await buildTestWorld("olib");
});
afterAll(() => {
  ownLoginGate.flag = wasFlag;
});

interface Family {
  athleteId: string;
  dateOfBirth: string;
  guardianId: string;
  guardianEmail: string;
}

/** An athlete of `years` on the swim team with one guardian, claimed (an active link). */
async function family(W: TestWorld, years: number): Promise<Family> {
  const guardianEmail = address();
  const dateOfBirth = born(years);
  const r = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: { firstName: "Lina", lastName: `Own${letters()}`, dateOfBirth, gender: "female" },
      guardians: [
        { firstName: "Mona", lastName: "Nasser", email: guardianEmail, relationship: "mother" },
      ],
      documents: [],
      enrollment: { teamId: W.teams.swim.id, jerseyNumber: null },
      membership: null,
    },
    { authData: W.frontDesk },
  );
  const g = r.guardians[0];
  if (!g) throw new Error("the athlete was created without its guardian");
  await W.claim(g.userId);
  return { athleteId: r.athlete.id, dateOfBirth, guardianId: g.userId, guardianEmail };
}

const invite = (athleteId: string, email: string, authData: AuthData) =>
  people.inviteAthleteOwnLogin({ idempotencyKey: idem(), athleteId, email }, { authData });

/** The account the invite was made for (the athlete's own). */
async function inviteeOf(W: TestWorld, inviteId: string): Promise<string> {
  const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOne(FamilyInviteRow, { id: inviteRef(inviteId) }),
  );
  if (!row) throw new Error("invite not found");
  return row.guardianUserId;
}

/** The invitee signed in with the emailed code (their address is verified). */
async function signedIn(W: TestWorld, userId: string): Promise<AuthData> {
  await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;
  return authAs({ tenantID: W.tenantId, userID: userId, grants: [], name: "Lina" });
}

const accept = (inviteId: string, authData: AuthData, dateOfBirth?: string) =>
  people.acceptFamilyInvite({ id: inviteId, idempotencyKey: idem(), dateOfBirth }, { authData });

describe("an athlete's own login", () => {
  it("off: every own-login endpoint answers not_found and an own-login invite can't be accepted", async () => {
    const f = await family(A, 15);
    const sent = await invite(f.athleteId, address(), A.owner);
    ownLoginGate.flag = async () => false;
    try {
      expect(await code(invite(f.athleteId, address(), A.owner))).toBe("not_found");
      expect(await code(people.ownLoginApprovals({ authData: A.guardianAuth(f.guardianId) }))).toBe(
        "not_found",
      );
      expect(
        await code(
          people.approveOwnLogin(
            { id: sent.inviteId, idempotencyKey: idem() },
            { authData: A.guardianAuth(f.guardianId) },
          ),
        ),
      ).toBe("not_found");
      expect(await code(people.myFormerGuardians({ authData: A.owner }))).toBe("not_found");
      expect(await code(people.handedOverWithoutLogin({ authData: A.owner }))).toBe("not_found");
    } finally {
      ownLoginGate.flag = async () => true;
    }
  });

  it("is refused under the academy's minimum age, and follows a changed minimum", async () => {
    const twelve = await family(A, 12);
    expect(await code(invite(twelve.athleteId, address(), A.owner))).toBe("failed_precondition");
    // A guardian can't get round it either.
    expect(await code(invite(twelve.athleteId, address(), A.guardianAuth(twelve.guardianId)))).toBe(
      "failed_precondition",
    );
    const fifteen = await family(A, 15);
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 16 },
      { authData: A.owner },
    );
    try {
      expect(await code(invite(fifteen.athleteId, address(), A.owner))).toBe("failed_precondition");
    } finally {
      await settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 13 },
        { authData: A.owner },
      );
    }
    expect(await code(invite(fifteen.athleteId, address(), A.owner))).toBe("ok");
  });

  it("a minor's invite from staff waits for a guardian's yes; the athlete then accepts with the date of birth on the record", async () => {
    const f = await family(A, 15);
    const other = await family(A, 14);
    const mine = address();
    const sent = await invite(f.athleteId, mine, A.owner);
    expect(sent.status).toBe("awaiting_approval");
    expect(sent.maskedEmail).not.toBe(mine);
    expect(sent.maskedEmail).toContain("•");
    const athleteUser = await inviteeOf(A, sent.inviteId);
    const athleteAuth = await signedIn(A, athleteUser);

    // Not usable before the guardian's yes: nothing to open, nothing to accept.
    const before = await people.myFamilyInvites({ authData: athleteAuth });
    expect(before.invites.map((i) => i.inviteId)).not.toContain(sent.inviteId);
    expect(await code(accept(sent.inviteId, athleteAuth, f.dateOfBirth))).toBe("not_found");

    // Only this child's own guardians see it; another family's guardian can't decide it.
    const waiting = await people.ownLoginApprovals({ authData: A.guardianAuth(f.guardianId) });
    expect(waiting.approvals).toEqual([
      expect.objectContaining({ inviteId: sent.inviteId, athleteId: f.athleteId }),
    ]);
    expect(waiting.approvals[0]?.athleteFirstName).toBe("Lina");
    const otherFamily = await people.ownLoginApprovals({
      authData: A.guardianAuth(other.guardianId),
    });
    expect(otherFamily.approvals).toEqual([]);
    expect(
      await code(
        people.approveOwnLogin(
          { id: sent.inviteId, idempotencyKey: idem() },
          { authData: A.guardianAuth(other.guardianId) },
        ),
      ),
    ).toBe("not_found");
    // Staff can't give the guardian's yes.
    expect(
      await code(
        people.approveOwnLogin(
          { id: sent.inviteId, idempotencyKey: idem() },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    // Nor can anyone acting for the guardian (a support session).
    const support: AuthData = {
      ...A.guardianAuth(f.guardianId),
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
    expect(
      await code(
        people.approveOwnLogin(
          { id: sent.inviteId, idempotencyKey: idem() },
          { authData: support },
        ),
      ),
    ).toBe("permission_denied");

    // The guardian says yes: the invite goes out. A replay answers the same.
    const key = idem();
    const yes = await people.approveOwnLogin(
      { id: sent.inviteId, idempotencyKey: key },
      { authData: A.guardianAuth(f.guardianId) },
    );
    expect(yes.status).toBe("sent");
    expect(
      await people.approveOwnLogin(
        { id: sent.inviteId, idempotencyKey: key },
        { authData: A.guardianAuth(f.guardianId) },
      ),
    ).toEqual(yes);
    // A second yes with a new key finds nothing waiting.
    expect(
      await code(
        people.approveOwnLogin(
          { id: sent.inviteId, idempotencyKey: idem() },
          { authData: A.guardianAuth(f.guardianId) },
        ),
      ),
    ).toBe("not_found");

    // The date of birth on the record, and only it.
    expect(await code(accept(sent.inviteId, athleteAuth))).toBe("invalid_argument");
    expect(await code(accept(sent.inviteId, athleteAuth, "2000-02-02"))).toBe("invalid_argument");
    // The guardian can't accept the athlete's invite.
    expect(await code(accept(sent.inviteId, A.guardianAuth(f.guardianId), f.dateOfBirth))).toBe(
      "not_found",
    );
    const ok = await accept(sent.inviteId, athleteAuth, f.dateOfBirth);
    expect(ok.status).toBe("active");
    expect(ok.athleteIds).toEqual([f.athleteId]);
    // Linked as the athlete's own login: they read their own record as themself.
    const own = await people.athleteProfile({ id: f.athleteId }, { authData: athleteAuth });
    expect(own.viewer).toBe("self");
    const linked = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(AthleteRow, { id: athleteRef(f.athleteId) }, { filters: { scope: false } }),
    );
    expect(linked?.userId).toBe(athleteUser);
    // The guardian of a minor keeps their access; the athlete's login is not theirs.
    const g = await people.athleteProfile(
      { id: f.athleteId },
      { authData: A.guardianAuth(f.guardianId) },
    );
    expect(g.viewer).toBe("guardian");
    // Accepting again answers the same, without a second link.
    expect((await accept(sent.inviteId, athleteAuth, f.dateOfBirth)).status).toBe("active");

    // One login per athlete: a new invite is refused, and this login can't be another athlete's.
    expect(await code(invite(f.athleteId, address(), A.owner))).toBe("already_exists");
    expect(await code(invite(other.athleteId, mine, A.owner))).toBe("already_exists");
  });

  it("a guardian's invite carries their yes; never the guardian's own address; another family is refused", async () => {
    const f = await family(A, 14);
    const stranger = await family(A, 14);
    // The guardian's own address (or the sender's) is never the athlete's own login.
    expect(await code(invite(f.athleteId, f.guardianEmail, A.guardianAuth(f.guardianId)))).toBe(
      "failed_precondition",
    );
    expect(await code(invite(f.athleteId, f.guardianEmail, A.owner))).toBe("failed_precondition");
    // Another family's guardian can't reach this child.
    expect(await code(invite(f.athleteId, address(), A.guardianAuth(stranger.guardianId)))).toBe(
      "not_found",
    );
    const sent = await invite(f.athleteId, address(), A.guardianAuth(f.guardianId));
    expect(sent.status).toBe("sent");
    // A newer invite withdraws the older one: one open invite per athlete.
    const newer = await invite(f.athleteId, address(), A.guardianAuth(f.guardianId));
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(FamilyInviteRow, {
        id: { $in: [inviteRef(sent.inviteId), inviteRef(newer.inviteId)] },
      }),
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
      [sent.inviteId]: "revoked",
      [newer.inviteId]: "sent",
    });
  });

  it("a guardian refuses: the invite is withdrawn and can't be approved afterwards", async () => {
    const f = await family(A, 16);
    const sent = await invite(f.athleteId, address(), A.owner);
    expect(sent.status).toBe("awaiting_approval");
    const auth = A.guardianAuth(f.guardianId);
    expect(
      await people.refuseOwnLogin(
        { id: sent.inviteId, idempotencyKey: idem() },
        { authData: auth },
      ),
    ).toEqual({ refused: true });
    expect(
      await code(
        people.approveOwnLogin({ id: sent.inviteId, idempotencyKey: idem() }, { authData: auth }),
      ),
    ).toBe("not_found");
    expect((await people.ownLoginApprovals({ authData: auth })).approvals).toEqual([]);
  });

  it("an adult's invite goes out at once, with no guardian's yes", async () => {
    const adult = await family(A, 20);
    const sent = await invite(adult.athleteId, address(), A.owner);
    expect(sent.status).toBe("sent");
    const auth = await signedIn(A, await inviteeOf(A, sent.inviteId));
    expect((await accept(sent.inviteId, auth, adult.dateOfBirth)).status).toBe("active");
    expect((await people.athleteProfile({ id: adult.athleteId }, { authData: auth })).viewer).toBe(
      "self",
    );
  });

  it("isolation: another academy reaches no athlete and no invite; RLS fails closed", async () => {
    const f = await family(A, 15);
    const sent = await invite(f.athleteId, address(), A.owner);
    // B's staff and B's guardians: not_found on A's athlete and A's invite.
    expect(await code(invite(f.athleteId, address(), B.owner))).toBe("not_found");
    const bFamily = await family(B, 15);
    expect(
      await code(
        people.approveOwnLogin(
          { id: sent.inviteId, idempotencyKey: idem() },
          { authData: B.guardianAuth(bFamily.guardianId) },
        ),
      ),
    ).toBe("not_found");
    expect(
      (await people.ownLoginApprovals({ authData: B.guardianAuth(bFamily.guardianId) })).approvals,
    ).toEqual([]);
    // Under B's tenant the row does not exist; with no tenant set, no row at all.
    const underB = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.findOne(FamilyInviteRow, { id: inviteRef(sent.inviteId) }),
    );
    expect(underB).toBeNull();
    const bare = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>(
        `SELECT count(*)::text AS n FROM family_invites WHERE kind = 'athlete_self'`,
      );
    expect(bare[0]?.n).toBe("0");
  });
});
