import { withTenant } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { ConsentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { setRelationsForTests } from "../modules/wearables/access/athlete-access.policy";
import { consentGiverReads } from "../modules/wearables/access/consent-giver.policy";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { fakeFootbar, wearablesWorld, type WearablesWorld } from "../contracts/testing/test-world";

/*
 * Main hotfix #4 (R6, ACA-2584; development twin of main 2a494e4a73, 476fdba620 and 66d5600053):
 * the "Share Footbar data" consent from 18, with the flag `wearables.footbarConsentFromEighteen`
 * OFF (as production runs it). The athlete records it themself only from 18 by a readable birth
 * date; a guardian or staff only for a child; nobody while the age can't be read (fails closed). A
 * refused connect writes no consent row. People's answer is stubbed here (`consentGiverReads`;
 * people's `consentDecider` runs the shared rule tested in service-kit's adult-consent.test.ts).
 */

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? null];
  }
};

const reads = { ...consentGiverReads };

let w: WearablesWorld;
let guardian: AuthData;
let athlete: AuthData;
/** The athlete's own login that also holds `wearables.connect` through a staff grant. */
let athleteStaff: AuthData;
let relationsDown = false;

const ADULT = true;
const CHILD = false;
const NO_BIRTH_DATE = null;
const PEOPLE_DOWN = "down";

/** Flag off; people's answer about the athlete's age (adult, child, no birth date, or down). */
function age(answer: boolean | null | typeof PEOPLE_DOWN) {
  consentGiverReads.flag = async () => false;
  consentGiverReads.adult = async () => {
    if (answer === PEOPLE_DOWN) throw new Error("people unreachable");
    return answer;
  };
  consentGiverReads.ownLogin = async () => false;
}

const connect = (who: AuthData) =>
  wearables.connectFootbar(
    { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
    { authData: who },
  );

async function grantedBy(): Promise<string[]> {
  return (
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(ConsentRow, { athleteId: w.athleteId as never }),
    )
  ).map((c) => c.grantedBy as string);
}

const ADULT_REFUSED = ["permission_denied", "wearables_adult_athlete_decides"];
const AGE_UNREADABLE = ["failed_precondition", "wearables_consent_age_unreadable"];

beforeAll(async () => {
  setFootbarFetchForTests(fakeFootbar().fetch);
  w = await wearablesWorld("wac");
  const root = w.teamPath.split(".")[0]!;
  guardian = authAs({ tenantID: w.tenantId, grants: [grant("guardian", root)], name: "Gina" });
  athlete = authAs({ tenantID: w.tenantId, grants: [grant("athlete", root)], name: "Adam" });
  athleteStaff = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", root), grant("admin", root)],
    name: "Asma",
  });
  setRelationsForTests((a) => {
    if (relationsDown) throw new Error("people unreachable");
    return a.userID === guardian.userID
      ? { childIds: [w.athleteId], athleteId: null }
      : a.userID === athlete.userID || a.userID === athleteStaff.userID
        ? { childIds: [], athleteId: w.athleteId }
        : {};
  });
});
afterEach(() => {
  Object.assign(consentGiverReads, reads);
  relationsDown = false;
});
afterAll(() => {
  setRelationsForTests(null);
  setFootbarFetchForTests(null);
});

describe("Footbar consent from 18, flag off (main hotfix #4, R6)", () => {
  it("a guardian of an athlete aged 18 or over is refused, and no consent row is written", async () => {
    age(ADULT);
    const before = (await grantedBy()).length;
    expect(await refusal(connect(guardian))).toEqual(ADULT_REFUSED);
    expect((await grantedBy()).length).toBe(before);
    const v = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: guardian });
    expect(v.canConnect).toBe(false);
  });

  it("no readable birth date: the guardian and the athlete themself are refused (fails closed), no row", async () => {
    age(NO_BIRTH_DATE);
    const before = (await grantedBy()).length;
    expect(await refusal(connect(guardian))).toEqual(AGE_UNREADABLE);
    expect(await refusal(connect(athlete))).toEqual(AGE_UNREADABLE);
    expect((await grantedBy()).length).toBe(before);
  });

  it("people does not answer: refused (fails closed), no row", async () => {
    age(PEOPLE_DOWN);
    const before = (await grantedBy()).length;
    expect(await refusal(connect(guardian))).toEqual(AGE_UNREADABLE);
    expect(await refusal(connect(athlete))).toEqual(AGE_UNREADABLE);
    expect((await grantedBy()).length).toBe(before);
  });

  it("the adult athlete connects for themself: the consent is theirs", async () => {
    age(ADULT);
    const v = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: athlete });
    expect(v.canConnect).toBe(true);
    expect(await refusal(connect(athlete))).toEqual(["ok", null]);
    expect(await grantedBy()).toContain(athlete.userID);
  });

  it("a child's own login still can't connect (unchanged); their guardian can", async () => {
    age(CHILD);
    expect((await refusal(connect(athlete)))[0]).toBe("permission_denied");
    expect(await refusal(connect(guardian))).toEqual(["ok", null]);
    expect(await grantedBy()).toContain(guardian.userID);
  });

  it("staff recording it for an athlete aged 18 or over are refused, and no row is written", async () => {
    age(ADULT);
    const before = (await grantedBy()).length;
    expect(await refusal(connect(w.owner))).toEqual(ADULT_REFUSED);
    expect((await grantedBy()).length).toBe(before);
  });

  it("staff: no readable birth date or people down refuses (fails closed), no row", async () => {
    const before = (await grantedBy()).length;
    age(NO_BIRTH_DATE);
    expect(await refusal(connect(w.owner))).toEqual(AGE_UNREADABLE);
    age(PEOPLE_DOWN);
    expect(await refusal(connect(w.owner))).toEqual(AGE_UNREADABLE);
    expect((await grantedBy()).length).toBe(before);
  });

  it("staff recording it for a child is unchanged", async () => {
    age(CHILD);
    expect(await refusal(connect(w.owner))).toEqual(["ok", null]);
    expect(await grantedBy()).toContain(w.owner.userID);
  });

  it("h5: a minor holding a staff grant can't record their own consent, and no row is written", async () => {
    age(CHILD);
    const before = (await grantedBy()).length;
    expect(await refusal(connect(athleteStaff))).toEqual([
      "permission_denied",
      "wearables_guardian_decides",
    ]);
    expect((await grantedBy()).length).toBe(before);
  });

  it("h5: a minor without a grant can't record their own consent, and no row is written", async () => {
    age(CHILD);
    const before = (await grantedBy()).length;
    expect((await refusal(connect(athlete)))[0]).toBe("permission_denied");
    expect((await grantedBy()).length).toBe(before);
  });

  it("h5: the adult athlete holding a staff grant records their own consent", async () => {
    age(ADULT);
    expect(await refusal(connect(athleteStaff))).toEqual(["ok", null]);
    expect(await grantedBy()).toContain(athleteStaff.userID);
  });

  it("h5: relationships unreadable: refused (fails closed, never read as staff), no row", async () => {
    age(CHILD);
    relationsDown = true;
    const before = (await grantedBy()).length;
    expect(await refusal(connect(athleteStaff))).toEqual(AGE_UNREADABLE);
    expect(await refusal(connect(w.owner))).toEqual(AGE_UNREADABLE);
    expect((await grantedBy()).length).toBe(before);
  });

  it("an outsider still learns nothing (not_found before any age read)", async () => {
    age(PEOPLE_DOWN);
    consentGiverReads.adult = async () => {
      throw new Error("must not be asked");
    };
    expect((await refusal(connect(w.stranger)))[0]).toBe("not_found");
  });
});
