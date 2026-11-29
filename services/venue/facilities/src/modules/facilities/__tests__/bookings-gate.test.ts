import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import {
  declaredEndpoints,
  endpointsGatedAs,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../../../lib/testing";
import {
  at,
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { gate } from "../functions/gate";

/*
 * The facility bookings module gate (ACA-2583): with `bookings` off for an academy, the staff
 * bookings endpoints (the list, preview, create and cancel the console's /schedule/facility-bookings
 * uses) refuse with `module_off` before they read or write anything, for every role. Spaces,
 * opening hours, blocks, the family self-booking (the client's `facilities` module) and hire series
 * (`schedule`) are not this module's and keep answering. With the module on, nothing is refused.
 */

const OFF = "module_off";
const FILE = join(__dirname, "../actions/endpoints.ts");
const as = (authData: AuthData) => ({ authData });
/** An academy-local day and time, as the wire's ISO instant. */
const iso = (days: number, hhmm: string) => at(days, hhmm).toISOString();

/** Switches `bookings` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "bookings", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}
const GATE_FIRST = 'tenantCaller(); await gate.requireModule("bookings", a.tenantID);';

/** Every bookings endpoint, with a well-typed request (the gate answers first). */
function calls(w: OpsWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const draft = {
    resourceId: w.resources.pitch1,
    kind: "hire",
    title: "Gate hire",
    start: iso(5, "20:00"),
    end: iso(5, "21:00"),
    headcount: 10,
    customer: { kind: "internal", label: "Gate" },
  };
  return {
    facilityBookings: (a) =>
      facilities.facilityBookings({ from: iso(1, "00:00"), to: iso(8, "00:00") }, as(a)),
    previewFacilityBooking: (a) => facilities.previewFacilityBooking(draft, as(a)),
    createFacilityBooking: (a) =>
      facilities.createFacilityBooking(
        { ...draft, idempotencyKey: idem(), acknowledgeWarnings: true },
        as(a),
      ),
    cancelFacilityBooking: (a) =>
      facilities.cancelFacilityBooking(
        {
          idempotencyKey: idem(),
          bookingId: "00000000-0000-4000-8000-000000000000",
          reason: "Gate",
        },
        as(a),
      ),
  };
}

describe("facility bookings gate: the module is off", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("fbgate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("every gated bookings endpoint is in this test, and each starts at the gate", () => {
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("bookings"), "bookings")).toEqual(
      moduleEndpoints("bookings"),
    );
    expect(moduleEndpoints("bookings")).toEqual(Object.keys(calls(w)).sort());
    for (const e of declaredEndpoints(FILE).filter((x) => x.name in calls(w))) {
      const handler = e.body.slice(e.body.indexOf("=>"));
      const next = handler.slice(handler.indexOf("tenantCaller();")).replace(/\s+/g, " ");
      expect({ name: e.name, gated: next.startsWith(GATE_FIRST) }).toEqual({
        name: e.name,
        gated: true,
      });
    }
  });

  it("refuses every one with module_off, for every role", async () => {
    for (const who of [w.owner, w.frontDesk, w.headCoach, w.guardian]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the reason", async () => {
    await expect(
      facilities.facilityBookings({ from: iso(1, "00:00"), to: iso(8, "00:00") }, as(w.owner)),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/bookings module isn't switched on/),
    });
  });

  it("spaces, the family self-booking and hire series still answer", async () => {
    expect(await outcomeOf(facilities.facilities({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(facilities.bookableFacilities(as(w.guardian)))).not.toBe(OFF);
    expect(await outcomeOf(facilities.facilityHireSeries({}, as(w.owner)))).not.toBe(OFF);
  });
});

describe("facility bookings gate: the module is on", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("fbon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("no bookings endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.frontDesk]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the bookings list answers", async () => {
    const range = { from: iso(1, "00:00"), to: iso(8, "00:00") };
    expect(await outcomeOf(facilities.facilityBookings(range, as(w.frontDesk)))).toBe("ok");
    expect(await outcomeOf(facilities.facilities({}, as(w.frontDesk)))).toBe("ok");
  });
});
