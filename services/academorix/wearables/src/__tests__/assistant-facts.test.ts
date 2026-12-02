import { withTenant } from "@academorix/db";
import { sessionDetailSchema } from "@academorix/footbar";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import { idem } from "#lib/testing";
import { setAssistantFactsGatesForTests } from "../modules/wearables/actions/assistant-facts.action";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { ConnectionRow, ConsentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { importSession } from "../modules/wearables/services/sessions.service";
import { consentGiverFixture } from "../contracts/testing/test-fixtures";
import {
  SESSION_DETAIL,
  fakeFootbar,
  wearablesWorld,
  type WearablesWorld,
} from "../contracts/testing/test-world";

/*
 * The assistant's wearables facts source (ACA-1514), against the real service: absent while the
 * module is off, refused without the Footbar consent and without the athlete's AI consent, refused
 * for an outside reader, and a snapshot of stored aggregates only (no name, DOB, height, weight or
 * EPTS field). The two gates owned by config and safety are answered by a test override; the
 * readers, the Footbar consent and the sessions are real.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: WearablesWorld;
const facts = (who = w.coach) =>
  wearables.wearableAssistantFacts({ athleteId: w.athleteId }, { authData: who });
const allOn = { moduleOn: async () => true, aiConsent: async () => true };

/*
 * The athlete is a child: under the from-18 rule (ACA-2674, pinned on for this file) their guardian
 * records the Footbar consent; the academy's staff never do.
 */
const consentGiver = consentGiverFixture();

beforeAll(async () => {
  consentGiver.pin();
  w = await wearablesWorld("waf");
  setFootbarFetchForTests(fakeFootbar().fetch);
});
afterEach(() => setAssistantFactsGatesForTests(null));
afterAll(() => {
  setFootbarFetchForTests(null);
  consentGiver.restore();
});

describe("wearables assistant facts (ACA-1514)", () => {
  it("is absent while the wearables module is off (nothing else is checked first)", async () => {
    setAssistantFactsGatesForTests({ ...allOn, moduleOn: async () => false });
    await expect(facts()).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("Wearables are not turned on"),
    });
    // A module read that fails is off too.
    setAssistantFactsGatesForTests({
      ...allOn,
      moduleOn: () => Promise.reject(new Error("config down")),
    });
    expect(await code(facts())).toBe("failed_precondition");
  });

  it("refuses without the guardian's Footbar consent", async () => {
    setAssistantFactsGatesForTests(allOn);
    await expect(facts()).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("Footbar data is not shared"),
    });
  });

  it("refuses an outside reader before any consent is looked at (not_found)", async () => {
    setAssistantFactsGatesForTests(allOn);
    expect(await code(facts(w.stranger))).toBe("not_found");
  });

  it("refuses without the athlete's AI consent, even with the Footbar consent", async () => {
    // The guardian records the Footbar consent; it stands before the AI consent is looked at.
    const guardian = consentGiver.guardianOf(w);
    await wearables.connectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
      { authData: guardian },
    );
    const live = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(ConsentRow, {
        athleteId: w.athleteId as never,
        provider: "footbar",
        revokedAt: null,
      }),
    );
    expect(live.map((c) => c.grantedBy)).toEqual([guardian.userID]);
    setAssistantFactsGatesForTests({ ...allOn, aiConsent: async () => false });
    await expect(facts()).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("no AI consent"),
    });
    // A consent read that fails is a "no".
    setAssistantFactsGatesForTests({
      ...allOn,
      aiConsent: () => Promise.reject(new Error("safety down")),
    });
    expect(await code(facts())).toBe("failed_precondition");
    // Still refused for an outsider, whatever the consents.
    setAssistantFactsGatesForTests(allOn);
    expect(await code(facts(w.stranger))).toBe("not_found");
  });

  it("with every gate open: stored aggregates only, no name, profile or EPTS field", async () => {
    const orm = await getOrm();
    const connection = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.findOne(ConnectionRow, { athleteId: w.athleteId as never, provider: "footbar" }),
    );
    expect(connection).not.toBeNull();
    await importSession(
      w.tenantId,
      { id: connection!.id as never, athleteId: w.athleteId as never },
      sessionDetailSchema.parse(SESSION_DETAIL),
      async () => [],
    );
    setAssistantFactsGatesForTests(allOn);
    const r = await facts();
    expect(r.athleteId).toBe(w.athleteId);
    expect(r.sessions.length).toBeGreaterThan(0);
    const s = r.sessions[0]!;
    expect(Object.keys(s).sort()).toEqual(
      [
        "activity",
        "distanceM",
        "durationS",
        "shotCount",
        "splits",
        "sprintCount",
        "startsAt",
        "topSpeedMps",
      ].sort(),
    );
    for (const x of s.splits)
      expect(Object.keys(x).sort()).toEqual(["runM", "sprintM", "startsAt", "walkM"]);
    const text = JSON.stringify(r);
    for (const banned of [
      /birth|dob/i,
      /height/i,
      /weight/i,
      /epts/i,
      /athleteName|firstName|lastName/,
      /token|externalUserId/i,
      /Olivia|Carl|Gina/,
    ])
      expect(text, String(banned)).not.toMatch(banned);
  });

  it("a revoked Footbar consent closes it again", async () => {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: w.tenantId }, async (em) => {
      const rows = await em.find(ConsentRow, { athleteId: w.athleteId as never, revokedAt: null });
      for (const c of rows) c.revokedAt = new Date();
      await em.flush();
    });
    setAssistantFactsGatesForTests(allOn);
    expect(await code(facts())).toBe("failed_precondition");
  });
});
