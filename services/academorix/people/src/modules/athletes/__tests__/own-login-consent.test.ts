import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/testing";
import { AthleteRow, GuardianLinkRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Hotfix #6 (ACA-2584; development twin of main 5e0640ff95): people answers whether the caller is
 * the athlete's own login from the stored login itself (`consentDecider.ownLogin`: any status, any
 * age), for safety's Consent Centre and wearables' Footbar consent; an archived athlete gets no new
 * login, and neither does a login that is already one of the athlete's guardians (the own-login
 * invite's codes); re-addressing a family invite onto the athlete's own login carries no consent
 * tick across.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("olc");
});

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: unknown };
    return `${err.code}:${stableCodeIn(err.details)}:${err.message}`;
  }
};

/** An athlete (no team, so no age band applies) with one claimed guardian. */
const athleteBorn = async (dateOfBirth: string) => {
  const r = await people.createAthlete(
    draft(null, {
      athlete: { firstName: "Lina", lastName: `Haddad${letters()}`, dateOfBirth, gender: "female" },
    }) as never,
    { authData: W.frontDesk },
  );
  const guardianId = r.guardians[0]!.userId;
  await W.claim(guardianId);
  return { athleteId: r.athlete.id, guardianId, guardian: W.guardianAuth(guardianId, "Mona") };
};

const archive = (athleteId: string) =>
  people.setAthleteStatus(
    { idempotencyKey: idem(), id: athleteId, action: "archive", reason: "Moved away" } as never,
    { authData: W.owner },
  );
const loginAuth = () =>
  authAs({ tenantID: W.tenantId, grants: [], name: "Lina Self", userID: newPublicId("user") });
const decider = (athleteId: string, who: AuthData) =>
  people.consentDecider({ athleteId }, { authData: who });

describe("the athlete's own login (hotfix #6)", () => {
  it("consentDecider says ownLogin from the stored login: active, archived, linked while archived; nobody else", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 15}-02-14`);
    const login = loginAuth();
    await people.linkAthleteLogin(
      { athleteId: x.athleteId, userId: login.userID },
      { authData: W.owner },
    );
    expect(await decider(x.athleteId, login)).toEqual({
      ownLogin: true,
      guardianDecides: true,
      selfDecides: false,
    });
    expect((await decider(x.athleteId, x.guardian)).ownLogin).toBe(false);
    expect((await decider(x.athleteId, W.owner)).ownLogin).toBe(false);
    await archive(x.athleteId);
    // Archived: other services no longer see the login as the athlete; people still does.
    expect((await decider(x.athleteId, login)).ownLogin).toBe(true);

    // A login stored while the athlete was archived (data from before this fix).
    const y = await athleteBorn(`${new Date().getUTCFullYear() - 14}-07-01`);
    await archive(y.athleteId);
    const late = loginAuth();
    await withTenant(await getOrm(), W.owner, (em) =>
      em.nativeUpdate(AthleteRow, { id: y.athleteId as never }, { userId: late.userID as never }),
    );
    expect((await decider(y.athleteId, late)).ownLogin).toBe(true);
    expect((await decider(y.athleteId, y.guardian)).ownLogin).toBe(false);
    // An athlete this academy doesn't have: no.
    expect((await decider(newPublicId("athlete"), late)).ownLogin).toBe(false);
  });

  it("consentDecider says who decides today (R6, twin of main hotfix #4 h3): two booleans, fails closed", async () => {
    // Under 18: a guardian decides; the athlete does not yet. The same answer for every caller.
    const child = await athleteBorn(`${new Date().getUTCFullYear() - 12}-06-30`);
    for (const who of [child.guardian, W.owner])
      expect(await decider(child.athleteId, who)).toMatchObject({
        guardianDecides: true,
        selfDecides: false,
      });
    // 18 or over: the athlete decides; no guardian (and no staff member) does.
    const adult = await athleteBorn(`${new Date().getUTCFullYear() - 20}-01-15`);
    for (const who of [adult.guardian, W.owner])
      expect(await decider(adult.athleteId, who)).toMatchObject({
        guardianDecides: false,
        selfDecides: true,
      });
    // An athlete this academy doesn't have: nobody decides (fails closed).
    expect(await decider(newPublicId("athlete"), W.owner)).toEqual({
      ownLogin: false,
      guardianDecides: false,
      selfDecides: false,
    });
  });

  it("linkAthleteLogin refuses a login that is already one of the athlete's guardians", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 15}-03-03`);
    expect(
      await refusal(
        people.linkAthleteLogin(
          { athleteId: x.athleteId, userId: x.guardianId },
          { authData: W.owner },
        ),
      ),
    ).toMatch(/^failed_precondition:people_own_login_not_a_guardian:/);
    expect((await decider(x.athleteId, x.guardian)).ownLogin).toBe(false);
    // Another login is still linked (unchanged).
    const login = loginAuth();
    expect(
      await refusal(
        people.linkAthleteLogin(
          { athleteId: x.athleteId, userId: login.userID },
          { authData: W.owner },
        ),
      ),
    ).toBe("ok");
  });

  it("linkAthleteLogin refuses an archived athlete", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 16}-11-30`);
    await archive(x.athleteId);
    const login = loginAuth();
    expect(
      await refusal(
        people.linkAthleteLogin(
          { athleteId: x.athleteId, userId: login.userID },
          { authData: W.owner },
        ),
      ),
    ).toMatch(/^failed_precondition:people_own_login_athlete_not_active:/);
    expect((await decider(x.athleteId, login)).ownLogin).toBe(false);
  });

  /**
   * A 16-year-old whose only guardian has not claimed yet (the invite is open). Development no
   * longer records consents on a link (the Consent Centre is the one store), so the frozen ticks of
   * a link from before are planted here: photo + medical.
   */
  const unclaimed = async () => {
    const r = await people.createAthlete(
      draft(null, {
        athlete: {
          firstName: "Lina",
          lastName: `Haddad${letters()}`,
          dateOfBirth: `${new Date().getUTCFullYear() - 16}-05-05`,
          gender: "female",
        },
      }) as never,
      { authData: W.frontDesk },
    );
    const state = await people.athleteInvites(
      { athleteId: r.athlete.id },
      { authData: W.frontDesk },
    );
    const inviteId = state.guardians[0]!.invite!.id;
    const old = await linkOf(r.athlete.id, state.guardians[0]!.userId);
    const at = new Date().toISOString();
    await withTenant(await getOrm(), W.owner, (em) =>
      em.nativeUpdate(
        GuardianLinkRow,
        { athleteId: r.athlete.id as never, userId: old.userId as never },
        {
          consents: { ...old.consents, photo: true, medical: true },
          consentLog: {
            ...old.consentLog,
            photo: { by: old.userId, at },
            medical: { by: old.userId, at },
          },
        } as never,
      ),
    );
    return { athleteId: r.athlete.id, inviteId };
  };
  const linkOf = async (athleteId: string, userId: string) =>
    withTenant(await getOrm(), W.owner, (em) =>
      em.findOneOrFail(GuardianLinkRow, {
        athleteId: athleteId as never,
        userId: userId as never,
      }),
    );

  it("changeFamilyInviteEmail onto the athlete's own login carries no tick; onto another address it does", async () => {
    const x = await unclaimed();
    const address = `lina.${letters(8)}@example.com`;
    const { userId: own } = await identity.createUser({
      email: address,
      name: "Lina Haddad",
      password: null,
      givenName: "Lina",
      familyName: "Haddad",
      verified: true,
    });
    await people.linkAthleteLogin({ athleteId: x.athleteId, userId: own }, { authData: W.owner });
    await people.changeFamilyInviteEmail(
      { idempotencyKey: idem(), id: x.inviteId, email: address },
      { authData: W.frontDesk },
    );
    const moved = await linkOf(x.athleteId, own);
    expect(moved.consents).toMatchObject({ photo: false, medical: false });
    expect(moved.consentLog.photo).toMatchObject({ by: null, at: null });

    // Regression: onto someone else's address the old link's ticks move with it.
    const y = await unclaimed();
    const other = `omar.${letters(8)}@example.com`;
    await people.changeFamilyInviteEmail(
      { idempotencyKey: idem(), id: y.inviteId, email: other },
      { authData: W.frontDesk },
    );
    const after = await people.athleteInvites(
      { athleteId: y.athleteId },
      { authData: W.frontDesk },
    );
    expect(after.guardians).toHaveLength(1);
    const otherId = after.guardians[0]!.userId;
    expect((await linkOf(y.athleteId, otherId)).consents).toMatchObject({
      photo: true,
      medical: true,
    });
  });
});
