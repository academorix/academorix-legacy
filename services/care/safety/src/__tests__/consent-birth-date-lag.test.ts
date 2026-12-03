import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "#lib/testing";
import { ConsentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  ADULT_DECIDES_AI,
  ADULT_DECIDES_CONSENT,
  ADULT_DECIDES_CONSENTS,
  birthDateReads,
} from "../modules/read_model/services/core.service";
import { consentDataMinimumGate } from "../modules/safety/services/consent-minimum-flag";
import { athleteOwnLoginGate } from "../modules/safety/services/own-login-flag";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * ACA-3017 (flag `care.consentDataMinimum`): safety's copy of an athlete trails a staff correction
 * of the birth date (people's `athlete-updated` event lands a moment later). With the flag on, a
 * guardian's decision for an athlete the copy still shows as a child is checked against people's
 * birth date (`anyAthleteUnder18`), so an athlete who has just turned out to be 18 or over refuses
 * at once (`safety_adult_decides_consent`, `safety_adult_decides_ai` for Academorix AI) and no row
 * is written. Off, nothing is asked and the copy alone decides, as before. People not answering
 * refuses (fails closed). An athlete people says is a child is unchanged. People's answer and the
 * flag are switched in this process (`birthDateReads`, `consentDataMinimumGate`).
 *
 * ACA-4033: these cases test R6 alone, so `identity.athleteOwnLogin` is pinned off here, as
 * adult-consent.test.ts does. That flag is on by default in development and in tests, and with it on
 * the stricter ACA-2775 rule refuses first (`safety_adult_decides_consents`, checked before R6 in
 * `requireConsentDecider`). This file left it to the store from its first commit (b3de63f984), so
 * the first case met the stricter refusal and was red. The stricter rule has its own case below:
 * the decision is still refused and no row is written.
 */

let w: CareWorld;
const wasRead = birthDateReads.anyUnder18;
const wasFlag = consentDataMinimumGate.flag;
const wasOwnLogin = athleteOwnLoginGate.flag;
beforeAll(async () => {
  w = await careWorld("sfdoblag");
});
beforeEach(() => {
  athleteOwnLoginGate.flag = async () => false;
});
afterEach(() => {
  birthDateReads.anyUnder18 = wasRead;
  consentDataMinimumGate.flag = wasFlag;
  athleteOwnLoginGate.flag = wasOwnLogin;
});

/** A child (15) in safety's copy, `w.guardian` as guardian. */
const childInCopy = async () => {
  const id = newPublicId("athlete");
  await safety.syncAthlete(
    {
      athleteId: id,
      scopePath: w.u10.path,
      firstName: "Omar",
      lastName: "Lagged",
      dateOfBirth: `${new Date().getUTCFullYear() - 15}-04-12`,
      guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
      teams: [],
    },
    { authData: w.owner },
  );
  return id;
};

const decide = (athleteId: string, kind: string) =>
  safety.setConsent(
    { idempotencyKey: idem(), athleteId, kind, granted: true },
    { authData: w.guardian },
  );

const rowCount = async (athleteId: string) =>
  (
    await withTenant(await getOrm(), w.owner, (em) =>
      em.find(ConsentRow, { athleteId: athleteId as never }),
    )
  ).length;

describe("a birth date corrected to 18 or over, safety's copy not yet caught up (ACA-3017)", () => {
  it("flag on, people says adult: the guardian's decision is refused at once, no row", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await childInCopy();
    birthDateReads.anyUnder18 = async (athleteId) => athleteId !== id;
    await expect(decide(id, "photo")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_CONSENT,
    });
    await expect(decide(id, "ai")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_AI,
    });
    expect(await rowCount(id)).toBe(0);
  });

  it("flag on, people says adult, own login on: the stricter refusal, still no row", async () => {
    consentDataMinimumGate.flag = async () => true;
    athleteOwnLoginGate.flag = async () => true;
    const id = await childInCopy();
    birthDateReads.anyUnder18 = async (athleteId) => athleteId !== id;
    await expect(decide(id, "photo")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_CONSENTS,
    });
    // Academorix AI keeps its own refusal, checked before the stricter rule.
    await expect(decide(id, "ai")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_AI,
    });
    expect(await rowCount(id)).toBe(0);
  });

  it("flag on, people says child: the guardian decides as before", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await childInCopy();
    birthDateReads.anyUnder18 = async () => true;
    expect(await code(decide(id, "photo"))).toBe("ok");
    expect(await rowCount(id)).toBe(1);
  });

  it("flag off: people is never asked and the copy alone decides, as before", async () => {
    consentDataMinimumGate.flag = async () => false;
    const id = await childInCopy();
    const asked: string[] = [];
    birthDateReads.anyUnder18 = async (athleteId) => {
      asked.push(athleteId);
      return false;
    };
    expect(await code(decide(id, "photo"))).toBe("ok");
    expect(asked).toEqual([]);
  });

  it("flag on, people not answering: no guardian decision is taken (fails closed), no row", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await childInCopy();
    birthDateReads.anyUnder18 = async () => {
      throw new Error("people unreachable");
    };
    expect(await code(decide(id, "photo"))).not.toBe("ok");
    expect(await rowCount(id)).toBe(0);
  });

  it("reading the Consent Centre is not a decision: the guardian still reads", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await childInCopy();
    birthDateReads.anyUnder18 = async () => false;
    expect(await code(safety.consentCenter({ athleteId: id }, { authData: w.guardian }))).toBe(
      "ok",
    );
  });
});
