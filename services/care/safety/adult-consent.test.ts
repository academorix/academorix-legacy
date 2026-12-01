import { newPublicId, withTenant } from "@academorix/db";
import { CONSENT_CENTER_KINDS, stableCodeIn } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { ADULT_DECIDES_CONSENT } from "../../lib/adult-consent";
import { authAs, grant, idem } from "../../lib/testing";
import { ADULT_DECIDES_AI, setOwnLoginCheckForTests } from "./core";
import { ConsentRow } from "./entities";
import { getOrm } from "./orm";
import { careWorld, type CareWorld } from "./test-world";

/*
 * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov; main hotfix 1 Dec): from the athlete's 18th birthday a
 * guardian records or changes no consent kind for them; only the athlete's own decision counts. A
 * missing birth date refuses the guardian too (fails closed). Decisions already on record are not
 * changed. The age is counted on UTC calendar days (`guardianDecidesConsent`): refused from 00:00
 * UTC on the 18th birthday, allowed the day before.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("sfadult");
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

  it("no birth date: the guardian is refused (fails closed) and still reads", async () => {
    const x = athlete();
    await x.sync("");
    for (const kind of ["photo", "medical_sharing", "marketing", "video"])
      expect(await outcome(x.decide(w.guardian, kind, true))).toBe(REFUSED);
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

/*
 * h5 / h5v: under 18 the athlete's own login decides no consent, whatever else it is: a login that
 * also holds staff grants, or one linked as the athlete's own guardian (one account for the child
 * and the parent). It still reads as a guardian; the athlete's other guardian still decides. From
 * 18 the same login decides as the athlete themself.
 */
describe("the athlete's own login under 18, with a staff grant or linked as their own guardian (h5v)", () => {
  /** An athlete whose own login holds `grants` and is also one of their guardians. */
  const selfGuardian = (grants: ReturnType<typeof grant>[]) => {
    const id = newPublicId("athlete");
    const self = authAs({ tenantID: w.tenantId, grants, name: "Lina Haddad" });
    const sync = (dateOfBirth: string) =>
      safety.syncAthlete(
        {
          athleteId: id,
          scopePath: w.u10.path,
          firstName: "Lina",
          lastName: "Haddad",
          dateOfBirth,
          athleteUserId: self.userID,
          guardians: [
            { userId: w.guardian.userID, name: "Sara Parent", isPrimary: true },
            { userId: self.userID, name: "Lina Haddad", isPrimary: false },
          ],
          teams: [],
        },
        { authData: w.owner },
      );
    const decide = (who: typeof w.guardian, kind: string, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted },
        { authData: who },
      );
    return { id, self, sync, decide };
  };

  it("under 18 decides no kind, yes or no, and no row is written; reads; the other guardian decides", async () => {
    const x = selfGuardian([grant("athlete", w.rootPath), grant("admin", w.rootPath)]);
    await x.sync(`${new Date().getUTCFullYear() - 16}-03-20`);
    for (const kind of CONSENT_CENTER_KINDS)
      for (const granted of [true, false])
        expect(await outcome(x.decide(x.self, kind, granted))).toMatch(/^not_found:/);
    expect(await rowsOf(x.id)).toEqual([]);
    expect(await outcome(safety.consentCenter({ athleteId: x.id }, { authData: x.self }))).toBe(
      "ok",
    );
    expect(await outcome(x.decide(w.guardian, "photo", true))).toBe("ok");
  });

  it("the day before the 18th birthday refused, on it the same login decides as the athlete (UTC)", async () => {
    const x = selfGuardian([grant("athlete", w.rootPath)]);
    await x.sync(dob18(1));
    expect(await outcome(x.decide(x.self, "photo", true))).toMatch(/^not_found:/);
    await x.sync(dob18(0));
    expect(await outcome(x.decide(x.self, "photo", true))).toBe("ok");
    expect(await outcome(x.decide(w.guardian, "photo", false))).toBe(REFUSED);
  });

  it("no birth date: the self-linked login decides nothing", async () => {
    const x = selfGuardian([grant("athlete", w.rootPath)]);
    await x.sync("");
    expect(await outcome(x.decide(x.self, "photo", true))).toMatch(/^not_found:/);
    expect(await rowsOf(x.id)).toEqual([]);
  });
});

/*
 * Hotfix #6 (ACA-2584): an athlete aged 13 to 17 whose own login was linked while they were
 * archived. Safety's copy of the login stays empty (people sends none for an archived athlete), so
 * only people, from the stored login, knows the account is the athlete's own. Linked as their
 * guardian it still reads, but decides nothing as a guardian: no kind, yes or no, and no row. The
 * athlete's real guardian still decides. If people does not answer, no guardian decision is taken
 * (fails closed). People's answer is stubbed here; people's own test covers `ownLogin`.
 */
describe("an archived athlete's own login linked as their guardian (hotfix #6)", () => {
  afterEach(() => setOwnLoginCheckForTests(null));

  /** An athlete whose own login (unknown to safety, as after an archive) is also their guardian. */
  const archivedSelfGuardian = async (dateOfBirth: string) => {
    const id = newPublicId("athlete");
    const self = authAs({
      tenantID: w.tenantId,
      grants: [grant("guardian", w.rootPath)],
      name: "Lina Haddad",
    });
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: "Lina",
        lastName: "Haddad",
        dateOfBirth,
        athleteUserId: null,
        guardians: [
          { userId: w.guardian.userID, name: "Sara Parent", isPrimary: true },
          { userId: self.userID, name: "Lina Haddad", isPrimary: false },
        ],
        teams: [],
      },
      { authData: w.owner },
    );
    setOwnLoginCheckForTests(async (a, athleteId) => athleteId === id && a.userID === self.userID);
    const decide = (who: typeof w.guardian, kind: string, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted },
        { authData: who },
      );
    return { id, self, decide };
  };

  it("at 15 decides no kind, yes or no, and no row is written; still reads; the real guardian decides", async () => {
    const x = await archivedSelfGuardian(`${new Date().getUTCFullYear() - 15}-05-02`);
    for (const kind of CONSENT_CENTER_KINDS)
      for (const granted of [true, false])
        expect(await outcome(x.decide(x.self, kind, granted))).toMatch(/^not_found:/);
    expect(await rowsOf(x.id)).toEqual([]);
    expect(await outcome(safety.consentCenter({ athleteId: x.id }, { authData: x.self }))).toBe(
      "ok",
    );
    expect(await outcome(x.decide(w.guardian, "photo", true))).toBe("ok");
    expect((await rowsOf(x.id)).map((r) => r.by)).toEqual([w.guardian.userID]);
  });

  it("people not answering: no guardian decision is taken (fails closed), no row", async () => {
    const x = await archivedSelfGuardian(`${new Date().getUTCFullYear() - 14}-09-11`);
    setOwnLoginCheckForTests(async () => {
      throw new Error("people unreachable");
    });
    expect(await outcome(x.decide(x.self, "photo", true))).not.toBe("ok");
    expect(await outcome(x.decide(w.guardian, "photo", true))).not.toBe("ok");
    expect(await rowsOf(x.id)).toEqual([]);
  });

  it("a guardian who is not the athlete's own login is unchanged (people says no)", async () => {
    const x = athlete();
    await x.sync(`${new Date().getUTCFullYear() - 12}-01-20`);
    setOwnLoginCheckForTests(async () => false);
    expect(await outcome(x.decide(w.guardian, "video", true))).toBe("ok");
  });
});
