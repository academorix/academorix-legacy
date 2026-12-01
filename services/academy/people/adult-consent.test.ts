import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { ADULT_DECIDES_CONSENT } from "../../lib/adult-consent";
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
