import { withTenant } from "@academorix/db";
import { FOOTBAR_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { ADULT_DECIDES_CONSENT } from "../../../../lib/adult-consent";
import { authAs, grant, idem } from "../../../../lib/testing";
import { ConsentRow } from "../../entities";
import { getOrm } from "../../orm";
import { setConsentDeciderForTests } from "../modules/wearables/access/adult-consent.policy";
import { setRelationsForTests } from "../modules/wearables/access/athlete-access.policy";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { fakeFootbar, wearablesWorld, type WearablesWorld } from "../contracts/testing/test-world";

/*
 * R6 (ACA-2584, main hotfix h3, staff folded in by h4): the "Share Footbar data" consent from 18.
 * A guardian's or staff's consent is taken only for a child by a readable birth date (people's
 * `consentDecider`, read at connect time); the adult athlete connects for themself; people not answering refuses (fails closed). A
 * refused connect writes no consent row. People's answer is stubbed here (`consentDecider` itself
 * runs the shared rule tested in lib/adult-consent.test.ts).
 */

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return { code: "ok", message: "" };
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: { code?: string } };
    return { code: err.code ?? String(e), message: err.message ?? "", detail: err.details?.code };
  }
};

let w: WearablesWorld;
let guardian: AuthData;
let athlete: AuthData;

const CHILD = { guardianDecides: true, selfDecides: false };
const ADULT = { guardianDecides: false, selfDecides: true };
const NO_BIRTH_DATE = { guardianDecides: false, selfDecides: false };

const connect = (who: AuthData) =>
  wearables.connectFootbar(
    {
      idempotencyKey: idem(),
      athleteId: w.athleteId,
      consent: true,
      shownTextVersion: FOOTBAR_CONSENT_TEXT_VERSION,
    },
    { authData: who },
  );

async function consentRows(): Promise<{ grantedBy: string }[]> {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(ConsentRow, { athleteId: w.athleteId as never }),
  );
}

beforeAll(async () => {
  w = await wearablesWorld("wac");
  const root = w.teamPath.slice(0, w.teamPath.lastIndexOf("."));
  guardian = authAs({ tenantID: w.tenantId, grants: [grant("guardian", root)], name: "Gina" });
  athlete = authAs({ tenantID: w.tenantId, grants: [grant("athlete", root)], name: "Adam" });
  setRelationsForTests((a) =>
    a.userID === guardian.userID
      ? { childIds: [w.athleteId], athleteId: null }
      : a.userID === athlete.userID
        ? { childIds: [], athleteId: w.athleteId }
        : {},
  );
  setFootbarFetchForTests(fakeFootbar().fetch);
});
afterEach(() => setConsentDeciderForTests(null));
afterAll(() => {
  setRelationsForTests(null);
  setFootbarFetchForTests(null);
});

describe("Footbar consent from 18 (R6)", () => {
  it("a guardian of an athlete aged 18 or over is refused, and no consent row is written", async () => {
    setConsentDeciderForTests(async () => ADULT);
    const before = (await consentRows()).length;
    const r = await failure(connect(guardian));
    expect(r.code).toBe("permission_denied");
    expect(r.message).toBe(ADULT_DECIDES_CONSENT);
    expect(r.detail ?? "wearables_adult_decides_consent").toBe("wearables_adult_decides_consent");
    expect((await consentRows()).length).toBe(before);
  });

  it("no readable birth date: the guardian is refused (fails closed), no row", async () => {
    setConsentDeciderForTests(async () => NO_BIRTH_DATE);
    const before = (await consentRows()).length;
    expect((await failure(connect(guardian))).code).toBe("permission_denied");
    expect((await failure(connect(athlete))).code).toBe("permission_denied");
    expect((await consentRows()).length).toBe(before);
  });

  it("people does not answer: refused (fails closed), no row", async () => {
    setConsentDeciderForTests(async () => {
      throw new Error("people unreachable");
    });
    const before = (await consentRows()).length;
    expect((await failure(connect(guardian))).code).toBe("failed_precondition");
    expect((await failure(connect(athlete))).code).toBe("failed_precondition");
    expect((await consentRows()).length).toBe(before);
  });

  it("the adult athlete connects for themself: the consent is theirs", async () => {
    setConsentDeciderForTests(async () => ADULT);
    const r = await connect(athlete);
    expect(r.authorizeUrl).toBeTruthy();
    const rows = await consentRows();
    expect(rows.some((c) => c.grantedBy === athlete.userID)).toBe(true);
  });

  it("a child's own login still can't connect (unchanged); their guardian can", async () => {
    setConsentDeciderForTests(async () => CHILD);
    expect((await failure(connect(athlete))).code).toBe("permission_denied");
    const r = await connect(guardian);
    expect(r.authorizeUrl).toBeTruthy();
    const rows = await consentRows();
    expect(rows.some((c) => c.grantedBy === guardian.userID)).toBe(true);
  });

  it("staff recording it for an athlete aged 18 or over are refused, and no row is written", async () => {
    setConsentDeciderForTests(async () => ADULT);
    const before = (await consentRows()).length;
    const r = await failure(connect(w.owner));
    expect(r.code).toBe("permission_denied");
    expect(r.message).toBe(ADULT_DECIDES_CONSENT);
    expect(r.detail ?? "wearables_adult_decides_consent").toBe("wearables_adult_decides_consent");
    expect((await consentRows()).length).toBe(before);
  });

  it("staff: no readable birth date or people down refuses (fails closed), no row", async () => {
    const before = (await consentRows()).length;
    setConsentDeciderForTests(async () => NO_BIRTH_DATE);
    expect((await failure(connect(w.owner))).code).toBe("permission_denied");
    setConsentDeciderForTests(async () => {
      throw new Error("people unreachable");
    });
    expect((await failure(connect(w.owner))).code).toBe("failed_precondition");
    expect((await consentRows()).length).toBe(before);
  });

  it("staff recording it for a child is unchanged", async () => {
    setConsentDeciderForTests(async () => CHILD);
    const r = await connect(w.owner);
    expect(r.authorizeUrl).toBeTruthy();
    const rows = await consentRows();
    expect(rows.some((c) => c.grantedBy === w.owner.userID)).toBe(true);
  });

  it("an outsider still learns nothing (not_found before any age read)", async () => {
    setConsentDeciderForTests(async () => {
      throw new Error("must not be asked");
    });
    expect((await failure(connect(w.stranger))).code).toBe("not_found");
  });
});
