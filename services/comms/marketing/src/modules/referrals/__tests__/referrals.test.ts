import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, people, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import { getOrm } from "../../../database/orm";
import { codeFor, qualify, recordReferral } from "../listeners/referrals";

/*
 * Row 15.25: a code placed with a new family records one referral; it qualifies on the new
 * family's first payment; both rewards are then owed until staff apply them; another academy
 * sees none of it.
 */

let A: TestWorld;
let B: TestWorld;
let referrer: string;
let referee: string;
let other: string;

const inA = async <T>(fn: (em: EntityManager) => Promise<T>): Promise<T> =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, fn);

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

beforeAll(async () => {
  A = await buildTestWorld("rfa");
  B = await buildTestWorld("rfb");
  const g = async () =>
    (await people.createAthlete(draft(A.teams.u10.id) as never, { authData: A.frontDesk }))
      .guardians[0]!.userId;
  referrer = await g();
  referee = await g();
  other = await g();
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "marketing.referralsEnabled", value: true },
    { authData: A.owner },
  );
});

describe("referral programme", () => {
  it("is off by default: no code is handed out", async () => {
    const mine = await marketing.myReferral({ authData: B.owner });
    expect(mine).toMatchObject({ enabled: false, code: null, rewardMonths: 1 });
  });

  it("gives a family one stable code", async () => {
    const c1 = await inA((em) => codeFor(em, fromPublicId("user", referrer)));
    const c2 = await inA((em) => codeFor(em, fromPublicId("user", referrer)));
    expect(c1).toMatch(/^[A-Z2-9]{8}$/);
    expect(c2).toBe(c1);
  });

  it("refuses unknown codes and self-referral", async () => {
    const own = await inA((em) => codeFor(em, fromPublicId("user", referrer)));
    expect(
      await inA((em) =>
        recordReferral(em, {
          referralCode: "ZZZZZZZZ",
          athleteId: "ath_x",
          guardians: [{ userId: other, isPrimary: true }],
        }),
      ),
    ).toBeNull();
    expect(
      await inA((em) =>
        recordReferral(em, {
          referralCode: own,
          athleteId: "ath_x",
          guardians: [{ userId: referrer, isPrimary: true }],
        }),
      ),
    ).toBeNull();
  });

  it("records once, qualifies on payment, and rewards both sides", async () => {
    const own = await inA((em) => codeFor(em, fromPublicId("user", referrer)));
    const id = await inA((em) =>
      recordReferral(em, {
        referralCode: own.toLowerCase(),
        athleteId: "ath_y",
        guardians: [{ userId: referee, isPrimary: true }],
      }),
    );
    expect(id).toMatch(/^rfr_/);
    // A second registration by the same family is not a second referral.
    expect(
      await inA((em) =>
        recordReferral(em, {
          referralCode: own,
          athleteId: "ath_z",
          guardians: [{ userId: referee, isPrimary: true }],
        }),
      ),
    ).toBeNull();

    let list = await marketing.referrals({}, { authData: A.owner });
    expect(list.items.find((r) => r.id === id)?.status).toBe("pending");

    expect(await inA((em) => qualify(em, fromPublicId("user", referee), "inv_1"))).toBe(id);
    expect(await inA((em) => qualify(em, fromPublicId("user", referee), "inv_2"))).toBeNull();

    list = await marketing.referrals({ status: "owed" }, { authData: A.owner });
    const row = list.items.find((r) => r.id === id)!;
    expect(row).toMatchObject({
      status: "qualified",
      referrerReward: "owed",
      refereeReward: "owed",
    });
    expect(list.totals.rewardsOwed).toBeGreaterThanOrEqual(2);

    const applied = await marketing.applyReferralReward(
      { idempotencyKey: idem(), referralId: id!, side: "referrer", version: row.version },
      { authData: A.owner },
    );
    expect(applied.referrerReward).toBe("applied");
    // Applying again is a no-op.
    const again = await marketing.applyReferralReward(
      { idempotencyKey: idem(), referralId: id!, side: "referrer", version: 0 },
      { authData: A.owner },
    );
    expect(again.referrerReward).toBe("applied");

    // Tenant isolation: B sees nothing and can't touch A's referral.
    expect((await marketing.referrals({}, { authData: B.owner })).items).toEqual([]);
    expect(
      await code(
        marketing.applyReferralReward(
          { idempotencyKey: idem(), referralId: id!, side: "referee", version: applied.version },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("the family reads its own code and counts", async () => {
    const mine = await marketing.myReferral({ authData: A.owner });
    expect(mine.enabled).toBe(true);
    expect(mine.code).toMatch(/^[A-Z2-9]{8}$/);
    expect(mine.rewardMonths).toBe(1);
  });
});
