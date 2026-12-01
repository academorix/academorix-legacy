import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, people } from "~encore/clients";

import { ADULT_DECIDES_CONSENT } from "../../lib/adult-consent";
import type { AuthData } from "../../lib/auth-data";
import { authAs, grant } from "../../lib/testing";
import { AthleteRow, GuardianLinkRow } from "./entities";
import { getOrm } from "./orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "./testing";

/*
 * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov; main hotfix 1 Dec): from the athlete's 18th birthday a
 * guardian's consent decision is refused on every kind, whether the guardian records it or staff
 * record it for them; under 18 nothing changes, and decisions already on record are kept. The
 * age is counted on UTC calendar days (`guardianDecidesConsent`).
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("adultc");
});

/** The birth date of someone whose 18th birthday is `days` from today, UTC (negative: past). */
const dob18 = (days: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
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

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: unknown };
    return `${err.code}:${stableCodeIn(err.details)}:${err.message}`;
  }
};
const REFUSED = `failed_precondition:people_adult_decides_consent:${ADULT_DECIDES_CONSENT}`;

describe("guardian consents from 18 (R6)", () => {
  it("refuses a guardian's decision on every kind, yes and no, and keeps what is on record", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 20}-01-15`);
    const before = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    for (const kind of ["photo", "medical", "transport"])
      for (const granted of [true, false])
        expect(
          await refusal(
            people.setConsents(
              { idempotencyKey: idem(), athleteId: x.athleteId, consents: { [kind]: granted } },
              { authData: x.guardian },
            ),
          ),
        ).toBe(REFUSED);
    // Staff recording it for the guardian: refused the same way.
    expect(
      await refusal(
        people.setConsents(
          {
            idempotencyKey: idem(),
            athleteId: x.athleteId,
            consents: { photo: false },
            guardianUserId: x.guardianId,
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe(REFUSED);
    // Nothing on record changed.
    const after = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    expect(after.consents).toEqual(before.consents);
  });

  it("the birthday boundary: refused on the 18th birthday, allowed the day before (UTC)", async () => {
    const onBirthday = await athleteBorn(dob18(0));
    expect(
      await refusal(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: onBirthday.athleteId, consents: { photo: false } },
          { authData: onBirthday.guardian },
        ),
      ),
    ).toBe(REFUSED);
    const dayBefore = await athleteBorn(dob18(1));
    expect(
      await refusal(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: dayBefore.athleteId, consents: { photo: false } },
          { authData: dayBefore.guardian },
        ),
      ),
    ).toBe("ok");
  });

  it("under 18 nothing changes: the guardian and staff for them still record", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 12}-06-30`);
    expect(
      await refusal(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: x.athleteId, consents: { transport: true } },
          { authData: x.guardian },
        ),
      ),
    ).toBe("ok");
    expect(
      await refusal(
        people.setConsents(
          {
            idempotencyKey: idem(),
            athleteId: x.athleteId,
            consents: { photo: false },
            guardianUserId: x.guardianId,
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("ok");
    const p = await people.athleteProfile({ id: x.athleteId }, { authData: x.guardian });
    expect(p.consents).toMatchObject({ transport: { granted: true }, photo: { granted: false } });
  });
});

/*
 * h1v: the other ways a guardian's consent ticks reach a link — the create flow (console
 * register, quick-add, guests, imports) and "Link guardian" (`upsertGuardianLink`, also the
 * guardian CSV import and the API) — take them only for a child. For an athlete of 18 or over the
 * ticks are not recorded (the link is still made) and what is already on a link stays.
 */
describe("guardian consent ticks on a link from 18 (R6)", () => {
  const linkAs = (athleteId: string, guardian: Record<string, unknown>, consents: object) =>
    people.upsertGuardianLink(
      { idempotencyKey: idem(), athleteId, guardian, relationship: "father", consents } as never,
      { authData: W.frontDesk },
    );

  it("the create flow records no guardian tick for an adult, and does for a child", async () => {
    // `draft` sends photo + medical yes with the guardian.
    const adult = await athleteBorn(`${new Date().getUTCFullYear() - 20}-01-15`);
    const a = await people.athleteProfile({ id: adult.athleteId }, { authData: W.owner });
    expect(a.consents).toMatchObject({ photo: { granted: false }, medical: { granted: false } });
    const child = await athleteBorn(`${new Date().getUTCFullYear() - 12}-06-30`);
    const c = await people.athleteProfile({ id: child.athleteId }, { authData: W.owner });
    expect(c.consents).toMatchObject({ photo: { granted: true }, medical: { granted: true } });
  });

  it("the create flow on the birthday boundary: not recorded on the 18th birthday, recorded the day before (UTC)", async () => {
    const onBirthday = await athleteBorn(dob18(0));
    const on = await people.athleteProfile({ id: onBirthday.athleteId }, { authData: W.owner });
    expect(on.consents).toMatchObject({ photo: { granted: false } });
    const dayBefore = await athleteBorn(dob18(1));
    const before = await people.athleteProfile({ id: dayBefore.athleteId }, { authData: W.owner });
    expect(before.consents).toMatchObject({ photo: { granted: true } });
  });

  it("Link guardian: an adult's new or existing link takes no tick, a child's does", async () => {
    const adult = await athleteBorn(`${new Date().getUTCFullYear() - 19}-02-10`);
    const second = await linkAs(
      adult.athleteId,
      { firstName: "Omar", lastName: "Haddad", email: `omar.${letters()}@example.com` },
      { photo: true, transport: true },
    );
    expect(second.consents).toMatchObject({ photo: false, transport: false });
    const again = await linkAs(adult.athleteId, { userId: adult.guardianId }, { transport: true });
    expect(again.consents).toMatchObject({ transport: false });
    const child = await athleteBorn(`${new Date().getUTCFullYear() - 11}-02-10`);
    const childLink = await linkAs(
      child.athleteId,
      { userId: child.guardianId },
      { transport: true },
    );
    expect(childLink.consents).toMatchObject({ transport: true });
  });
});

/*
 * h5 (CTO, 1 Dec): a staff grant never lets a child decide their own consent. An athlete under 18
 * whose own login also holds a staff grant (`guardians.manage`, e.g. a 16-year-old front-desk
 * helper) can't record a guardian's consent on their own record, nor tick consents when linking a
 * guardian to it; other staff and the guardian still record for the child (unchanged).
 */
describe("an athlete who is also staff, under 18 (h5)", () => {
  it("can't record a guardian's consent on their own record, or tick it on a new link", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 16}-03-20`);
    const deskSelf = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.rootPath)],
      name: "Sara Desk",
      userID: newPublicId("user"),
    });
    await people.linkAthleteLogin(
      { athleteId: x.athleteId, userId: deskSelf.userID },
      { authData: W.owner },
    );
    const before = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    for (const granted of [true, false])
      expect(
        await refusal(
          people.setConsents(
            {
              idempotencyKey: idem(),
              athleteId: x.athleteId,
              consents: { photo: granted },
              guardianUserId: x.guardianId,
            },
            { authData: deskSelf },
          ),
        ),
      ).toMatch(/^permission_denied:people_only_athlete_s_guardians:/);
    const link = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: x.athleteId,
        guardian: { firstName: "Omar", lastName: "Haddad", email: `omar.${letters()}@example.com` },
        relationship: "father",
        consents: { photo: true, transport: true },
      } as never,
      { authData: deskSelf },
    );
    expect(link.consents).toMatchObject({ photo: false, transport: false });
    const after = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    expect(after.consents).toEqual(before.consents);
    // Other staff and the guardian still record for the child (unchanged).
    expect(
      await refusal(
        people.setConsents(
          {
            idempotencyKey: idem(),
            athleteId: x.athleteId,
            consents: { transport: true },
            guardianUserId: x.guardianId,
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("ok");
    expect(
      await refusal(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: x.athleteId, consents: { photo: false } },
          { authData: x.guardian },
        ),
      ),
    ).toBe("ok");
  });
});

/*
 * h5v: the athlete's own login linked as their own guardian (one account for the child and the
 * parent, or a link made by mistake) is still the child's login: under 18 it records no consent as
 * a guardian, staff can't record one in its name, and a link to it takes no ticks. The athlete's
 * other guardians and staff for them still record (unchanged).
 */
describe("the athlete's own login linked as their own guardian, under 18 (h5v)", () => {
  it("records no consent as a guardian, and staff record none in its name", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 16}-04-12`);
    // One account for the child and a parent. Hotfix #6: a guardian's account can no longer be
    // linked as the athlete's own login, so it happens the other way round: a parent's account
    // (claimed for another child) is linked as the athlete's own login, then as their guardian.
    const own = await athleteBorn(`${new Date().getUTCFullYear() - 9}-04-12`);
    const self = { guardianId: own.guardianId, guardian: own.guardian };
    await people.linkAthleteLogin(
      { athleteId: x.athleteId, userId: self.guardianId },
      { authData: W.owner },
    );
    const linked = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: x.athleteId,
        guardian: { userId: self.guardianId },
        relationship: "mother",
        consents: { photo: true, transport: true },
      } as never,
      { authData: W.frontDesk },
    );
    // h5v: a link to the athlete's own login takes no ticks.
    expect(linked.consents).toMatchObject({ photo: false, transport: false });
    const before = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    for (const granted of [true, false])
      expect(
        await refusal(
          people.setConsents(
            { idempotencyKey: idem(), athleteId: x.athleteId, consents: { photo: granted } },
            { authData: self.guardian },
          ),
        ),
      ).toMatch(/^permission_denied:people_only_athlete_s_guardians:/);
    expect(
      await refusal(
        people.setConsents(
          {
            idempotencyKey: idem(),
            athleteId: x.athleteId,
            consents: { transport: true },
            guardianUserId: self.guardianId,
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toMatch(/^permission_denied:people_only_athlete_s_guardians:/);
    // Staff linking that login again with ticks: the link stands, the ticks are not recorded.
    const again = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: x.athleteId,
        guardian: { userId: self.guardianId },
        relationship: "mother",
        consents: { photo: true, transport: true },
      } as never,
      { authData: W.frontDesk },
    );
    expect(again.consents).toMatchObject({ transport: false });
    const after = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    expect(after.consents).toEqual(before.consents);
    // Another guardian's link for the child still takes their ticks (unchanged).
    const other = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: x.athleteId,
        guardian: { firstName: "Omar", lastName: "Haddad", email: `omar.${letters()}@example.com` },
        relationship: "father",
        consents: { transport: true },
      } as never,
      { authData: W.frontDesk },
    );
    expect(other.consents).toMatchObject({ transport: true });
  });
});

/*
 * Hotfix #6 (ACA-2584): people answers whether the caller is the athlete's own login from the
 * stored login itself (`consentDecider.ownLogin`: any status, any age), for safety and wearables;
 * an archived athlete gets no new login, and neither does a login that is already one of the
 * athlete's guardians; re-addressing a family invite onto the athlete's own login carries no
 * consent tick across.
 */
describe("the athlete's own login (hotfix #6)", () => {
  const archive = (athleteId: string) =>
    people.setAthleteStatus(
      { idempotencyKey: idem(), id: athleteId, action: "archive", reason: "Moved away" },
      { authData: W.owner },
    );
  const loginAuth = () =>
    authAs({ tenantID: W.tenantId, grants: [], name: "Lina Self", userID: newPublicId("user") });
  const decider = (athleteId: string, who: AuthData) =>
    people.consentDecider({ athleteId }, { authData: who });

  it("consentDecider says ownLogin from the stored login: active, archived, linked while archived; nobody else", async () => {
    const x = await athleteBorn(`${new Date().getUTCFullYear() - 15}-02-14`);
    const login = loginAuth();
    await people.linkAthleteLogin(
      { athleteId: x.athleteId, userId: login.userID },
      { authData: W.owner },
    );
    expect(await decider(x.athleteId, login)).toEqual({
      guardianDecides: true,
      selfDecides: false,
      ownLogin: true,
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
    ).toMatch(/^failed_precondition:people_that_login_is_this_athlete_s_guardian:/);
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
    ).toMatch(/^failed_precondition:people_archived_athlete_gets_no_login:/);
    expect((await decider(x.athleteId, login)).ownLogin).toBe(false);
  });

  /** A 16-year-old whose only guardian has not claimed yet (the invite is open), ticks photo + medical. */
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
      givenName: "Lina",
      familyName: "Haddad",
      password: null,
      verified: true,
      sendVerification: false,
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
