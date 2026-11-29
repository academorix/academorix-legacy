import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { medical, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import {
  authAs,
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  grant,
  moduleFiles,
  outcomeOf,
} from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store";
import { careWorld, type CareWorld } from "../../../../../safety/src/__tests__/test-world";
import { gate } from "../functions/gate";

/*
 * The business type as a server rule for the medical service (ACA-2583, CTO ruling 2, 28 Nov
 * 2026): an academy whose type leaves the medical feature out (a gym, a club) is refused every
 * medical endpoint with `module_off`; an operator adding `medical` to the type turns the card side
 * on (and only that: `medicalRecords` is its own module). The answer is tenancy's, never config's,
 * so a config outage changes no medical read.
 */

const OFF = "module_off";
/** Every source of both rows' paths (the whole service), so a new file there is read too. */
const FILES = [...new Set([...moduleFiles("medical"), ...moduleFiles("medicalRecords")])].sort();
const as = (authData: AuthData) => ({ authData });

const MEDICAL = [
  "medicalCard",
  "medicalCardPrompts",
  "medicalRoster",
  "postponeMedicalCardPrompt",
  "teamMedicalStatus",
  "updateMedicalCard",
];
const MEDICAL_RECORDS = [
  "addInjuryEntry",
  "medicalProfile",
  "recordClearance",
  "recordInjury",
  "updateMedicalProfile",
];

describe("medical type gate: which endpoints it covers", () => {
  it("every exposed medical endpoint calls the gate, as medical or as medicalRecords", () => {
    expect(endpointsGatedAs(FILES, "medical")).toEqual(MEDICAL);
    expect(endpointsGatedAs(FILES, "medicalRecords")).toEqual(MEDICAL_RECORDS);
    expect(exposedEndpoints(FILES)).toEqual([...MEDICAL, ...MEDICAL_RECORDS].sort());
  });
});

describe("medical type gate: by business type", () => {
  let gym: OpsWorld;
  let gymMedic: AuthData;
  let w: CareWorld;

  beforeAll(async () => {
    gym = await opsWorld("medgym", { businessType: "gym" });
    gymMedic = authAs({
      tenantID: gym.tenantId,
      grants: [grant("medical", gym.rootPath)],
      name: "Gym Medic",
    });
    w = await careWorld("medtype");
    gate.reset();
  });

  afterAll(() => {
    flagStoreUnreachableForTest(false);
    gate.reset();
  });

  it("a gym is refused every medical endpoint; a multi-sport academy is not", async () => {
    const someone = newPublicId("athlete");
    const calls: [string, () => Promise<unknown>][] = [
      ["medicalRoster", () => medical.medicalRoster({}, as(gymMedic))],
      ["medicalCard", () => medical.medicalCard({ athleteId: someone }, as(gym.guardian))],
      ["medicalProfile", () => medical.medicalProfile({ athleteId: someone }, as(gymMedic))],
      ["medicalCardPrompts", () => medical.medicalCardPrompts(as(gym.guardian))],
    ];
    for (const [name, call] of calls)
      expect({ name, c: await outcomeOf(call()) }).toEqual({ name, c: OFF });
    expect(await outcomeOf(medical.medicalRoster({}, as(w.medic)))).toBe("ok");
  });

  it("an operator adds medical to the gym's type: the card side answers, the records stay off", async () => {
    await tenancy.opsSetTypeModules(
      { id: gym.tenantId, modules: ["medical"] },
      { authData: gateTestOperator },
    );
    gate.reset();
    expect(await outcomeOf(medical.medicalRoster({}, as(gymMedic)))).toBe("ok");
    expect(
      await outcomeOf(medical.medicalProfile({ athleteId: newPublicId("athlete") }, as(gymMedic))),
    ).toBe(OFF);
    await tenancy.opsSetTypeModules(
      { id: gym.tenantId, modules: [] },
      { authData: gateTestOperator },
    );
    gate.reset();
    expect(await outcomeOf(medical.medicalRoster({}, as(gymMedic)))).toBe(OFF);
  });

  it("a config outage changes no medical read: the type comes from tenancy", async () => {
    const before = await outcomeOf(medical.medicalRoster({}, as(w.medic)));
    const prompts = await outcomeOf(medical.medicalCardPrompts(as(w.guardian)));
    flagStoreUnreachableForTest(true);
    try {
      gate.reset();
      expect(await outcomeOf(medical.medicalRoster({}, as(w.medic)))).toBe(before);
      expect(await outcomeOf(medical.medicalCardPrompts(as(w.guardian)))).toBe(prompts);
      expect(before).toBe("ok");
      // ...and the gym is still refused by its type, not by a flag
      expect(await outcomeOf(medical.medicalRoster({}, as(gymMedic)))).toBe(OFF);
    } finally {
      flagStoreUnreachableForTest(false);
      gate.reset();
    }
  });
});
