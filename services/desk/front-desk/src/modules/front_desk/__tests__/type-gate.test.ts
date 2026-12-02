import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { frontdesk, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  moduleFiles,
  outcomeOf,
} from "#lib/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { gate } from "../functions/gate.function";

/*
 * The business type as a server rule for the front desk (ACA-2583, CTO ruling 2, 28 Nov 2026):
 * an academy whose type leaves reception out (an academy, a club) is refused every front-desk
 * endpoint with `module_off`, whatever a client shows; an operator adding `frontDesk` to the type
 * for the academy turns it on. The answer is tenancy's, never config's.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });

/** Representative reads of the desk (the gate answers before anything else). */
const calls: [string, (a: AuthData) => Promise<unknown>][] = [
  ["frontDeskToday", (a) => frontdesk.frontDeskToday(as(a))],
  ["receptionBoard", (a) => frontdesk.receptionBoard({}, as(a))],
  ["tillState", (a) => frontdesk.tillState(as(a))],
  ["approvals", (a) => frontdesk.approvals({}, as(a))],
  ["visitorLog", (a) => frontdesk.visitorLog({}, as(a))],
  ["dayPassVenues", (a) => frontdesk.dayPassVenues({}, as(a))],
];

const outcomes = async (a: AuthData) => {
  const out: Record<string, string> = {};
  for (const [name, call] of calls) out[name] = await outcomeOf(call(a));
  return out;
};

describe("front-desk type gate: which endpoints it covers", () => {
  it("every exposed front-desk endpoint, generated or by hand, calls the gate", () => {
    const files = moduleFiles("frontDesk");
    expect(endpointsGatedAs(files, "frontDesk")).toEqual(exposedEndpoints(files));
    // 29: the 28 before plus `receptionScreen` (L-C1, ACA-1452), which calls the same gate.
    expect(exposedEndpoints(files)).toHaveLength(29);
  });
});

describe("front-desk type gate: by business type", () => {
  let academy: OpsWorld;
  let multi: OpsWorld;

  beforeAll(async () => {
    academy = await opsWorld("deskacad", { businessType: "academy" });
    multi = await opsWorld("deskmulti");
    gate.reset();
  });

  afterAll(() => {
    flagStoreUnreachableForTest(false);
    gate.reset();
  });

  it("an academy (no reception in its type) is refused, for the owner and the desk", async () => {
    for (const who of [academy.owner, academy.frontDesk])
      expect(Object.values(await outcomes(who))).toEqual(calls.map(() => OFF));
    await expect(frontdesk.frontDeskToday(as(academy.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/frontDesk module isn't switched on/),
    });
  });

  it("a multi-sport academy (reception in its type) is not refused by the gate", async () => {
    for (const [name, c] of Object.entries(await outcomes(multi.owner)))
      expect({ name, c }).not.toEqual({ name, c: OFF });
  });

  it("an operator adds frontDesk to the academy's type: the desk answers, and stops again when removed", async () => {
    await tenancy.opsSetTypeModules(
      { id: academy.tenantId, modules: ["frontDesk"] },
      { authData: gateTestOperator },
    );
    gate.reset();
    for (const [name, c] of Object.entries(await outcomes(academy.owner)))
      expect({ name, c }).not.toEqual({ name, c: OFF });
    await tenancy.opsSetTypeModules(
      { id: academy.tenantId, modules: [] },
      { authData: gateTestOperator },
    );
    gate.reset();
    expect(await outcomeOf(frontdesk.frontDeskToday(as(academy.owner)))).toBe(OFF);
  });

  it("a config outage changes nothing here: the type comes from tenancy", async () => {
    flagStoreUnreachableForTest(true);
    try {
      gate.reset();
      expect(await outcomeOf(frontdesk.frontDeskToday(as(multi.owner)))).not.toBe(OFF);
      expect(await outcomeOf(frontdesk.frontDeskToday(as(academy.owner)))).toBe(OFF);
    } finally {
      flagStoreUnreachableForTest(false);
      gate.reset();
    }
  });
});
