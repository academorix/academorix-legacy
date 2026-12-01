import { newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { ADULT_DECIDES_CONSENT } from "../../lib/adult-consent";
import { authAs, grant } from "../../lib/testing";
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
    // The guardian's account is also linked as the athlete's own login.
    await people.linkAthleteLogin(
      { athleteId: x.athleteId, userId: x.guardianId },
      { authData: W.owner },
    );
    const before = await people.athleteProfile({ id: x.athleteId }, { authData: W.owner });
    for (const granted of [true, false])
      expect(
        await refusal(
          people.setConsents(
            { idempotencyKey: idem(), athleteId: x.athleteId, consents: { photo: granted } },
            { authData: x.guardian },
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
            guardianUserId: x.guardianId,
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
        guardian: { userId: x.guardianId },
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
