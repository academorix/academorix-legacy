import { newPublicId, withTenant } from "@academorix/db";
import { CONSENT_CENTER_KINDS } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { ConsentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { ownLoginReads } from "../modules/read_model/services/core.service";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * Hotfix #6 (ACA-2584; development twin of main 5e0640ff95): an athlete's own login never decides
 * a consent as their guardian. An athlete aged 13 to 17 whose own login was linked while they were
 * archived: safety's copy of the login stays empty (people sends none for an athlete who has left),
 * so only people, from the stored login, knows the account is the athlete's own. Linked as their
 * guardian it still reads, but decides nothing as a guardian: no kind, yes or no, and no row. The
 * athlete's real guardian still decides. If people does not answer, no guardian decision is taken
 * (fails closed). People's answer is switched in this process (`ownLoginReads`); people's own test
 * covers `consentDecider.ownLogin`.
 */

let w: CareWorld;
const wasOwnLogin = ownLoginReads.ownLogin;
beforeAll(async () => {
  w = await careWorld("sfownl");
});
afterEach(() => {
  ownLoginReads.ownLogin = wasOwnLogin;
});

const rowsOf = async (athleteId: string) =>
  (
    await withTenant(await getOrm(), w.owner, (em) =>
      em.find(ConsentRow, { athleteId: athleteId as never }, { orderBy: { at: "asc" } }),
    )
  ).map((r) => ({ kind: r.kind, granted: r.granted, by: r.byUser }));

/**
 * An athlete whose own login (`athleteUserId`: safety's copy, null as after an archive) is also
 * their guardian, beside `w.guardian`.
 */
const selfGuardian = async (dateOfBirth: string, copied: boolean) => {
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
      athleteUserId: copied ? self.userID : null,
      guardians: [
        { userId: w.guardian.userID, name: "Sara Parent", isPrimary: true },
        { userId: self.userID, name: "Lina Haddad", isPrimary: false },
      ],
      teams: [],
    },
    { authData: w.owner },
  );
  ownLoginReads.ownLogin = async (a, athleteId) => athleteId === id && a.userID === self.userID;
  const decide = (who: AuthData, kind: string, granted: boolean) =>
    safety.setConsent({ idempotencyKey: idem(), athleteId: id, kind, granted }, { authData: who });
  return { id, self, decide };
};

describe("an athlete's own login linked as their guardian (hotfix #6)", () => {
  it("archived, at 15: decides no kind, yes or no, and no row is written; still reads; the real guardian decides", async () => {
    const x = await selfGuardian(`${new Date().getUTCFullYear() - 15}-05-02`, false);
    for (const kind of CONSENT_CENTER_KINDS)
      for (const granted of [true, false])
        expect(await code(x.decide(x.self, kind, granted))).toBe("not_found");
    expect(await rowsOf(x.id)).toEqual([]);
    expect(await code(safety.consentCenter({ athleteId: x.id }, { authData: x.self }))).toBe("ok");
    expect(await code(x.decide(w.guardian, "photo", true))).toBe("ok");
    expect((await rowsOf(x.id)).map((r) => r.by)).toEqual([w.guardian.userID]);
  });

  it("active, at 16 (safety's copy names the login): decides nothing as a guardian, no row", async () => {
    const x = await selfGuardian(`${new Date().getUTCFullYear() - 16}-03-09`, true);
    // Safety's own copy decides it: people is never asked about this login.
    const asked: string[] = [];
    ownLoginReads.ownLogin = async (a) => {
      asked.push(a.userID);
      return false;
    };
    for (const granted of [true, false])
      expect(await code(x.decide(x.self, "photo", granted))).toBe("not_found");
    expect(await rowsOf(x.id)).toEqual([]);
    expect(asked).not.toContain(x.self.userID);
    expect(await code(x.decide(w.guardian, "photo", true))).toBe("ok");
  });

  it("people not answering: no guardian decision is taken (fails closed), no row", async () => {
    const x = await selfGuardian(`${new Date().getUTCFullYear() - 14}-09-11`, false);
    ownLoginReads.ownLogin = async () => {
      throw new Error("people unreachable");
    };
    expect(await code(x.decide(x.self, "photo", true))).not.toBe("ok");
    expect(await code(x.decide(w.guardian, "photo", true))).not.toBe("ok");
    expect(await rowsOf(x.id)).toEqual([]);
  });

  it("a guardian who is not the athlete's own login is unchanged (people says no)", async () => {
    const x = await selfGuardian(`${new Date().getUTCFullYear() - 12}-01-20`, false);
    ownLoginReads.ownLogin = async () => false;
    expect(await code(x.decide(w.guardian, "video", true))).toBe("ok");
  });
});
