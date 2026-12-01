import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import {
  ADULT_DECIDES_CONSENT,
  ADULT_DECIDES_CONSENTS,
} from "../modules/read_model/services/core.service";
import { athleteOwnLoginGate } from "../modules/safety/services/own-login-flag";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * ACA-2775: the consent owner flips at 18 (legal v2.2 T04 / ACA-2550). With
 * `identity.athleteOwnLogin` on, an adult athlete reads and decides every consent kind in their
 * own Consent Centre and a guardian (now a former guardian) neither reads nor decides any; under
 * 18 nothing changes. Off, R6 (ACA-2584, CTO ruling 28 Nov, on development) still holds: the adult
 * decides every kind and a guardian's new decision is refused (`safety_adult_decides_consent`), but
 * the guardian still reads. Another academy's athlete stays not_found.
 */

let w: CareWorld;
let other: CareWorld;
const wasFlag = athleteOwnLoginGate.flag;

beforeAll(async () => {
  athleteOwnLoginGate.flag = async () => true;
  w = await careWorld("aco");
  other = await careWorld("acp");
});
afterAll(() => {
  athleteOwnLoginGate.flag = wasFlag;
});

/** An athlete of `years` with their own login and `w.guardian` as guardian (safety's copy). */
async function athleteAged(years: number): Promise<{ id: string; self: AuthData }> {
  const self = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", w.rootPath)],
    name: "Rami Grown",
  });
  const id = newPublicId("athlete");
  await safety.syncAthlete(
    {
      athleteId: id,
      scopePath: w.u10.path,
      firstName: "Rami",
      lastName: "Grown",
      dateOfBirth: `${new Date().getUTCFullYear() - years}-01-15`,
      athleteUserId: self.userID,
      guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: false }],
      teams: [],
    },
    { authData: w.owner },
  );
  return { id, self };
}

const decide = (who: AuthData, athleteId: string, kind: string, granted = true) =>
  safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted }, { authData: who });
const centre = (who: AuthData, athleteId: string) =>
  safety.consentCenter({ athleteId }, { authData: who });

describe("the consent owner at 18", () => {
  it("an adult decides every kind; the guardian neither reads nor decides", async () => {
    const adult = await athleteAged(19);
    await expect(decide(w.guardian, adult.id, "photo")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_CONSENTS,
    });
    expect(await code(centre(w.guardian, adult.id))).toBe("failed_precondition");
    expect(await code(decide(adult.self, adult.id, "photo"))).toBe("ok");
    expect(await code(decide(adult.self, adult.id, "video"))).toBe("ok");
    expect(await code(decide(adult.self, adult.id, "ai"))).toBe("ok");
    expect(await code(centre(adult.self, adult.id))).toBe("ok");
  });

  it("under 18 nothing changes: the guardian decides, the athlete doesn't", async () => {
    const teen = await athleteAged(16);
    expect(await code(decide(w.guardian, teen.id, "photo"))).toBe("ok");
    expect(await code(decide(teen.self, teen.id, "photo"))).toBe("not_found");
  });

  it("off: R6 holds, the adult decides every kind, the guardian still reads but can't decide", async () => {
    const adult = await athleteAged(20);
    athleteOwnLoginGate.flag = async () => false;
    try {
      await expect(decide(w.guardian, adult.id, "photo")).rejects.toMatchObject({
        code: "failed_precondition",
        message: ADULT_DECIDES_CONSENT,
      });
      expect(await code(centre(w.guardian, adult.id))).toBe("ok");
      expect(await code(decide(adult.self, adult.id, "photo"))).toBe("ok");
      expect(await code(decide(adult.self, adult.id, "ai"))).toBe("ok");
    } finally {
      athleteOwnLoginGate.flag = async () => true;
    }
  });

  it("another academy's adult athlete stays not_found", async () => {
    const adult = await athleteAged(19);
    expect(await code(decide(other.guardian, adult.id, "photo"))).toBe("not_found");
    expect(await code(centre(other.owner, adult.id))).toBe("not_found");
  });
});
