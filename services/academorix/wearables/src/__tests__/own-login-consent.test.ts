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
 * Hotfix #6 (ACA-2584; development twin of main 5e0640ff95): an athlete aged 13 to 17 whose own
 * login was linked while they were archived is not "the athlete" to `relationships` (athleteId
 * null), but people still knows the login as theirs (`consentDecider.ownLogin`, from the stored
 * login). Linked as their guardian, or holding `wearables.connect` through a staff grant, it records
 * no Footbar consent for them, flag `wearables.footbarConsentFromEighteen` on or off: only the
 * athlete decides, from 18. Their real guardian and (flag off) staff for the child still record it.
 * The flag, the age and people's answer are switched in this process (`consentGiverReads`).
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

const fb = fakeFootbar();
const reads = { ...consentGiverReads };

let w: WearablesWorld;
let guardian: AuthData;
/** The athlete's own login, archived, linked as their guardian. */
let ownGuardian: AuthData;
/** The same kind of login holding `wearables.connect` through a staff grant. */
let ownStaff: AuthData;

/** Flag on or off; the athlete adult or under 18; people answering about the own login or not. */
function rule(on: boolean, adult: boolean, peopleAnswers = true) {
  consentGiverReads.flag = async () => on;
  consentGiverReads.adult = async () => adult;
  consentGiverReads.ownLogin = async (_id, a) => {
    if (!peopleAnswers) throw new Error("people unreachable");
    return a.userID === ownGuardian.userID || a.userID === ownStaff.userID;
  };
}

const connect = (a: AuthData) =>
  wearables.connectFootbar(
    { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
    { authData: a },
  );

async function grantedBy(): Promise<string[]> {
  return (
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(ConsentRow, { athleteId: w.athleteId as never }),
    )
  ).map((c) => c.grantedBy as string);
}

beforeAll(async () => {
  setFootbarFetchForTests(fb.fetch);
  w = await wearablesWorld("wol");
  const root = w.teamPath.split(".")[0]!;
  guardian = authAs({ tenantID: w.tenantId, grants: [grant("guardian", root)], name: "Gina" });
  ownGuardian = authAs({ tenantID: w.tenantId, grants: [grant("guardian", root)], name: "Odai" });
  ownStaff = authAs({ tenantID: w.tenantId, grants: [grant("admin", root)], name: "Ola" });
  setRelationsForTests((a) =>
    a.userID === guardian.userID || a.userID === ownGuardian.userID
      ? { childIds: [w.athleteId], athleteId: null }
      : {},
  );
});
afterEach(() => Object.assign(consentGiverReads, reads));
afterAll(() => {
  setRelationsForTests(null);
  setFootbarFetchForTests(null);
});

const REFUSED = ["permission_denied", "wearables_guardian_decides"];
const UNKNOWN = ["failed_precondition", "wearables_consent_giver_unknown"];

describe("the athlete's own login, archived, as their guardian or with a staff grant (hotfix #6)", () => {
  for (const on of [true, false])
    describe(`flag ${on ? "on" : "off"}`, () => {
      it("under 18, linked as their own guardian: refused, no row; their real guardian still records it", async () => {
        rule(on, false);
        expect(await refusal(connect(ownGuardian))).toEqual(REFUSED);
        expect(await grantedBy()).not.toContain(ownGuardian.userID);
        expect(await refusal(connect(guardian))).toEqual(["ok", null]);
        expect(await grantedBy()).toContain(guardian.userID);
      });

      it("under 18, holding wearables.connect through a staff grant: refused, no row", async () => {
        rule(on, false);
        const before = (await grantedBy()).length;
        expect(await refusal(connect(ownStaff))).toEqual(REFUSED);
        expect((await grantedBy()).length).toBe(before);
      });

      it("people not answering: refused as unknown, never as a guardian or staff, no row", async () => {
        rule(on, false, false);
        const before = (await grantedBy()).length;
        for (const who of [ownGuardian, ownStaff])
          expect(await refusal(connect(who))).toEqual(UNKNOWN);
        expect((await grantedBy()).length).toBe(before);
      });

      it("from 18 the same login records it as the athlete themself", async () => {
        rule(on, true);
        expect(await refusal(connect(ownStaff))).toEqual(["ok", null]);
        expect(await grantedBy()).toContain(ownStaff.userID);
      });

      it("the view says it can't connect under 18", async () => {
        rule(on, false);
        const v = await wearables.footbarStatus(
          { athleteId: w.athleteId },
          { authData: ownGuardian },
        );
        expect(v.canConnect).toBe(false);
      });
    });

  it("flag off: staff for the child still record it (unchanged; people says not their own login)", async () => {
    rule(false, false);
    expect(await refusal(connect(w.owner))).toEqual(["ok", null]);
    expect(await grantedBy()).toContain(w.owner.userID);
  });

  it("flag on: a guardian of the adult (not their own login) is still refused (unchanged)", async () => {
    rule(true, true);
    expect(await refusal(connect(guardian))).toEqual([
      "permission_denied",
      "wearables_adult_athlete_decides",
    ]);
  });
});
