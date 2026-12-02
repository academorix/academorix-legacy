import { newPublicId, withTenant } from "@academorix/db";
import { CONSENT_CENTER_KINDS, stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import {
  ADULT_DECIDES_CONSENT,
  CONSENT_AGE_UNREADABLE,
} from "../../../../platform/service-kit/adult-consent";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { ADULT_DECIDES_AI } from "../modules/read_model/services/core.service";
import { ConsentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { athleteOwnLoginGate } from "../modules/safety/services/own-login-flag";
import { careWorld, type CareWorld } from "./test-world";

/*
 * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov; main hotfix 1 Dec): from the athlete's 18th birthday a
 * guardian records or changes no consent kind for them; only the athlete's own decision counts. A
 * missing birth date refuses the guardian too (fails closed). Decisions already on record are not
 * changed. The age is counted on UTC calendar days (`guardianDecidesConsent`): refused from 00:00
 * UTC on the 18th birthday, allowed the day before.
 *
 * Development (ACA-2584 p1): R6 alone, so `identity.athleteOwnLogin` (ACA-2775) is off here; with it
 * on, a guardian of an adult neither reads nor decides (adult-consent-owner.test.ts).
 */

let w: CareWorld;
const wasFlag = athleteOwnLoginGate.flag;
beforeAll(async () => {
  athleteOwnLoginGate.flag = async () => false;
  w = await careWorld("sfadult");
});
afterAll(() => {
  athleteOwnLoginGate.flag = wasFlag;
});

/** The birth date of someone whose 18th birthday is `days` from today, UTC (negative: past). */
const dob18 = (days: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
};

/** One athlete with an own login and `w.guardian` as their guardian; `sync` sets the birth date. */
const athlete = () => {
  const id = newPublicId("athlete");
  const self = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", w.rootPath)],
    name: "Lina Haddad",
  });
  const sync = (dateOfBirth: string) =>
    safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: "Lina",
        lastName: "Haddad",
        dateOfBirth,
        athleteUserId: self.userID,
        guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
        teams: [],
      },
      { authData: w.owner },
    );
  const decide = (who: typeof w.guardian, kind: string, granted: boolean) =>
    safety.setConsent({ idempotencyKey: idem(), athleteId: id, kind, granted }, { authData: who });
  return { id, self, sync, decide };
};

/** "ok", or the refusal as `code:stableCode:message`. */
const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: unknown };
    return `${err.code}:${stableCodeIn(err.details)}:${err.message}`;
  }
};
const REFUSED = `failed_precondition:safety_adult_decides_consent:${ADULT_DECIDES_CONSENT}`;
const REFUSED_AI = `failed_precondition:safety_adult_decides_ai:${ADULT_DECIDES_AI}`;
/** An unknown age is its own reason (CTO 2 Dec), never the adult one. */
const REFUSED_AGE_UNKNOWN = `failed_precondition:safety_consent_age_unreadable:${CONSENT_AGE_UNREADABLE}`;

const rowsOf = async (athleteId: string) =>
  (
    await withTenant(await getOrm(), w.owner, (em) =>
      em.find(ConsentRow, { athleteId: athleteId as never }, { orderBy: { at: "asc" } }),
    )
  ).map((r) => ({ id: r.id, kind: r.kind, granted: r.granted, by: r.byUser, at: r.at }));

describe("consent from 18 (R6)", () => {
  it("a guardian decides every kind at 17; from 18 none, yes or no, and nothing on record changes", async () => {
    const x = athlete();
    await x.sync(dob18(10));
    for (const kind of CONSENT_CENTER_KINDS)
      expect(await outcome(x.decide(w.guardian, kind, true))).toBe("ok");
    const before = await rowsOf(x.id);
    expect(before).toHaveLength(CONSENT_CENTER_KINDS.length);

    await x.sync(dob18(-10));
    for (const kind of CONSENT_CENTER_KINDS)
      for (const granted of [true, false])
        expect(await outcome(x.decide(w.guardian, kind, granted))).toBe(
          kind === "ai" ? REFUSED_AI : REFUSED,
        );
    // The rows from the athlete's childhood are kept exactly as they were.
    expect(await rowsOf(x.id)).toEqual(before);
    // The guardian still reads, and their childhood answer stands until the athlete answers.
    const centre = await safety.consentCenter({ athleteId: x.id }, { authData: w.guardian });
    expect(centre.current.data_sharing.granted).toBe(true);
    expect(centre.current.medical_sharing.granted).toBe(true);
  });

  it("the adult decides every kind for themself, and their own answer is the one in force", async () => {
    const x = athlete();
    await x.sync(dob18(10));
    expect(await outcome(x.decide(w.guardian, "data_sharing", true))).toBe("ok");
    await x.sync(`${new Date().getUTCFullYear() - 20}-01-15`);
    for (const kind of CONSENT_CENTER_KINDS)
      expect(await outcome(x.decide(x.self, kind, false))).toBe("ok");
    const own = await safety.consentCenter({ athleteId: x.id }, { authData: x.self });
    for (const kind of CONSENT_CENTER_KINDS) expect(own.current[kind].granted).toBe(false);
    expect(await outcome(x.decide(x.self, "data_sharing", true))).toBe("ok");
    const after = await safety.consentCenter({ athleteId: x.id }, { authData: w.guardian });
    expect(after.current.data_sharing).toMatchObject({ granted: true, byName: "Lina Haddad" });
  });

  it("the birthday boundary: allowed the day before the 18th birthday, refused on it (UTC)", async () => {
    const x = athlete();
    await x.sync(dob18(1));
    expect(await outcome(x.decide(w.guardian, "photo", true))).toBe("ok");
    expect(await outcome(x.decide(w.guardian, "ai", true))).toBe("ok");
    await x.sync(dob18(0));
    expect(await outcome(x.decide(w.guardian, "photo", false))).toBe(REFUSED);
    expect(await outcome(x.decide(w.guardian, "marketing", true))).toBe(REFUSED);
    expect(await outcome(x.decide(w.guardian, "ai", false))).toBe(REFUSED_AI);
    // On the birthday itself the athlete decides.
    expect(await outcome(x.decide(x.self, "photo", false))).toBe("ok");
  });

  it("no birth date: the guardian is refused (fails closed, its own code) and still reads", async () => {
    const x = athlete();
    await x.sync("");
    for (const kind of ["photo", "medical_sharing", "marketing", "video", "ai"])
      expect(await outcome(x.decide(w.guardian, kind, true))).toBe(REFUSED_AGE_UNKNOWN);
    expect(await rowsOf(x.id)).toEqual([]);
    expect(await outcome(safety.consentCenter({ athleteId: x.id }, { authData: w.guardian }))).toBe(
      "ok",
    );
    // An own login is no proof of age either: nobody decides until the birth date is known.
    expect(await outcome(x.decide(x.self, "photo", true))).toMatch(/^not_found:/);
  });

  it("under 18 nothing changes: the guardian decides, the athlete does not", async () => {
    const x = athlete();
    await x.sync(`${new Date().getUTCFullYear() - 15}-06-30`);
    expect(await outcome(x.decide(w.guardian, "photo", true))).toBe("ok");
    expect(await outcome(x.decide(w.guardian, "ai", false))).toBe("ok");
    expect(await outcome(x.decide(x.self, "photo", false))).toMatch(/^not_found:/);
  });
});
