import { withTenant } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import { idem } from "../../lib/testing";
import { setFootbarFetchForTests } from "./config";
import { handleFootbarCallback } from "./connect";
import { ConnectionRow, SessionRow } from "./entities";
import { getOrm } from "./orm";
import { fakeFootbar, setWorldFamilyConsent, wearablesWorld } from "./test-world";

/*
 * First-use family consent (owner decision of 27 Nov 2026): wearables never process a child's data
 * before the child's family has given it. Refused with a typed answer the apps render
 * (`wearables_family_consent_required`), checked after the caller is known to reach the athlete;
 * imports skip the child. The answer comes from safety's ledger (`safety.familyConsents`, covered
 * in services/care/safety/family-consent.test.ts); here the world says which families gave it.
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

const sessions = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.count(SessionRow, {}));

beforeAll(() => setFootbarFetchForTests(fakeFootbar().fetch));
afterAll(() => setFootbarFetchForTests(null));

describe("wearables need the first-use family consent", () => {
  it("connect is refused with a typed answer before the consent, and goes through after it", async () => {
    const w = await wearablesWorld("wfc");
    setWorldFamilyConsent(w.athleteId, false);
    const req = () => ({ idempotencyKey: idem(), athleteId: w.athleteId, consent: true });
    expect(await refusal(wearables.connectFootbar(req(), { authData: w.owner }))).toEqual([
      "failed_precondition",
      "wearables_family_consent_required",
    ]);
    // Nothing was started: no connection row.
    expect(
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.count(ConnectionRow, {}),
      ),
    ).toBe(0);
    // Someone who can't reach the athlete still gets not_found, never the consent answer.
    expect((await refusal(wearables.connectFootbar(req(), { authData: w.stranger })))[0]).toBe(
      "not_found",
    );
    setWorldFamilyConsent(w.athleteId, true);
    const r = await wearables.connectFootbar(req(), { authData: w.owner });
    expect(r.authorizeUrl).toBeTruthy();
  });

  it("no session is imported for a child whose family has not consented (the first sync)", async () => {
    const w = await wearablesWorld("wfi");
    const r = await wearables.connectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
      { authData: w.owner },
    );
    // The family withdraws between the connect and the callback.
    setWorldFamilyConsent(w.athleteId, false);
    const { outcome } = await handleFootbarCallback(
      { code: "family-consent", state: r.state },
      async () => [],
    );
    expect(outcome).toBe("connected");
    expect(await sessions(w.tenantId)).toBe(0);
  });
});
